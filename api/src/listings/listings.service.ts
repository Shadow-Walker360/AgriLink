import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, gte, ilike, lte, sql, SQL } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import { isCheckViolation } from '../common/errors';
import { dec, toMoney, toQty } from '../common/money';
import { DB, Database } from '../db/db.module';
import { farms, listings, users } from '../db/schema';
import { CreateListingDto, SearchListingsDto, UpdateListingDto } from './listings.dto';

type ListingRow = typeof listings.$inferSelect;
type Status = ListingRow['status'];

/** Allowed listing transitions. Anything not listed here is rejected. */
const TRANSITIONS: Record<Status, Status[]> = {
  DRAFT: ['ACTIVE', 'WITHDRAWN'],
  ACTIVE: ['PAUSED', 'WITHDRAWN', 'SOLD_OUT', 'EXPIRED'],
  PAUSED: ['ACTIVE', 'WITHDRAWN'],
  SOLD_OUT: [],
  EXPIRED: ['ACTIVE', 'WITHDRAWN'],
  WITHDRAWN: [],
};

export function availableKg(l: Pick<ListingRow, 'quantityKg' | 'reservedKg' | 'soldKg'>): string {
  return toQty(dec(l.quantityKg).minus(l.reservedKg).minus(l.soldKg));
}

