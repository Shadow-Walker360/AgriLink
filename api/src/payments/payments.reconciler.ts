import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { and, eq, lt, notExists, inArray } from 'drizzle-orm';
import { Pool } from 'pg';
import { Env, ENV } from '../config/env';
import { DB, Database, PG_POOL } from '../db/db.module';
import { orders, payments } from '../db/schema';
import { MpesaClient } from '../mpesa/mpesa.client';
import { OffersService } from '../offers/offers.service';
import { OrdersService } from '../orders/orders.service';
import { PaymentsService } from './payments.service';

const LOCK_ID = 7_410_001;
const RECHECK_AFTER_MS = 60_000;
const EXPIRE_AFTER_MS = 10 * 60_000;
const STUCK_CREATED_AFTER_MS = 2 * 60_000;

/**
 * Housekeeping that keeps money and stock honest: resolves payments whose callback never arrived,
 * flags requests we could not confirm, cancels unpaid orders and expires old offers.
 * A database advisory lock makes sure only one instance runs it at a time.
 */
@Injectable()
export class PaymentsReconciler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Reconciler');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(DB) private readonly db: Database,
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly mpesa: MpesaClient,
    private readonly payments: PaymentsService,
    private readonly orders: OrdersService,
    private readonly offers: OffersService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.env.jobsEnabled) return;
    this.timer = setInterval(
      () => void this.runOnce().catch((e) => this.logger.error('Run failed', e instanceof Error ? e.stack : String(e))),
      30_000,
    );
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async runOnce(): Promise<{ resolved: number; expired: number; flagged: number; cancelledOrders: number; offersExpired: number } | null> {
    const client = await this.pool.connect();
    try {
      const { rows } = await client.query('select pg_try_advisory_lock($1) as ok', [LOCK_ID]);
      if (!rows[0].ok) return null;
      try {
        const resolved = await this.resolvePending();
        const expired = await this.payments.expirePending(new Date(Date.now() - EXPIRE_AFTER_MS));
        const flagged = await this.flagStuckCreated();
        const cancelledOrders = await this.cancelUnpaidOrders();
        const offersExpired = await this.offers.expireOverdue();
        return { resolved, expired, flagged, cancelledOrders, offersExpired };
      } finally {
        await client.query('select pg_advisory_unlock($1)', [LOCK_ID]);
      }
    } finally {
      client.release();
    }
  }

  private async resolvePending(): Promise<number> {
    if (!this.mpesa.enabled) return 0;
    const due = await this.db
      .select()
      .from(payments)
      .where(and(eq(payments.status, 'PENDING'), lt(payments.createdAt, new Date(Date.now() - RECHECK_AFTER_MS))))
      .limit(50);
    let resolved = 0;
    for (const p of due) {
      try {
        const q = await this.mpesa.stkQuery(p.checkoutRequestId);
        if (q.status === 'PROCESSING') continue;
        const outcome = await this.payments.applyResult({
          checkoutRequestId: p.checkoutRequestId,
          resultCode: q.resultCode,
          resultDesc: q.resultDesc,
        });
        if (outcome !== 'ignored' && outcome !== 'unmatched') resolved += 1;
      } catch (err) {
        this.logger.warn(`Could not check payment ${p.id}: ${err instanceof Error ? err.message : err}`);
      }
    }
    return resolved;
  }

  private async flagStuckCreated(): Promise<number> {
    const rows = await this.db
      .update(payments)
      .set({
        status: 'REQUIRES_REVIEW',
        failureReason: 'The request never reached Safaricom or its result was lost',
        updatedAt: new Date(),
      })
      .where(and(eq(payments.status, 'CREATED'), lt(payments.createdAt, new Date(Date.now() - STUCK_CREATED_AFTER_MS))))
      .returning({ id: payments.id });
    return rows.length;
  }

  /** Unpaid orders release their stock after the payment window, unless a payment is still in flight. */
  private async cancelUnpaidOrders(): Promise<number> {
    const cutoff = new Date(Date.now() - this.env.orderPaymentWindowMinutes * 60_000);
    const stale = await this.db
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          eq(orders.status, 'AWAITING_PAYMENT'),
          lt(orders.createdAt, cutoff),
          notExists(
            this.db
              .select({ x: payments.id })
              .from(payments)
              .where(and(eq(payments.orderId, orders.id), inArray(payments.status, ['CREATED', 'PENDING', 'REQUIRES_REVIEW']))),
          ),
        ),
      )
      .limit(100);
    let cancelled = 0;
    for (const { id } of stale) {
      await this.db.transaction(async (tx) => {
        const order = await this.orders.lock(tx, id);
        if (order.status !== 'AWAITING_PAYMENT') return;
        await this.orders.cancelAndRelease(tx, order, null, 'payment window passed');
        cancelled += 1;
      });
    }
    return cancelled;
  }
}
