import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, or, sql } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import { PLATFORM_FEE_RATE } from '../common/catalog';
import { dec, toMoney, toQty } from '../common/money';
import { DB, Database, Executor, Tx } from '../db/db.module';
import { deliveries, listings, orders, payments, users } from '../db/schema';
import { SettlementsService } from '../settlements/settlements.service';
import { canMove, DELIVERY_TRANSITIONS, DeliveryStatus, ORDER_TRANSITIONS, OrderStatus } from './order-state';

type OrderRow = typeof orders.$inferSelect;

@Injectable()
export class OrdersService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly settlements: SettlementsService,
  ) {}

  /** Creates an order from an accepted offer and reserves the stock. Must run inside the caller's transaction. */
  async createFromOffer(
    tx: Tx,
    input: {
      offerId: string;
      listingId: string;
      buyerId: string;
      sellerId: string;
      quantityKg: string;
      pricePerKg: string;
      deliveryMode: 'COLLECT' | 'DELIVER';
      deliveryLocation: string | null;
    },
    actorId: string,
  ): Promise<OrderRow> {
    const [listing] = await tx.select().from(listings).where(eq(listings.id, input.listingId)).for('update').limit(1);
    if (!listing || listing.status !== 'ACTIVE') throw new ConflictException('This listing is no longer available');
    const available = dec(listing.quantityKg).minus(listing.reservedKg).minus(listing.soldKg);
    if (available.lt(input.quantityKg)) {
      throw new ConflictException(`Only ${toQty(available)} kg is still available, which is less than this offer`);
    }

    // M-Pesa charges whole shillings, so the amounts are rounded once, here, and never again.
    const subtotal = dec(input.quantityKg).times(input.pricePerKg).toDecimalPlaces(0);
    const fee = subtotal.times(PLATFORM_FEE_RATE).toDecimalPlaces(0);
    const { rows } = await tx.execute<{ n: string }>(sql`select nextval('order_number_seq')::text as n`);
    const orderNumber = `AL-${new Date().getUTCFullYear()}-${rows[0].n.padStart(6, '0')}`;

    await tx
      .update(listings)
      .set({ reservedKg: toQty(dec(listing.reservedKg).plus(input.quantityKg)), version: listing.version + 1, updatedAt: new Date() })
      .where(eq(listings.id, listing.id));

    const [order] = await tx
      .insert(orders)
      .values({
        orderNumber,
        listingId: listing.id,
        offerId: input.offerId,
        buyerId: input.buyerId,
        sellerId: input.sellerId,
        quantityKg: toQty(input.quantityKg),
        pricePerKg: toMoney(input.pricePerKg),
        subtotal: toMoney(subtotal),
        platformFee: toMoney(fee),
        total: toMoney(dec(toMoney(subtotal)).plus(toMoney(fee))),
        deliveryMode: input.deliveryMode,
        deliveryLocation: input.deliveryLocation,
        cropSnapshot: listing.crop,
        gradeSnapshot: listing.grade,
        countySnapshot: listing.county,
      })
      .returning();
    await tx.insert(deliveries).values({ orderId: order.id });
    await this.audit.recordTransition('order', order.id, null, 'AWAITING_PAYMENT', actorId, 'offer accepted', tx);
    await this.audit.record(
      { actorId, action: 'order.created', entityType: 'order', entityId: order.id, metadata: { offerId: input.offerId } },
      tx,
    );
    return order;
  }

  async listMine(userId: string, role: string) {
    const mine = role === 'FARMER' ? eq(orders.sellerId, userId) : eq(orders.buyerId, userId);
    return this.db.select().from(orders).where(mine).orderBy(desc(orders.createdAt));
  }

  async getForParty(userId: string, id: string) {
    const [order] = await this.db.select().from(orders).where(eq(orders.id, id)).limit(1);
    if (!order) throw new NotFoundException('Order not found');
    if (order.buyerId !== userId && order.sellerId !== userId) throw new NotFoundException('Order not found');
    const [delivery] = await this.db.select().from(deliveries).where(eq(deliveries.orderId, id)).limit(1);
    const parties = await this.db
      .select({ id: users.id, name: users.fullName, phone: users.phone })
      .from(users)
      .where(or(eq(users.id, order.buyerId), eq(users.id, order.sellerId)));
    // Contact details are shared only between the two parties of a paid order.
    const paid = order.status !== 'AWAITING_PAYMENT' && order.status !== 'CANCELLED';
    const present = (p: { id: string; name: string; phone: string }) => ({ name: p.name, phone: paid ? p.phone : undefined });
    return {
      ...order,
      delivery,
      buyer: present(parties.find((p) => p.id === order.buyerId)!),
      seller: present(parties.find((p) => p.id === order.sellerId)!),
    };
  }

  /** Buyer cancels before paying. Releases the reservation. */
  async cancelUnpaid(userId: string, id: string, reason?: string) {
    return this.db.transaction(async (tx) => {
      const order = await this.lock(tx, id);
      if (order.buyerId !== userId) throw new ForbiddenException('Only the buyer can cancel an unpaid order');
      const active = await tx
        .select({ id: payments.id })
        .from(payments)
        .where(and(eq(payments.orderId, id), or(eq(payments.status, 'CREATED'), eq(payments.status, 'PENDING'))))
        .limit(1);
      if (active.length > 0) throw new ConflictException('A payment is in progress for this order. Wait a minute and try again');
      await this.cancelAndRelease(tx, order, userId, reason ?? 'cancelled by buyer');
      return this.reload(tx, id);
    });
  }

  /** Used by the payment-expiry job as well as buyer cancellation. */
  async cancelAndRelease(tx: Tx, order: OrderRow, actorId: string | null, reason: string): Promise<void> {
    if (order.status !== 'AWAITING_PAYMENT')
      throw new ConflictException('Only an order that is still awaiting payment can be cancelled this way');
    await this.moveOrder(tx, order, 'CANCELLED', actorId, reason);
    await this.releaseReservation(tx, order);
  }

  async dispatch(sellerId: string, id: string) {
    return this.db.transaction(async (tx) => {
      const order = await this.lock(tx, id);
      if (order.sellerId !== sellerId) throw new ForbiddenException('Only the seller can dispatch this order');
      if (order.status !== 'CONFIRMED') throw new ConflictException('Only a paid order can be dispatched');
      await this.moveDelivery(tx, id, 'DISPATCHED', { dispatchedAt: new Date() });
      await this.moveOrder(tx, order, 'IN_FULFILMENT', sellerId, 'dispatched');
      return this.reload(tx, id);
    });
  }

  async markDelivered(sellerId: string, id: string, deliveredKg: string) {
    if (!dec(deliveredKg).gt(0)) throw new BadRequestException('Delivered quantity must be more than zero');
    return this.db.transaction(async (tx) => {
      const order = await this.lock(tx, id);
      if (order.sellerId !== sellerId) throw new ForbiddenException('Only the seller can record delivery');
      if (order.status !== 'IN_FULFILMENT') throw new ConflictException('This order is not out for delivery');
      if (dec(deliveredKg).gt(order.quantityKg)) throw new BadRequestException('You cannot deliver more than was ordered');
      await this.moveDelivery(tx, id, 'DELIVERED', { deliveredAt: new Date(), deliveredKg: toQty(deliveredKg) });
      await this.audit.record(
        { actorId: sellerId, action: 'order.delivered', entityType: 'order', entityId: id, metadata: { deliveredKg } },
        tx,
      );
      return this.reload(tx, id);
    });
  }

  /** Buyer confirms receipt. Accepting less than was ordered is a partial acceptance; the rest returns to the listing. */
  async acceptDelivery(buyerId: string, id: string, acceptedKg?: string) {
    return this.db.transaction(async (tx) => {
      const order = await this.lock(tx, id);
      if (order.buyerId !== buyerId) throw new ForbiddenException('Only the buyer can confirm receipt');
      if (order.status !== 'IN_FULFILMENT') throw new ConflictException('This order is not awaiting confirmation');
      const [delivery] = await tx.select().from(deliveries).where(eq(deliveries.orderId, id)).limit(1);
      if (delivery.status !== 'DELIVERED') throw new ConflictException('The seller has not marked this order as delivered yet');

      const delivered = dec(delivery.deliveredKg ?? '0');
      const accepted = dec(acceptedKg ?? delivered);
      if (!accepted.gt(0))
        throw new BadRequestException('Accepted quantity must be more than zero. To reject the delivery, raise a dispute');
      if (accepted.gt(delivered)) throw new BadRequestException('You cannot accept more than was delivered');

      await this.finishAcceptance(tx, order, accepted.toString(), buyerId);
      return this.reload(tx, id);
    });
  }

  /**
   * Shared by the buyer's confirmation and by a dispute ruling in the seller's favour: records what was accepted,
   * moves reserved stock to sold, returns the unaccepted remainder to the listing, and prepares the farmer's settlement.
   */
  async finishAcceptance(tx: Tx, order: OrderRow, acceptedKg: string, actorId: string): Promise<void> {
    const accepted = dec(acceptedKg);
    const partial = accepted.lt(order.quantityKg);
    await this.moveDelivery(tx, order.id, partial ? 'PARTIALLY_ACCEPTED' : 'ACCEPTED', { acceptedKg: toQty(accepted) });
    await this.moveOrder(tx, order, 'FULFILLED', actorId, partial ? 'partially accepted' : 'accepted');

    const [listing] = await tx.select().from(listings).where(eq(listings.id, order.listingId)).for('update').limit(1);
    const sold = dec(listing.soldKg).plus(accepted);
    const reserved = dec(listing.reservedKg).minus(order.quantityKg);
    const exhausted = dec(listing.quantityKg).minus(sold).minus(reserved).lte(0) && reserved.lte(0);
    await tx
      .update(listings)
      .set({
        soldKg: toQty(sold),
        reservedKg: toQty(reserved),
        status: exhausted ? 'SOLD_OUT' : listing.status,
        version: listing.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(listings.id, listing.id));
    await this.settlements.createFor(tx, order, toQty(accepted));
  }

  /* ---------- internals shared with payments, settlement and disputes ---------- */

  async lock(executor: Executor, id: string): Promise<OrderRow> {
    const [order] = await executor.select().from(orders).where(eq(orders.id, id)).for('update').limit(1);
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  async moveOrder(tx: Executor, order: OrderRow, to: OrderStatus, actorId: string | null, reason?: string): Promise<void> {
    if (!canMove(ORDER_TRANSITIONS, order.status as OrderStatus, to)) {
      throw new ConflictException(
        `An order that is ${order.status.toLowerCase().replace('_', ' ')} cannot become ${to.toLowerCase().replace('_', ' ')}`,
      );
    }
    const updated = await tx
      .update(orders)
      .set({ status: to, version: order.version + 1, updatedAt: new Date() })
      .where(and(eq(orders.id, order.id), eq(orders.version, order.version)))
      .returning({ id: orders.id });
    if (updated.length === 0) throw new ConflictException('This order changed. Reload and try again');
    await this.audit.recordTransition('order', order.id, order.status, to, actorId, reason, tx);
  }

  async moveDelivery(
    tx: Executor,
    orderId: string,
    to: DeliveryStatus,
    patch: Partial<typeof deliveries.$inferInsert> = {},
  ): Promise<void> {
    const [current] = await tx.select().from(deliveries).where(eq(deliveries.orderId, orderId)).for('update').limit(1);
    if (!canMove(DELIVERY_TRANSITIONS, current.status as DeliveryStatus, to)) {
      throw new ConflictException(`Delivery cannot move from ${current.status.toLowerCase()} to ${to.toLowerCase()}`);
    }
    await tx
      .update(deliveries)
      .set({ ...patch, status: to, updatedAt: new Date() })
      .where(eq(deliveries.id, current.id));
    await this.audit.recordTransition('delivery', current.id, current.status, to, null, undefined, tx);
  }

  async releaseReservation(tx: Executor, order: OrderRow): Promise<void> {
    const [listing] = await tx.select().from(listings).where(eq(listings.id, order.listingId)).for('update').limit(1);
    await tx
      .update(listings)
      .set({ reservedKg: toQty(dec(listing.reservedKg).minus(order.quantityKg)), version: listing.version + 1, updatedAt: new Date() })
      .where(eq(listings.id, listing.id));
  }

  private async reload(executor: Executor, id: string): Promise<OrderRow> {
    const [order] = await executor.select().from(orders).where(eq(orders.id, id)).limit(1);
    return order;
  }
}
