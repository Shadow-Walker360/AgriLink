import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, lt, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { AuditService } from '../audit/audit.service';
import { isUniqueViolation } from '../common/errors';
import { dec, toMoney, toQty } from '../common/money';
import { DB, Database, Tx } from '../db/db.module';
import { listings, offers, users } from '../db/schema';
import { OrdersService } from '../orders/orders.service';
import { CounterOfferDto, CreateOfferDto } from './offers.dto';

type OfferRow = typeof offers.$inferSelect;
const DEFAULT_EXPIRY_HOURS = 48;
const hoursFromNow = (h: number) => new Date(Date.now() + h * 3_600_000);

@Injectable()
export class OffersService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly orders: OrdersService,
  ) {}

  async create(buyerId: string, listingId: string, dto: CreateOfferDto) {
    this.assertPositive(dto.quantityKg, dto.pricePerKg);
    const [listing] = await this.db.select().from(listings).where(eq(listings.id, listingId)).limit(1);
    if (!listing || listing.status !== 'ACTIVE') throw new NotFoundException('This listing is not available');
    if (listing.sellerId === buyerId) throw new BadRequestException('You cannot make an offer on your own listing');
    if (dto.deliveryMode === 'DELIVER' && !dto.deliveryLocation) throw new BadRequestException('Tell the seller where to deliver');
    const available = dec(listing.quantityKg).minus(listing.reservedKg).minus(listing.soldKg);
    if (dec(dto.quantityKg).gt(available)) throw new ConflictException(`Only ${toQty(available)} kg is available`);

    try {
      return await this.db.transaction(async (tx) => {
        const [offer] = await tx
          .insert(offers)
          .values({
            listingId,
            buyerId,
            sellerId: listing.sellerId,
            proposedBy: buyerId,
            quantityKg: toQty(dto.quantityKg),
            pricePerKg: toMoney(dto.pricePerKg),
            deliveryMode: dto.deliveryMode,
            deliveryLocation: dto.deliveryLocation,
            note: dto.note,
            expiresAt: hoursFromNow(dto.expiresInHours ?? DEFAULT_EXPIRY_HOURS),
          })
          .returning();
        await this.audit.recordTransition('offer', offer.id, null, 'PENDING', buyerId, 'offer made', tx);
        return offer;
      });
    } catch (err) {
      if (isUniqueViolation(err, 'offers_one_pending_per_buyer')) {
        throw new ConflictException('You already have an offer waiting on this listing. Withdraw it first or wait for a reply');
      }
      throw err;
    }
  }

  async listMine(userId: string, role: string, listingId?: string) {
    const mine = role === 'FARMER' ? eq(offers.sellerId, userId) : eq(offers.buyerId, userId);
    await this.expireOverdue();
    const buyer = alias(users, 'buyer');
    const seller = alias(users, 'seller');
    const rows = await this.db
      .select({
        offer: offers,
        crop: listings.crop,
        grade: listings.grade,
        askingPricePerKg: listings.pricePerKg,
        buyerName: buyer.fullName,
        sellerName: seller.fullName,
      })
      .from(offers)
      .innerJoin(listings, eq(listings.id, offers.listingId))
      .innerJoin(buyer, eq(buyer.id, offers.buyerId))
      .innerJoin(seller, eq(seller.id, offers.sellerId))
      .where(listingId ? and(mine, eq(offers.listingId, listingId)) : mine)
      .orderBy(desc(offers.createdAt));
    return rows.map((r) => ({
      ...r.offer,
      crop: r.crop,
      grade: r.grade,
      askingPricePerKg: r.askingPricePerKg,
      buyerName: r.buyerName,
      sellerName: r.sellerName,
    }));
  }

  async thread(userId: string, offerId: string) {
    const offer = await this.mustParticipate(this.db, userId, offerId);
    await this.expireOverdue();
    const all = await this.db
      .select()
      .from(offers)
      .where(and(eq(offers.listingId, offer.listingId), eq(offers.buyerId, offer.buyerId)))
      .orderBy(offers.createdAt);
    return all;
  }

  /** The party who did not make the latest proposal may accept it. Accepting creates the order and reserves the stock atomically. */
  async accept(userId: string, offerId: string) {
    return this.db.transaction(async (tx) => {
      const offer = await this.lockPendingForResponder(tx, userId, offerId);
      const order = await this.orders.createFromOffer(
        tx,
        {
          offerId: offer.id,
          listingId: offer.listingId,
          buyerId: offer.buyerId,
          sellerId: offer.sellerId,
          quantityKg: offer.quantityKg,
          pricePerKg: offer.pricePerKg,
          deliveryMode: offer.deliveryMode,
          deliveryLocation: offer.deliveryLocation,
        },
        userId,
      );
      await this.setStatus(tx, offer, 'ACCEPTED', userId);
      return { offerId: offer.id, order };
    });
  }

  async reject(userId: string, offerId: string) {
    return this.db.transaction(async (tx) => {
      const offer = await this.lockPendingForResponder(tx, userId, offerId);
      await this.setStatus(tx, offer, 'REJECTED', userId);
      return { ...offer, status: 'REJECTED' as const };
    });
  }

  async counter(userId: string, offerId: string, dto: CounterOfferDto) {
    this.assertPositive(dto.quantityKg, dto.pricePerKg);
    return this.db.transaction(async (tx) => {
      const parent = await this.lockPendingForResponder(tx, userId, offerId);
      const [listing] = await tx.select().from(listings).where(eq(listings.id, parent.listingId)).limit(1);
      if (listing.status !== 'ACTIVE') throw new ConflictException('This listing is no longer available');
      const available = dec(listing.quantityKg).minus(listing.reservedKg).minus(listing.soldKg);
      if (dec(dto.quantityKg).gt(available)) throw new ConflictException(`Only ${toQty(available)} kg is available`);

      await this.setStatus(tx, parent, 'COUNTERED', userId);
      const [next] = await tx
        .insert(offers)
        .values({
          listingId: parent.listingId,
          buyerId: parent.buyerId,
          sellerId: parent.sellerId,
          parentOfferId: parent.id,
          proposedBy: userId,
          quantityKg: toQty(dto.quantityKg),
          pricePerKg: toMoney(dto.pricePerKg),
          deliveryMode: dto.deliveryMode ?? parent.deliveryMode,
          deliveryLocation: dto.deliveryLocation ?? parent.deliveryLocation,
          note: dto.note,
          expiresAt: hoursFromNow(dto.expiresInHours ?? DEFAULT_EXPIRY_HOURS),
        })
        .returning();
      await this.audit.recordTransition('offer', next.id, null, 'PENDING', userId, 'counteroffer', tx);
      return next;
    });
  }

  /** The party who made the latest proposal can take it back while it is still waiting. */
  async withdraw(userId: string, offerId: string) {
    return this.db.transaction(async (tx) => {
      const offer = await this.lockOffer(tx, offerId);
      if (offer.proposedBy !== userId) throw new ForbiddenException('Only the person who made this offer can withdraw it');
      this.assertWaiting(offer);
      await this.setStatus(tx, offer, 'WITHDRAWN', userId);
      return { ...offer, status: 'WITHDRAWN' as const };
    });
  }

  /** Marks overdue offers as expired. Also run on a schedule so the data stays tidy. */
  async expireOverdue(): Promise<number> {
    const rows = await this.db
      .update(offers)
      .set({ status: 'EXPIRED', respondedAt: new Date() })
      .where(and(eq(offers.status, 'PENDING'), lt(offers.expiresAt, new Date())))
      .returning({ id: offers.id });
    for (const r of rows) await this.audit.recordTransition('offer', r.id, 'PENDING', 'EXPIRED', null, 'expired');
    return rows.length;
  }

  /* ---------- helpers ---------- */

  private assertPositive(quantityKg: string, pricePerKg: string) {
    if (!dec(quantityKg).gt(0)) throw new BadRequestException('Quantity must be more than zero');
    if (!dec(pricePerKg).gt(0)) throw new BadRequestException('Price must be more than zero');
  }

  private assertWaiting(offer: OfferRow) {
    if (offer.status !== 'PENDING') throw new ConflictException(`This offer is already ${offer.status.toLowerCase()}`);
    if (offer.expiresAt < new Date()) throw new ConflictException('This offer has expired');
  }

  private async lockOffer(tx: Tx, id: string): Promise<OfferRow> {
    const [offer] = await tx.select().from(offers).where(eq(offers.id, id)).for('update').limit(1);
    if (!offer) throw new NotFoundException('Offer not found');
    return offer;
  }

  private async mustParticipate(executor: Database | Tx, userId: string, id: string): Promise<OfferRow> {
    const [offer] = await executor
      .select()
      .from(offers)
      .where(and(eq(offers.id, id), or(eq(offers.buyerId, userId), eq(offers.sellerId, userId))))
      .limit(1);
    if (!offer) throw new NotFoundException('Offer not found');
    return offer;
  }

  /** Locks the offer, checks the caller is a party but not the proposer, and that it is still open. */
  private async lockPendingForResponder(tx: Tx, userId: string, id: string): Promise<OfferRow> {
    const offer = await this.lockOffer(tx, id);
    if (offer.buyerId !== userId && offer.sellerId !== userId) throw new NotFoundException('Offer not found');
    if (offer.proposedBy === userId)
      throw new ForbiddenException('You made this offer. Wait for the other side to respond, or withdraw it');
    this.assertWaiting(offer);
    return offer;
  }

  private async setStatus(tx: Tx, offer: OfferRow, to: OfferRow['status'], actorId: string) {
    await tx.update(offers).set({ status: to, respondedAt: new Date() }).where(eq(offers.id, offer.id));
    await this.audit.recordTransition('offer', offer.id, offer.status, to, actorId, undefined, tx);
  }
}
