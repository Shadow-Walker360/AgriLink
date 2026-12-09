import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { dec } from '../common/money';
import { Executor } from '../db/db.module';
import { journalEntries, journalLines, ledgerAccounts } from '../db/schema';

type AccountType = 'ASSET' | 'LIABILITY' | 'REVENUE' | 'EXPENSE';

export const ACCOUNTS = {
  /** Money received into the till, not yet paid out. */
  MPESA_CLEARING: { code: 'MPESA_CLEARING', name: 'M-Pesa till clearing', type: 'ASSET' as AccountType },
  /** Buyer money held against orders that are not yet settled. */
  ORDER_FUNDS_HELD: { code: 'ORDER_FUNDS_HELD', name: 'Buyer funds held for orders', type: 'LIABILITY' as AccountType },
  COMMISSION_REVENUE: { code: 'COMMISSION_REVENUE', name: 'Platform service fees', type: 'REVENUE' as AccountType },
  BUYER_REFUNDS_PAYABLE: { code: 'BUYER_REFUNDS_PAYABLE', name: 'Refunds owed to buyers', type: 'LIABILITY' as AccountType },
};
export const sellerPayable = (sellerId: string) => ({
  code: `SELLER_PAYABLE:${sellerId}`,
  name: 'Owed to farmer',
  type: 'LIABILITY' as AccountType,
  ownerId: sellerId,
});

export interface LedgerLine {
  account: { code: string; name: string; type: AccountType; ownerId?: string };
  debit?: string;
  credit?: string;
}

export interface PostEntry {
  /** Unique per business event. Posting the same reference twice is a no-op, which makes retries safe. */
  reference: string;
  type: string;
  description: string;
  orderId?: string;
  paymentId?: string;
  settlementId?: string;
  reversesEntryId?: string;
  createdBy?: string | null;
  lines: LedgerLine[];
}

@Injectable()
export class LedgerService {
  /** Posts a balanced entry inside the caller's transaction. Returns false when this reference was already posted. */
  async post(tx: Executor, entry: PostEntry): Promise<boolean> {
    const debits = entry.lines.reduce((sum, l) => sum.plus(l.debit ?? 0), dec(0));
    const credits = entry.lines.reduce((sum, l) => sum.plus(l.credit ?? 0), dec(0));
    if (entry.lines.length < 2 || !debits.eq(credits) || debits.lte(0)) {
      throw new Error(`Refusing to post unbalanced ledger entry ${entry.reference}: debits ${debits} credits ${credits}`);
    }

    const [created] = await tx
      .insert(journalEntries)
      .values({
        reference: entry.reference,
        type: entry.type,
        description: entry.description,
        orderId: entry.orderId,
        paymentId: entry.paymentId,
        settlementId: entry.settlementId,
        reversesEntryId: entry.reversesEntryId,
        createdBy: entry.createdBy ?? null,
      })
      .onConflictDoNothing({ target: journalEntries.reference })
      .returning({ id: journalEntries.id });
    if (!created) return false;

    for (const line of entry.lines) {
      const accountId = await this.accountId(tx, line.account);
      await tx.insert(journalLines).values({ entryId: created.id, accountId, debit: line.debit ?? '0', credit: line.credit ?? '0' });
    }
    return true;
  }

  async balance(tx: Executor, code: string): Promise<string> {
    const [row] = await tx
      .select({ net: sql<string>`coalesce(sum(${journalLines.debit}) - sum(${journalLines.credit}), 0)::text` })
      .from(journalLines)
      .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, journalLines.accountId))
      .where(eq(ledgerAccounts.code, code));
    return row.net;
  }

  private async accountId(tx: Executor, account: LedgerLine['account']): Promise<string> {
    const [row] = await tx
      .insert(ledgerAccounts)
      .values({ code: account.code, name: account.name, type: account.type, ownerId: account.ownerId })
      .onConflictDoUpdate({ target: ledgerAccounts.code, set: { name: account.name } })
      .returning({ id: ledgerAccounts.id });
    return row.id;
  }
}
