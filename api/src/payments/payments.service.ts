import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { and, eq, inArray, lt } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import { normaliseKenyanPhone } from '../common/phone';
import { dec } from '../common/money';
import { DB, Database } from '../db/db.module';
import { orders, payments, providerEvents, users } from '../db/schema';
import { ACCOUNTS, LedgerService } from '../ledger/ledger.service';
import { MpesaClient, MpesaError } from '../mpesa/mpesa.client';
import { OrdersService } from '../orders/orders.service';
import { RefundsService } from '../refunds/refunds.service';

type PaymentRow = typeof payments.$inferSelect;
const PROVIDER = 'MPESA_STK';
const KEY_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

const FAILURE_REASONS: Record<string, string> = {
  '1': 'Your M-Pesa balance was not enough',
  '1001': 'Another M-Pesa transaction was in progress on your phone',
  '1019': 'The request took too long',
  '1025': 'The M-Pesa request could not be delivered to your phone',
  '1032': 'You cancelled the payment on your phone',
  '1037': 'You did not enter your M-Pesa PIN in time',
  '2001': 'The M-Pesa PIN was wrong',
};
const failureText = (code: string, desc: string) => FAILURE_REASONS[code] ?? (desc || 'The payment did not go through');

export interface CallbackResult {
  checkoutRequestId: string;
  resultCode: string;
  resultDesc: string;
  amount?: string;
  receipt?: string;
}

export type ApplyOutcome = 'confirmed' | 'failed' | 'refund_pending' | 'needs_review' | 'unmatched' | 'ignored';

