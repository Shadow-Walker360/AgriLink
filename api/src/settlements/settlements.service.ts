import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import { PLATFORM_FEE_RATE } from '../common/catalog';
import { dec } from '../common/money';
import { DB, Database, Tx } from '../db/db.module';
import { disputes, orders, settlements, users } from '../db/schema';
import { ACCOUNTS, LedgerService, sellerPayable } from '../ledger/ledger.service';
import { RefundsService } from '../refunds/refunds.service';

type OrderRow = typeof orders.$inferSelect;

@Injectable()
export class SettlementsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly ledger: LedgerService,
    private readonly refunds: RefundsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Called when goods are accepted. The farmer is owed the value of what was accepted; the platform earns its fee on that;
   * anything the buyer paid beyond that is queued as a refund. All three come out of the money held for the order.
   */
  async createFor(tx: Tx, order: OrderRow, acceptedKg: string) {
    const goods = dec(acceptedKg).times(order.pricePerKg).toDecimalPlaces(0);
    const fee = goods.times(PLATFORM_FEE_RATE).toDecimalPlaces(0);
    const refundDue = dec(order.total).minus(goods).minus(fee);
    if (refundDue.lt(0)) throw new ConflictException('Accepted quantity is worth more than the order');

    const [settlement] = await tx
      .insert(settlements)
      .values({
        orderId: order.id,
        sellerId: order.sellerId,
        grossAmount: goods.plus(fee).toFixed(4),
        feeAmount: fee.toFixed(4),
        netAmount: goods.toFixed(4),
      })
      .returning();

    const lines = [
      { account: ACCOUNTS.ORDER_FUNDS_HELD, debit: dec(order.total).toFixed(4) },
      { account: sellerPayable(order.sellerId), credit: goods.toFixed(4) },
      ...(fee.gt(0) ? [{ account: ACCOUNTS.COMMISSION_REVENUE, credit: fee.toFixed(4) }] : []),
      ...(refundDue.gt(0) ? [{ account: ACCOUNTS.BUYER_REFUNDS_PAYABLE, credit: refundDue.toFixed(4) }] : []),
    ];
    await this.ledger.post(tx, {
      reference: `settlement:${settlement.id}:accrual`,
      type: 'SETTLEMENT_ACCRUED',
      description: `Order ${order.orderNumber} accepted`,
      orderId: order.id,
      settlementId: settlement.id,
      lines,
    });
    if (refundDue.gt(0)) {
      await this.refunds.createRow(tx, {
        orderId: order.id,
        buyerId: order.buyerId,
        amount: refundDue.toFixed(4),
        reason: 'Part of the order was not accepted',
      });
    }
    await this.audit.record(
      {
        action: 'settlement.created',
        entityType: 'settlement',
        entityId: settlement.id,
        metadata: { orderId: order.id, net: goods.toFixed(4), fee: fee.toFixed(4), refundDue: refundDue.toFixed(4) },
      },
      tx,
    );
    return settlement;
  }

  async list(status?: 'PENDING_APPROVAL' | 'COMPLETED') {
    const rows = await this.db
      .select({ settlement: settlements, orderNumber: orders.orderNumber, sellerName: users.fullName, sellerPhone: users.phone })
      .from(settlements)
      .innerJoin(orders, eq(orders.id, settlements.orderId))
      .innerJoin(users, eq(users.id, settlements.sellerId))
      .where(status ? eq(settlements.status, status) : undefined)
      .orderBy(desc(settlements.createdAt))
      .limit(200);
    return rows.map((r) => ({ ...r.settlement, orderNumber: r.orderNumber, sellerName: r.sellerName, sellerPhone: r.sellerPhone }));
  }

  /** The operator pays the farmer through M-Pesa, then records the reference. Blocked while a dispute is open. */
  async approve(tx: Tx, adminId: string, id: string, payoutReference: string) {
    const [settlement] = await tx.select().from(settlements).where(eq(settlements.id, id)).for('update').limit(1);
    if (!settlement) throw new NotFoundException('Settlement not found');
    if (settlement.status !== 'PENDING_APPROVAL') throw new ConflictException('This settlement is already paid out');
    const open = await tx
      .select({ id: disputes.id })
      .from(disputes)
      .where(and(eq(disputes.orderId, settlement.orderId), eq(disputes.status, 'OPEN')))
      .limit(1);
    if (open.length > 0) throw new ConflictException('There is an open dispute on this order');

    const [done] = await tx
      .update(settlements)
      .set({ status: 'COMPLETED', approvedBy: adminId, payoutReference, completedAt: new Date() })
      .where(eq(settlements.id, id))
      .returning();
    await this.ledger.post(tx, {
      reference: `settlement:${id}:paid`,
      type: 'SETTLEMENT_PAID',
      description: `Farmer paid, M-Pesa ref ${payoutReference}`,
      orderId: settlement.orderId,
      settlementId: id,
      createdBy: adminId,
      lines: [
        { account: sellerPayable(settlement.sellerId), debit: settlement.netAmount },
        { account: ACCOUNTS.MPESA_CLEARING, credit: settlement.netAmount },
      ],
    });
    await this.audit.record(
      { actorId: adminId, action: 'settlement.paid', entityType: 'settlement', entityId: id, metadata: { payoutReference } },
      tx,
    );
    return done;
  }
}
