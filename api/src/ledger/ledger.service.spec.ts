import { journalEntries, journalLines, ledgerAccounts } from '../db/schema';
import { ACCOUNTS, LedgerService, sellerPayable } from './ledger.service';

/** A stand-in for a database transaction that records what would have been inserted. */
function fakeTx(options: { duplicateReference?: boolean } = {}) {
  const inserted: Array<{ table: unknown; values: any }> = [];
  const insert = jest.fn((table: unknown) => {
    let current: any;
    const builder: any = {
      values: (v: unknown) => {
        current = v;
        inserted.push({ table, values: v });
        return builder;
      },
      onConflictDoNothing: () => builder,
      onConflictDoUpdate: () => builder,
      returning: () => {
        if (table === journalEntries) return Promise.resolve(options.duplicateReference ? [] : [{ id: 'entry-1' }]);
        if (table === ledgerAccounts) return Promise.resolve([{ id: `account-${current.code}` }]);
        return Promise.resolve([]);
      },
      then: (resolve: (v: unknown) => void) => resolve(undefined),
    };
    return builder;
  });
  return { tx: { insert } as any, inserted, insert };
}

const entry = (lines: any[]) => ({ reference: 'payment:1:received', type: 'PAYMENT_RECEIVED', description: 'test', lines });

describe('LedgerService.post', () => {
  const ledger = new LedgerService();

  it('refuses an entry whose debits and credits differ, before touching the database', async () => {
    const { tx, insert } = fakeTx();
    await expect(
      ledger.post(
        tx,
        entry([
          { account: ACCOUNTS.MPESA_CLEARING, debit: '1000.0000' },
          { account: ACCOUNTS.ORDER_FUNDS_HELD, credit: '999.9999' },
        ]),
      ),
    ).rejects.toThrow(/unbalanced/);
    expect(insert).not.toHaveBeenCalled();
  });

  it('refuses a single-line entry and an entry of nothing', async () => {
    const { tx, insert } = fakeTx();
    await expect(ledger.post(tx, entry([{ account: ACCOUNTS.MPESA_CLEARING, debit: '5' }]))).rejects.toThrow(/unbalanced/);
    await expect(
      ledger.post(
        tx,
        entry([
          { account: ACCOUNTS.MPESA_CLEARING, debit: '0' },
          { account: ACCOUNTS.ORDER_FUNDS_HELD, credit: '0' },
        ]),
      ),
    ).rejects.toThrow(/unbalanced/);
    expect(insert).not.toHaveBeenCalled();
  });

  it('posts a balanced entry: one entry row and one line per side', async () => {
    const { tx, inserted } = fakeTx();
    const posted = await ledger.post(
      tx,
      entry([
        { account: ACCOUNTS.MPESA_CLEARING, debit: '20400.0000' },
        { account: ACCOUNTS.ORDER_FUNDS_HELD, credit: '20400.0000' },
      ]),
    );
    expect(posted).toBe(true);
    const lines = inserted.filter((i) => i.table === journalLines).map((i) => i.values);
    expect(lines).toEqual([
      { entryId: 'entry-1', accountId: 'account-MPESA_CLEARING', debit: '20400.0000', credit: '0' },
      { entryId: 'entry-1', accountId: 'account-ORDER_FUNDS_HELD', debit: '0', credit: '20400.0000' },
    ]);
  });

  it('is safe to repeat: posting the same reference again does nothing', async () => {
    const { tx, inserted } = fakeTx({ duplicateReference: true });
    const posted = await ledger.post(
      tx,
      entry([
        { account: ACCOUNTS.MPESA_CLEARING, debit: '10' },
        { account: ACCOUNTS.ORDER_FUNDS_HELD, credit: '10' },
      ]),
    );
    expect(posted).toBe(false);
    expect(inserted.filter((i) => i.table === journalLines)).toHaveLength(0);
  });

  it('accepts a split entry with several credits that add up to the debit', async () => {
    const { tx, inserted } = fakeTx();
    const posted = await ledger.post(
      tx,
      entry([
        { account: ACCOUNTS.ORDER_FUNDS_HELD, debit: '20400.0000' },
        { account: sellerPayable('farmer-1'), credit: '17500.0000' },
        { account: ACCOUNTS.COMMISSION_REVENUE, credit: '350.0000' },
        { account: ACCOUNTS.BUYER_REFUNDS_PAYABLE, credit: '2550.0000' },
      ]),
    );
    expect(posted).toBe(true);
    expect(inserted.filter((i) => i.table === journalLines)).toHaveLength(4);
  });

  it('keeps one ledger account per farmer, named by the farmer', () => {
    expect(sellerPayable('abc').code).toBe('SELLER_PAYABLE:abc');
    expect(sellerPayable('abc').type).toBe('LIABILITY');
  });
});