export function presentPayment(p: PaymentRow) {
  return {
    id: p.id,
    orderId: p.orderId,
    status: p.status,
    amount: p.amount,
    currency: p.currency,
    phone: p.payerPhone,
    receipt: p.providerReference,
    failureReason: p.failureReason,
    createdAt: p.createdAt,
    confirmedAt: p.confirmedAt,
  };
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger('Payments');

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly mpesa: MpesaClient,
    private readonly ledger: LedgerService,
    private readonly orders: OrdersService,
    private readonly refunds: RefundsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Starts an STK Push for an order. Safe to retry with the same Idempotency-Key: the same payment comes back
   * and the customer is never prompted twice.
   */
  async initiate(buyerId: string, orderId: string, idempotencyKey: string | undefined, phoneInput?: string) {
    if (!this.mpesa.enabled) throw new ServiceUnavailableException('Payments are not available right now');
    if (!idempotencyKey || !KEY_PATTERN.test(idempotencyKey)) {
      throw new BadRequestException('Send an Idempotency-Key header of 8 to 64 letters, numbers, dashes or underscores');
    }

    const [existing] = await this.db.select().from(payments).where(eq(payments.idempotencyKey, idempotencyKey)).limit(1);
    if (existing) {
      if (existing.orderId !== orderId) throw new ConflictException('That Idempotency-Key was already used for a different order');
      return presentPayment(existing);
    }

    const [buyer] = await this.db.select().from(users).where(eq(users.id, buyerId)).limit(1);
    const phone = phoneInput ? normaliseKenyanPhone(phoneInput) : buyer.phone;
    if (!phone) throw new BadRequestException('Enter a valid Safaricom number, for example 0712 345 678');

    const payment = await this.db.transaction(async (tx) => {
      const order = await this.orders.lock(tx, orderId);
      if (order.buyerId !== buyerId) throw new NotFoundException('Order not found');
      if (order.status !== 'AWAITING_PAYMENT') throw new ConflictException('This order is not waiting for payment');
      const active = await tx
        .select({ id: payments.id })
        .from(payments)
        .where(and(eq(payments.orderId, orderId), inArray(payments.status, ['CREATED', 'PENDING'])))
        .limit(1);
      if (active.length > 0)
        throw new ConflictException('A payment request is already waiting. Check your phone, or try again in a minute');

      const id = randomUUID();
      const [row] = await tx
        .insert(payments)
        .values({
          id,
          orderId,
          idempotencyKey,
          provider: PROVIDER,
          checkoutRequestId: `local:${id}`,
          payerPhone: phone,
          amount: order.total,
          currency: order.currency,
        })
        .returning();
      await this.audit.record(
        { actorId: buyerId, action: 'payment.initiated', entityType: 'payment', entityId: id, metadata: { orderId } },
        tx,
      );
      return { row, orderNumber: order.orderNumber };
    });

    // The call to Safaricom happens outside any database transaction.
    try {
      const sent = await this.mpesa.stkPush({
        amount: dec(payment.row.amount).toFixed(0),
        phone,
        accountReference: payment.orderNumber.replace(/[^A-Z0-9]/gi, '').slice(-12),
        description: 'AgriLink order',
      });
      const [updated] = await this.db
        .update(payments)
        .set({ status: 'PENDING', checkoutRequestId: sent.checkoutRequestId, updatedAt: new Date() })
        .where(eq(payments.id, payment.row.id))
        .returning();
      await this.audit.recordTransition('payment', updated.id, 'CREATED', 'PENDING', buyerId, undefined);
      return presentPayment(updated);
    } catch (err) {
      const unknown = err instanceof MpesaError ? err.outcomeUnknown : true;
      const reason = err instanceof MpesaError ? err.message : 'Unexpected error';
      // When the outcome is unknown the customer may still receive a prompt, so the payment is flagged for a person to check, never silently failed.
      const status = unknown ? 'REQUIRES_REVIEW' : 'FAILED';
      const [updated] = await this.db
        .update(payments)
        .set({ status, failureReason: unknown ? 'We could not confirm the request reached Safaricom' : reason, updatedAt: new Date() })
        .where(eq(payments.id, payment.row.id))
        .returning();
      await this.audit.recordTransition('payment', updated.id, 'CREATED', status, buyerId, reason);
      this.logger.error(`STK push for payment ${updated.id} ended as ${status}: ${reason}`);
      if (unknown)
        throw new ServiceUnavailableException(
          'We could not confirm your payment request. Check your phone and M-Pesa messages before trying again; we are checking on our side',
        );
      throw new BadRequestException(unknown ? 'Payment could not be started' : `Payment could not be started: ${reason}`);
    }
  }

  async getForBuyer(buyerId: string, paymentId: string) {
    const [row] = await this.db
      .select({ payment: payments, buyerId: orders.buyerId })
      .from(payments)
      .innerJoin(orders, eq(orders.id, payments.orderId))
      .where(eq(payments.id, paymentId))
      .limit(1);
    if (!row || row.buyerId !== buyerId) throw new NotFoundException('Payment not found');
    return presentPayment(row.payment);
  }

  /** Records a raw provider callback once. Returns false when it was already seen. */
  async recordEvent(eventId: string, payload: unknown, outcome: string): Promise<boolean> {
    const inserted = await this.db
      .insert(providerEvents)
      .values({ provider: PROVIDER, eventId, payload: payload as object, signatureValid: true, outcome })
      .onConflictDoNothing()
      .returning({ id: providerEvents.id });
    return inserted.length > 0;
  }

  /** Applies a confirmed outcome from a callback or a query to the payment, the order and the ledger, in one transaction. */
  async applyResult(result: CallbackResult, options: { allowReview?: boolean } = {}): Promise<ApplyOutcome> {
    const success = result.resultCode === '0';
    return this.db.transaction(async (tx): Promise<ApplyOutcome> => {
      const [payment] = await tx
        .select()
        .from(payments)
        .where(eq(payments.checkoutRequestId, result.checkoutRequestId))
        .for('update')
        .limit(1);
      if (!payment) return 'unmatched';

      if (!success) {
        if (payment.status !== 'PENDING') return 'ignored';
        await tx
          .update(payments)
          .set({ status: 'FAILED', failureReason: failureText(result.resultCode, result.resultDesc), updatedAt: new Date() })
          .where(eq(payments.id, payment.id));
        await this.audit.recordTransition(
          'payment',
          payment.id,
          payment.status,
          'FAILED',
          null,
          `${result.resultCode} ${result.resultDesc}`,
          tx,
        );
        return 'failed';
      }

      // A late success on an expired payment is still real money, so EXPIRED is accepted here.
      const acceptable =
        payment.status === 'PENDING' ||
        payment.status === 'EXPIRED' ||
        (options.allowReview === true && payment.status === 'REQUIRES_REVIEW');
      if (!acceptable) return 'ignored';

      if (result.amount !== undefined && !dec(result.amount).eq(payment.amount)) {
        await tx
          .update(payments)
          .set({
            status: 'REQUIRES_REVIEW',
            failureReason: `Amount mismatch: expected ${payment.amount}, received ${result.amount}`,
            updatedAt: new Date(),
          })
          .where(eq(payments.id, payment.id));
        await this.audit.record(
          {
            action: 'payment.amount_mismatch',
            entityType: 'payment',
            entityId: payment.id,
            metadata: { expected: payment.amount, received: result.amount },
          },
          tx,
        );
        return 'needs_review';
      }

      const order = await this.orders.lock(tx, payment.orderId);
      const orderStillOpen = order.status === 'AWAITING_PAYMENT';
      await tx
        .update(payments)
        .set({
          status: orderStillOpen ? 'SUCCEEDED' : 'REFUND_PENDING',
          providerReference: result.receipt ?? payment.providerReference,
          failureReason: orderStillOpen ? null : 'Paid after the order was cancelled. A refund is due',
          confirmedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(payments.id, payment.id));

      // The money is in the till either way, so it is recorded either way.
      await this.ledger.post(tx, {
        reference: `payment:${payment.id}:received`,
        type: 'PAYMENT_RECEIVED',
        description: `M-Pesa payment for order ${order.orderNumber}`,
        orderId: order.id,
        paymentId: payment.id,
        lines: [
          { account: ACCOUNTS.MPESA_CLEARING, debit: payment.amount },
          { account: ACCOUNTS.ORDER_FUNDS_HELD, credit: payment.amount },
        ],
      });
      await this.audit.recordTransition(
        'payment',
        payment.id,
        payment.status,
        orderStillOpen ? 'SUCCEEDED' : 'REFUND_PENDING',
        null,
        result.receipt,
        tx,
      );

      if (!orderStillOpen) {
        await this.refunds.queue(tx, {
          orderId: order.id,
          buyerId: order.buyerId,
          paymentId: payment.id,
          amount: payment.amount,
          reason: 'Payment arrived after the order was cancelled',
          reference: `payment:${payment.id}`,
          orderNumber: order.orderNumber,
        });
        return 'refund_pending';
      }
      await this.orders.moveOrder(tx, order, 'CONFIRMED', null, 'payment received');
      return 'confirmed';
    });
  }

  /** Payments waiting on a person: amount mismatches and requests we could not confirm. */
  async listForReview() {
    const rows = await this.db
      .select({ payment: payments, orderNumber: orders.orderNumber, buyerName: users.fullName })
      .from(payments)
      .innerJoin(orders, eq(orders.id, payments.orderId))
      .innerJoin(users, eq(users.id, orders.buyerId))
      .where(eq(payments.status, 'REQUIRES_REVIEW'))
      .orderBy(payments.createdAt)
      .limit(200);
    return rows.map((r) => ({ ...r.payment, orderNumber: r.orderNumber, buyerName: r.buyerName }));
  }

  /** An admin who has checked the M-Pesa statement settles a payment that automation could not. */
  async resolveReview(adminId: string, paymentId: string, action: 'CONFIRM' | 'REJECT', receipt: string | undefined, note: string) {
    const [payment] = await this.db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
    if (!payment) throw new NotFoundException('Payment not found');
    if (payment.status !== 'REQUIRES_REVIEW') throw new ConflictException('This payment is not waiting for review');
    if (action === 'CONFIRM') {
      if (!receipt) throw new BadRequestException('Enter the M-Pesa receipt number from the till statement');
      const outcome = await this.applyResult(
        { checkoutRequestId: payment.checkoutRequestId, resultCode: '0', resultDesc: note, receipt },
        { allowReview: true },
      );
      await this.audit.record({
        actorId: adminId,
        action: 'payment.review_confirmed',
        entityType: 'payment',
        entityId: paymentId,
        metadata: { receipt, note, outcome },
      });
      return { outcome };
    }
    await this.db
      .update(payments)
      .set({ status: 'FAILED', failureReason: `Rejected after review: ${note}`, updatedAt: new Date() })
      .where(eq(payments.id, paymentId));
    await this.audit.recordTransition('payment', paymentId, 'REQUIRES_REVIEW', 'FAILED', adminId, note);
    return { outcome: 'failed' as const };
  }

  /** Marks payments the provider never confirmed. Called by the re-check job. */
  async expirePending(olderThan: Date): Promise<number> {
    const rows = await this.db
      .update(payments)
      .set({ status: 'EXPIRED', failureReason: 'No response from the customer', updatedAt: new Date() })
      .where(and(eq(payments.status, 'PENDING'), lt(payments.createdAt, olderThan)))
      .returning({ id: payments.id });
    for (const r of rows) await this.audit.recordTransition('payment', r.id, 'PENDING', 'EXPIRED', null, 'timed out');
    return rows.length;
  }
}
