import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import { DB, Database, Executor, Tx } from '../db/db.module';
import { orders, payments, refunds, users } from '../db/schema';
import { and } from 'drizzle-orm';
import { ACCOUNTS, LedgerService } from '../ledger/ledger.service';

@Injectable()
export class RefundsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  /** Moves money the platform holds for an order into "owed to buyer" and queues the refund for payout. */
  async queue(
    tx: Tx,
    input: { orderId: string; buyerId: string; paymentId?: string; amount: string; reason: string; reference: string; orderNumber: string },
  ) {
    await this.ledger.post(tx, {
      reference: `${input.reference}:refund-accrual`,
      type: 'REFUND_ACCRUED',
      description: `Refund owed to buyer for order ${input.orderNumber}: ${input.reason}`,
      orderId: input.orderId,
      paymentId: input.paymentId,
      lines: [
        { account: ACCOUNTS.ORDER_FUNDS_HELD, debit: input.amount },
        { account: ACCOUNTS.BUYER_REFUNDS_PAYABLE, credit: input.amount },
      ],
    });
    return this.createRow(tx, input);
  }

  /** Creates the refund record only, for callers that post the ledger entry themselves. */
  async createRow(tx: Executor, input: { orderId: string; buyerId: string; paymentId?: string; amount: string; reason: string }) {
    const [row] = await tx
      .insert(refunds)
      .values({ orderId: input.orderId, buyerId: input.buyerId, paymentId: input.paymentId, amount: input.amount, reason: input.reason })
      .returning();
    await this.audit.record(
      { action: 'refund.queued', entityType: 'refund', entityId: row.id, metadata: { orderId: input.orderId, amount: input.amount } },
      tx,
    );
    return row;
  }

  async list(status?: 'PENDING' | 'COMPLETED') {
    const rows = await this.db
      .select({ refund: refunds, orderNumber: orders.orderNumber, buyerName: users.fullName, buyerPhone: users.phone })
      .from(refunds)
      .innerJoin(orders, eq(orders.id, refunds.orderId))
      .innerJoin(users, eq(users.id, refunds.buyerId))
      .where(status ? eq(refunds.status, status) : undefined)
      .orderBy(desc(refunds.createdAt))
      .limit(200);
    return rows.map((r) => ({ ...r.refund, orderNumber: r.orderNumber, buyerName: r.buyerName, buyerPhone: r.buyerPhone }));
  }

  /** The operator sends the money back through M-Pesa, then records the M-Pesa reference here. */
  async complete(adminId: string, id: string, payoutReference: string) {
    return this.db.transaction(async (tx) => {
      const [refund] = await tx.select().from(refunds).where(eq(refunds.id, id)).for('update').limit(1);
      if (!refund) throw new NotFoundException('Refund not found');
      if (refund.status !== 'PENDING') throw new ConflictException('This refund is already completed');
      const [done] = await tx
        .update(refunds)
        .set({ status: 'COMPLETED', payoutReference, completedBy: adminId, completedAt: new Date() })
        .where(eq(refunds.id, id))
        .returning();
      await this.ledger.post(tx, {
        reference: `refund:${id}:paid`,
        type: 'REFUND_PAID',
        description: `Refund paid out, M-Pesa ref ${payoutReference}`,
        orderId: refund.orderId,
        createdBy: adminId,
        lines: [
          { account: ACCOUNTS.BUYER_REFUNDS_PAYABLE, debit: refund.amount },
          { account: ACCOUNTS.MPESA_CLEARING, credit: refund.amount },
        ],
      });
      if (refund.paymentId) {
        // A payment that arrived after its order was cancelled is fully returned once the refund is paid.
        await tx
          .update(payments)
          .set({ status: 'REFUNDED', updatedAt: new Date() })
          .where(and(eq(payments.id, refund.paymentId), eq(payments.status, 'REFUND_PENDING')));
      }
      await this.audit.record(
        { actorId: adminId, action: 'refund.completed', entityType: 'refund', entityId: id, metadata: { payoutReference } },
        tx,
      );
      return done;
    });
  }
}
