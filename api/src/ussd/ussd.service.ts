import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { COUNTIES, CROPS, GRADES } from '../common/catalog';
import { dec } from '../common/money';
import { DB, Database } from '../db/db.module';
import { listings, orders, users } from '../db/schema';
import { ListingsService } from '../listings/listings.service';
import { MarketService } from '../market/market.service';

const MAX_SCREEN = 182;
const USSD_COUNTIES = COUNTIES.slice(0, 4);
const SHORT_CROPS = CROPS.slice(0, 9);
const QTY = /^\d{1,7}(\.\d{1,3})?$/;
const PRICE = /^\d{1,6}(\.\d{1,2})?$/;

const con = (text: string) => fit(`CON ${text}`);
const end = (text: string) => fit(`END ${text}`);
const fit = (text: string) => (text.length <= MAX_SCREEN ? text : text.slice(0, MAX_SCREEN));
const menu = (items: readonly string[]) => items.map((c, i) => `${i + 1}. ${c}`).join('\n');
const pick = <T>(list: readonly T[], input: string): T | undefined => {
  const n = Number(input);
  return Number.isInteger(n) && n >= 1 && n <= list.length ? list[n - 1] : undefined;
};

/**
 * Stateless USSD menus for farmers on basic phones. Africa's Talking sends everything typed so far in `text`,
 * joined by "*", so each request is answered from scratch and nothing is kept between screens.
 */