@Injectable()
export class ListingsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async create(sellerId: string, dto: CreateListingDto) {
    if (!dec(dto.quantityKg).gt(0)) throw new BadRequestException('Quantity must be more than zero');
    if (!dec(dto.pricePerKg).gt(0)) throw new BadRequestException('Price must be more than zero');
    if (dto.farmId) {
      const [farm] = await this.db
        .select({ id: farms.id })
        .from(farms)
        .where(and(eq(farms.id, dto.farmId), eq(farms.ownerId, sellerId)))
        .limit(1);
      if (!farm) throw new BadRequestException('That farm is not one of yours');
    }
    return this.db.transaction(async (tx) => {
      const [listing] = await tx
        .insert(listings)
        .values({
          sellerId,
          farmId: dto.farmId,
          crop: dto.crop,
          grade: dto.grade,
          quantityKg: toQty(dto.quantityKg),
          pricePerKg: toMoney(dto.pricePerKg),
          county: dto.county,
          subCounty: dto.subCounty,
          harvestDate: dto.harvestDate,
          description: dto.description,
          status: 'ACTIVE',
          publishedAt: new Date(),
        })
        .returning();
      await this.audit.record({ actorId: sellerId, action: 'listing.created', entityType: 'listing', entityId: listing.id }, tx);
      await this.audit.recordTransition('listing', listing.id, null, 'ACTIVE', sellerId, 'created', tx);
      return this.present(listing);
    });
  }

  async search(q: SearchListingsDto) {
    const conditions: SQL[] = [
      eq(listings.status, 'ACTIVE'),
      sql`${listings.quantityKg} - ${listings.reservedKg} - ${listings.soldKg} > 0`,
    ];
    if (q.crop) conditions.push(eq(listings.crop, q.crop));
    if (q.grade) conditions.push(eq(listings.grade, q.grade));
    if (q.county) conditions.push(ilike(listings.county, q.county));
    if (q.maxPrice) conditions.push(lte(listings.pricePerKg, q.maxPrice));
    if (q.minQuantityKg) conditions.push(gte(sql`${listings.quantityKg} - ${listings.reservedKg} - ${listings.soldKg}`, q.minQuantityKg));

    const order =
      q.sort === 'price_asc' ? asc(listings.pricePerKg) : q.sort === 'price_desc' ? desc(listings.pricePerKg) : desc(listings.publishedAt);
    const limit = q.limit ?? 20;
    const offset = q.offset ?? 0;
    const where = and(...conditions);

    const [rows, [{ total }]] = await Promise.all([
      this.db
        .select({ listing: listings, sellerName: users.fullName, sellerVerification: users.verification })
        .from(listings)
        .innerJoin(users, eq(users.id, listings.sellerId))
        .where(where)
        .orderBy(order, desc(listings.id))
        .limit(limit)
        .offset(offset),
      this.db
        .select({ total: sql<number>`count(*)::int` })
        .from(listings)
        .where(where),
    ]);
    return {
      total,
      limit,
      offset,
      items: rows.map((r) => ({
        ...this.present(r.listing),
        seller: { name: r.sellerName, verified: r.sellerVerification === 'VERIFIED' },
      })),
    };
  }

  async get(id: string) {
    const [row] = await this.db
      .select({ listing: listings, sellerName: users.fullName, sellerVerification: users.verification })
      .from(listings)
      .innerJoin(users, eq(users.id, listings.sellerId))
      .where(eq(listings.id, id))
      .limit(1);
    if (!row) throw new NotFoundException('Listing not found');
    return { ...this.present(row.listing), seller: { name: row.sellerName, verified: row.sellerVerification === 'VERIFIED' } };
  }

  mine(sellerId: string) {
    return this.db
      .select()
      .from(listings)
      .where(eq(listings.sellerId, sellerId))
      .orderBy(desc(listings.createdAt))
      .then((rows) => rows.map((r) => this.present(r)));
  }

  /** Price and quantity edits use optimistic concurrency: the caller must send the version it last saw. */
  async update(sellerId: string, id: string, dto: UpdateListingDto) {
    const listing = await this.owned(sellerId, id);
    if (listing.status === 'WITHDRAWN' || listing.status === 'SOLD_OUT')
      throw new ConflictException('This listing can no longer be edited');
    const patch: Partial<typeof listings.$inferInsert> = { updatedAt: new Date(), version: listing.version + 1 };
    if (dto.quantityKg) {
      if (!dec(dto.quantityKg).gt(0)) throw new BadRequestException('Quantity must be more than zero');
      patch.quantityKg = toQty(dto.quantityKg);
    }
    if (dto.pricePerKg) {
      if (!dec(dto.pricePerKg).gt(0)) throw new BadRequestException('Price must be more than zero');
      patch.pricePerKg = toMoney(dto.pricePerKg);
    }
    if (dto.description !== undefined) patch.description = dto.description;
    if (dto.harvestDate) patch.harvestDate = dto.harvestDate;

    try {
      const [updated] = await this.db
        .update(listings)
        .set(patch)
        .where(and(eq(listings.id, id), eq(listings.version, dto.version)))
        .returning();
      if (!updated) throw new ConflictException('This listing changed while you were editing. Reload and try again');
      await this.audit.record({
        actorId: sellerId,
        action: 'listing.updated',
        entityType: 'listing',
        entityId: id,
        metadata: { fields: Object.keys(dto) },
      });
      return this.present(updated);
    } catch (err) {
      if (isCheckViolation(err, 'listings_no_oversell')) {
        throw new ConflictException('You cannot list less than what is already reserved or sold');
      }
      throw err;
    }
  }

  async setStatus(sellerId: string, id: string, to: Status, reason?: string) {
    const listing = await this.owned(sellerId, id);
    if (!TRANSITIONS[listing.status].includes(to)) {
      throw new ConflictException(
        `A ${listing.status.toLowerCase().replace('_', ' ')} listing cannot become ${to.toLowerCase().replace('_', ' ')}`,
      );
    }
    return this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(listings)
        .set({
          status: to,
          updatedAt: new Date(),
          version: listing.version + 1,
          publishedAt: to === 'ACTIVE' ? new Date() : listing.publishedAt,
        })
        .where(and(eq(listings.id, id), eq(listings.status, listing.status)))
        .returning();
      if (!updated) throw new ConflictException('This listing changed. Reload and try again');
      await this.audit.recordTransition('listing', id, listing.status, to, sellerId, reason, tx);
      return this.present(updated);
    });
  }

  private async owned(sellerId: string, id: string): Promise<ListingRow> {
    const [listing] = await this.db.select().from(listings).where(eq(listings.id, id)).limit(1);
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId !== sellerId) throw new ForbiddenException('This listing belongs to someone else');
    return listing;
  }

  private present(l: ListingRow) {
    return { ...l, availableKg: availableKg(l) };
  }
}
