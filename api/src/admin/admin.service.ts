import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import { DB, Database } from '../db/db.module';
import { disputes, ledgerAccounts, journalLines, listings, orders, payments, refunds, settlements, users } from '../db/schema';
import { OrdersService } from '../orders/orders.service';
import { SettlementsService } from '../settlements/settlements.service';

@Injectable()
export class AdminService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly orders: OrdersService,
    private readonly settlements: SettlementsService,
    private readonly audit: AuditService,
  ) {}

  async overview() {
    const count = async (table: any, where?: any) => {
      const [r] = await this.db
        .select({ n: sql<number>`count(*)::int` })
        .from(table)
        .where(where);
      return r.n;
    };
    const byStatus = await this.db
      .select({ status: orders.status, n: sql<number>`count(*)::int` })
      .from(orders)
      .groupBy(orders.status);
    const [volume] = await this.db
      .select({
        gmv: sql<string>`coalesce(sum(${orders.subtotal}), 0)::text`,
        fees: sql<string>`coalesce(sum(${orders.platformFee}), 0)::text`,
      })
      .from(orders)
      .where(or(eq(orders.status, 'FULFILLED'), eq(orders.status, 'CLOSED')));
    return {
      users: await count(users),
      activeListings: await count(listings, eq(listings.status, 'ACTIVE')),
      ordersByStatus: Object.fromEntries(byStatus.map((r) => [r.status, r.n])),
      completedGoodsValue: volume.gmv,
      completedFees: volume.fees,
      needsAttention: {
        paymentsToReview: await count(payments, eq(payments.status, 'REQUIRES_REVIEW')),
        openDisputes: await count(disputes, eq(disputes.status, 'OPEN')),
        settlementsToPay: await count(settlements, eq(settlements.status, 'PENDING_APPROVAL')),
        refundsToPay: await count(refunds, eq(refunds.status, 'PENDING')),
      },
    };
  }

  listUsers(q: { role?: 'FARMER' | 'BUYER' | 'ADMIN'; search?: string }) {
    const conditions = [];
    if (q.role) conditions.push(eq(users.role, q.role));
    if (q.search) conditions.push(or(ilike(users.fullName, `%${q.search}%`), ilike(users.phone, `%${q.search}%`)));
    return this.db
      .select({
        id: users.id,
        fullName: users.fullName,
        phone: users.phone,
        email: users.email,
        role: users.role,
        status: users.status,
        verification: users.verification,
        county: users.county,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(and(...conditions))
      .orderBy(desc(users.createdAt))
      .limit(200);
  }

  async setUserState(adminId: string, userId: string, change: { verification?: 'VERIFIED' | 'REJECTED'; status?: 'ACTIVE' | 'SUSPENDED' }) {
    const [target] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!target) throw new NotFoundException('User not found');
    if (target.role === 'ADMIN' && change.status === 'SUSPENDED') throw new ConflictException('Administrators cannot be suspended here');
    const [updated] = await this.db
      .update(users)
      .set({ ...change, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    await this.audit.record({ actorId: adminId, action: 'user.updated_by_admin', entityType: 'user', entityId: userId, metadata: change });
    return { id: updated.id, status: updated.status, verification: updated.verification };
  }

  /** Records the farmer's payout and closes the order, in one transaction. */
  async approveSettlement(adminId: string, id: string, payoutReference: string) {
    return this.db.transaction(async (tx) => {
      const settlement = await this.settlements.approve(tx, adminId, id, payoutReference);
      const order = await this.orders.lock(tx, settlement.orderId);
      await this.orders.moveOrder(tx, order, 'CLOSED', adminId, 'farmer paid');
      return settlement;
    });
  }

  /** Every account's debits and credits. The two totals must always match; if they ever do not, something is badly wrong. */
  async trialBalance() {
    const rows = await this.db
      .select({
        code: ledgerAccounts.code,
        type: ledgerAccounts.type,
        debit: sql<string>`coalesce(sum(${journalLines.debit}), 0)::text`,
        credit: sql<string>`coalesce(sum(${journalLines.credit}), 0)::text`,
      })
      .from(ledgerAccounts)
      .leftJoin(journalLines, eq(journalLines.accountId, ledgerAccounts.id))
      .groupBy(ledgerAccounts.code, ledgerAccounts.type)
      .orderBy(ledgerAccounts.code);
    const [totals] = await this.db
      .select({
        debit: sql<string>`coalesce(sum(${journalLines.debit}), 0)::text`,
        credit: sql<string>`coalesce(sum(${journalLines.credit}), 0)::text`,
      })
      .from(journalLines);
    return { accounts: rows, totalDebit: totals.debit, totalCredit: totals.credit, balanced: totals.debit === totals.credit };
  }
}