@Injectable()
export class UssdService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly listings: ListingsService,
    private readonly market: MarketService,
  ) {}

  async handle(phone: string, rawText: string): Promise<string> {
    const steps = rawText === '' ? [] : rawText.split('*');
    const [user] = await this.db.select().from(users).where(eq(users.phone, phone)).limit(1);

    if (user && user.status !== 'ACTIVE') return end('This account is suspended. Please contact AgriLink support.');
    if (user && user.role !== 'FARMER') return end('Please use the AgriLink app or website to buy produce.');
    if (!user) return this.visitor(phone, steps);
    return this.farmer(user, steps);
  }

  /* ---------------- people without an account ---------------- */

  private async visitor(phone: string, s: string[]): Promise<string> {
    if (s.length === 0) return con("Welcome to AgriLink\n1. Create farmer account\n2. Today's prices");
    if (s[0] === '2') return this.prices(s.slice(1));
    if (s[0] !== '1') return end('Invalid choice. Dial again to start over.');

    if (s.length === 1) return con('Enter your full name:');
    if (s.length === 2) return con(`Which county are you in?\n${menu(USSD_COUNTIES)}`);
    if (s.length === 3)
      return pick(USSD_COUNTIES, s[2])
        ? con('Enter your sub-county, for example Chesumei:')
        : end('Invalid county. Dial again to start over.');

    const name = s[1].trim();
    const county = pick(USSD_COUNTIES, s[2]);
    const subCounty = s[3].trim();
    if (name.length < 2 || name.length > 80 || !county || subCounty.length < 2 || subCounty.length > 60)
      return end('Details were not valid. Dial again to start over.');
    await this.db.insert(users).values({ fullName: name, phone, role: 'FARMER', county, subCounty, ussdOnly: true }).onConflictDoNothing();
    return end(`Karibu ${name.split(' ')[0]}! Your AgriLink farmer account is ready. Dial again to sell produce.`);
  }

  /* ---------------- farmers ---------------- */

  private async farmer(user: typeof users.$inferSelect, s: string[]): Promise<string> {
    if (s.length === 0) return con(`AgriLink\n1. Sell produce\n2. My listings\n3. My orders\n4. Today's prices`);
    switch (s[0]) {
      case '1':
        return this.sell(user, s.slice(1));
      case '2':
        return this.myListings(user.id);
      case '3':
        return this.myOrders(user.id);
      case '4':
        return this.prices(s.slice(1));
      default:
        return end('Invalid choice. Dial again to start over.');
    }
  }

  private async sell(user: typeof users.$inferSelect, s: string[]): Promise<string> {
    if (!user.county || !user.subCounty) return end('Please finish your profile in the AgriLink app before selling.');
    if (s.length === 0) return con(`What are you selling?\n${menu(SHORT_CROPS)}`);
    const crop = pick(SHORT_CROPS, s[0]);
    if (!crop) return end('Invalid crop. Dial again to start over.');
    if (s.length === 1) return con(`Grade?\n${menu(GRADES.map((g) => `Grade ${g}`))}`);
    const grade = pick(GRADES, s[1]);
    if (!grade) return end('Invalid grade. Dial again to start over.');
    if (s.length === 2) return con('How many kg do you have? Example: 500');
    if (!QTY.test(s[2]) || !dec(s[2]).gt(0)) return end('Invalid quantity. Dial again to start over.');
    if (s.length === 3) return con('Your price per kg in KES? Example: 45');
    if (!PRICE.test(s[3]) || !dec(s[3]).gt(0)) return end('Invalid price. Dial again to start over.');
    if (s.length === 4) return con(`Sell ${s[2]}kg ${crop} (${grade}) at KES ${s[3]}/kg?\n1. Confirm\n2. Cancel`);
    if (s[4] !== '1') return end('Cancelled. Nothing was listed.');

    const created = await this.listings.create(user.id, {
      crop,
      grade,
      quantityKg: s[2],
      pricePerKg: s[3],
      county: user.county,
      subCounty: user.subCounty,
    });
    return end(`Listed! ${s[2]}kg ${crop} at KES ${s[3]}/kg. Buyers can now send you offers. Ref ${created.id.slice(0, 6).toUpperCase()}`);
  }

  private async myListings(userId: string): Promise<string> {
    const rows = await this.db.select().from(listings).where(eq(listings.sellerId, userId)).orderBy(desc(listings.createdAt)).limit(4);
    if (rows.length === 0) return end('You have no listings yet. Choose 1 to sell produce.');
    const lines = rows.map(
      (l) =>
        `${l.crop} ${dec(l.quantityKg).minus(l.reservedKg).minus(l.soldKg).toFixed(0)}kg @${dec(l.pricePerKg).toFixed(0)} ${l.status.toLowerCase()}`,
    );
    return end(`Your listings:\n${lines.join('\n')}`);
  }

  private async myOrders(userId: string): Promise<string> {
    const rows = await this.db.select().from(orders).where(eq(orders.sellerId, userId)).orderBy(desc(orders.createdAt)).limit(4);
    if (rows.length === 0) return end('No orders yet. Buyers will send offers on your listings.');
    const lines = rows.map(
      (o) => `${o.orderNumber.slice(-6)} ${o.cropSnapshot} ${dec(o.quantityKg).toFixed(0)}kg ${o.status.toLowerCase().replace('_', ' ')}`,
    );
    return end(`Your orders:\n${lines.join('\n')}`);
  }

  private async prices(s: string[]): Promise<string> {
    if (s.length === 0) return con(`Price for which crop?\n${menu(SHORT_CROPS)}`);
    const crop = pick(SHORT_CROPS, s[0]);
    if (!crop) return end('Invalid crop. Dial again to start over.');
    const [p] = await this.market.prices({ crop });
    if (!p || (p.soldAvgPerKg === null && p.lowestAskPerKg === null)) return end(`${crop}: no recent sales or listings yet.`);
    const sold = p.soldAvgPerKg ? `Sold avg: KES ${dec(p.soldAvgPerKg).toFixed(0)}/kg (${p.sales} sales)` : 'No sales in 30 days';
    const ask = p.lowestAskPerKg ? `\nAsking: KES ${dec(p.lowestAskPerKg).toFixed(0)}-${dec(p.highestAskPerKg!).toFixed(0)}/kg` : '';
    return end(`${crop}\n${sold}${ask}`);
  }
}
