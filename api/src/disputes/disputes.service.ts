import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, or } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import { isUniqueViolation } from '../common/errors';
import { dec } from '../common/money';
import { DB, Database } from '../db/db.module';
import { deliveries, disputes, orders, payments, users } from '../db/schema';
import { OrdersService } from '../orders/orders.service';
import { RefundsService } from '../refunds/refunds.service';

export interface ResolveDisputeInput {
  outcome: 'REFUND_BUYER' | 'PAY_SELLER';
  /** For PAY_SELLER: how much of the delivery counts as accepted. Defaults to everything the seller delivered. */
  acceptedKg?: string;
  note: string;
}

@Injectable()
export class DisputesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly orders: OrdersService,
    private readonly refunds: RefundsService,
    private readonly audit: AuditService,
  ) {}

  /** Either party can raise a dispute after payment and before the buyer has accepted the goods. */
  async raise(userId: string, orderId: string, reason: string) {
    try {
      return await this.db.transaction(async (tx) => {
        const order = await this.orders.lock(tx, orderId);
        if (order.buyerId !== userId && order.sellerId !== userId) throw new NotFoundException('Order not found');
        if (order.status !== 'CONFIRMED' && order.status !== 'IN_FULFILMENT') {
          throw new ConflictException('A dispute can only be raised on a paid order that the buyer has not accepted yet');
        }
        const [dispute] = await tx.insert(disputes).values({ orderId, raisedBy: userId, reason }).returning();
        await this.orders.moveOrder(tx, order, 'DISPUTED', userId, 'dispute raised');
        await this.audit.record(
          { actorId: userId, action: 'dispute.raised', entityType: 'dispute', entityId: dispute.id, metadata: { orderId } },
          tx,
        );
        return dispute;
      });
    } catch (err) {
      if (isUniqueViolation(err, 'disputes_one_open_per_order'))
        throw new ConflictException('There is already an open dispute on this order');
      throw err;
    }
  }

  mine(userId: string) {
    return this.db
      .select({ dispute: disputes })
      .from(disputes)
      .innerJoin(orders, eq(orders.id, disputes.orderId))
      .where(or(eq(orders.buyerId, userId), eq(orders.sellerId, userId)))
      .orderBy(desc(disputes.createdAt))
      .then((rows) => rows.map((r) => r.dispute));
  }

  async list(status?: 'OPEN' | 'RESOLVED') {
    const rows = await this.db
      .select({
        dispute: disputes,
        orderNumber: orders.orderNumber,
        total: orders.total,
        raisedByName: users.fullName,
        raisedByRole: users.role,
      })
      .from(disputes)
      .innerJoin(orders, eq(orders.id, disputes.orderId))
      .innerJoin(users, eq(users.id, disputes.raisedBy))
      .where(status ? eq(disputes.status, status) : undefined)
      .orderBy(desc(disputes.createdAt))
      .limit(200);
    return rows.map((r) => ({
      ...r.dispute,
      orderNumber: r.orderNumber,
      orderTotal: r.total,
      raisedByName: r.raisedByName,
      raisedByRole: r.raisedByRole,
    }));
  }

  async resolve(adminId: string, id: string, input: ResolveDisputeInput) {
    return this.db.transaction(async (tx) => {
      const [dispute] = await tx.select().from(disputes).where(eq(disputes.id, id)).for('update').limit(1);
      if (!dispute) throw new NotFoundException('Dispute not found');
      if (dispute.status !== 'OPEN') throw new ConflictException('This dispute is already resolved');
      const order = await this.orders.lock(tx, dispute.orderId);

      if (input.outcome === 'REFUND_BUYER') {
        await this.orders.moveOrder(tx, order, 'CANCELLED', adminId, `dispute: refund buyer. ${input.note}`);
        await this.orders.releaseReservation(tx, order);
        const [paid] = await tx
          .select({ id: payments.id })
          .from(payments)
          .where(and(eq(payments.orderId, order.id), eq(payments.status, 'SUCCEEDED')))
          .limit(1);
        await this.refunds.queue(tx, {
          orderId: order.id,
          buyerId: order.buyerId,
          paymentId: paid?.id,
          amount: dec(order.total).toFixed(4),
          reason: `Dispute ruled in the buyer's favour`,
          reference: `dispute:${id}`,
          orderNumber: order.orderNumber,
        });
      } else {
        const [delivery] = await tx.select().from(deliveries).where(eq(deliveries.orderId, order.id)).limit(1);
        if (delivery.status !== 'DELIVERED') {
          throw new BadRequestException('The seller has not recorded a delivery, so there is nothing to pay for. Refund the buyer instead');
        }
        const delivered = dec(delivery.deliveredKg ?? '0');
        const accepted = dec(input.acceptedKg ?? delivered);
        if (!accepted.gt(0) || accepted.gt(delivered))
          throw new BadRequestException('Accepted quantity must be more than zero and no more than was delivered');
        await this.orders.finishAcceptance(tx, order, accepted.toString(), adminId);
      }

      const [resolved] = await tx
        .update(disputes)
        .set({
          status: 'RESOLVED',
          resolution: input.note,
          refundBuyer: input.outcome === 'REFUND_BUYER',
          resolvedBy: adminId,
          resolvedAt: new Date(),
        })
        .where(eq(disputes.id, id))
        .returning();
      await this.audit.record(
        { actorId: adminId, action: 'dispute.resolved', entityType: 'dispute', entityId: id, metadata: { outcome: input.outcome } },
        tx,
      );
      return resolved;
    });
  }
}
