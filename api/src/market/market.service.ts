import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DB, Database } from '../db/db.module';

export interface CropPrice {
  crop: string;
  /** Volume-weighted average price per kg of completed sales in the last 30 days. Null when there were none. */
  soldAvgPerKg: string | null;
  soldKg: string;
  sales: number;
  activeListings: number;
  /** What sellers are asking right now, which is not the same as what buyers actually paid. */
  lowestAskPerKg: string | null;
  highestAskPerKg: string | null;
}

@Injectable()
export class MarketService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async prices(filter: { crop?: string; county?: string } = {}): Promise<CropPrice[]> {
    const crop = filter.crop ?? null;
    const county = filter.county ?? null;
    const { rows } = await this.db.execute<{
      crop: string;
      sold_avg: string | null;
      sold_kg: string;
      sales: number;
      active: number;
      low: string | null;
      high: string | null;
    }>(sql`
      with sold as (
        select o.crop_snapshot as crop,
               sum(o.price_per_kg * d.accepted_kg) / nullif(sum(d.accepted_kg), 0) as avg_price,
               sum(d.accepted_kg) as kg,
               count(*)::int as sales
          from orders o join deliveries d on d.order_id = o.id
         where o.status in ('FULFILLED', 'CLOSED')
           and d.accepted_kg is not null
           and o.updated_at > now() - interval '30 days'
           and (${county}::text is null or lower(o.county_snapshot) = lower(${county}::text))
         group by o.crop_snapshot
      ), asks as (
        select l.crop, min(l.price_per_kg) as low, max(l.price_per_kg) as high, count(*)::int as active
          from listings l
         where l.status = 'ACTIVE' and l.quantity_kg - l.reserved_kg - l.sold_kg > 0
           and (${county}::text is null or lower(l.county) = lower(${county}::text))
         group by l.crop
      )
      select coalesce(s.crop, a.crop) as crop,
             round(s.avg_price, 2)::text as sold_avg,
             coalesce(s.kg, 0)::text as sold_kg,
             coalesce(s.sales, 0) as sales,
             coalesce(a.active, 0) as active,
             a.low::text as low, a.high::text as high
        from sold s full outer join asks a on a.crop = s.crop
       where (${crop}::text is null or coalesce(s.crop, a.crop) = ${crop}::text)
       order by 1`);
    return rows.map((r) => ({
      crop: r.crop,
      soldAvgPerKg: r.sold_avg,
      soldKg: r.sold_kg,
      sales: r.sales,
      activeListings: r.active,
      lowestAskPerKg: r.low,
      highestAskPerKg: r.high,
    }));
  }
}
