# How the money moves

AgriLink keeps a double-entry ledger. Every movement is a journal entry whose debits equal its credits, and the database refuses any entry that does not balance, and refuses any edit or deletion of a posted entry. A mistake is corrected with a new entry, never by changing an old one.

## Accounts

| Account | Meaning |
|---|---|
| MPESA_CLEARING (asset) | Money in the Buy Goods till that has not been paid out yet |
| ORDER_FUNDS_HELD (liability) | Buyers' money held against orders that are not settled |
| SELLER_PAYABLE per farmer (liability) | What AgriLink owes that farmer |
| BUYER_REFUNDS_PAYABLE (liability) | Refunds owed to buyers |
| COMMISSION_REVENUE (revenue) | The platform fee AgriLink has earned |

## Worked example

A buyer orders 400 kg at KES 50 a kg. The goods are worth KES 20,000. The buyer pays a 2% fee of KES 400, so the order is KES 20,400. The farmer receives the full KES 20,000.

1. **Buyer pays 20,400 by STK Push.**
   Debit MPESA_CLEARING 20,400. Credit ORDER_FUNDS_HELD 20,400.
2. **Buyer confirms all 400 kg. The order is settled.**
   Debit ORDER_FUNDS_HELD 20,400. Credit SELLER_PAYABLE 20,000. Credit COMMISSION_REVENUE 400.
3. **Admin pays the farmer by M-Pesa and records the receipt.**
   Debit SELLER_PAYABLE 20,000. Credit MPESA_CLEARING 20,000.

What remains: MPESA_CLEARING holds KES 400, the fee, and every other account for this order is zero.

### If the buyer accepts only 350 kg

The goods accepted are worth 17,500 and the fee on them is 350. Step 2 becomes: debit ORDER_FUNDS_HELD 20,400, credit SELLER_PAYABLE 17,500, credit COMMISSION_REVENUE 350, credit BUYER_REFUNDS_PAYABLE 2,550. A refund of 2,550 is queued. When the admin pays it: debit BUYER_REFUNDS_PAYABLE 2,550, credit MPESA_CLEARING 2,550.

### If a dispute is ruled for the buyer

ORDER_FUNDS_HELD is moved in full to BUYER_REFUNDS_PAYABLE, the stock is released, and a full refund is queued.

## Checking the books

Admin, then Books, shows every account and a test that total debits equal total credits. Each day, compare MPESA_CLEARING with what the Safaricom till statement shows after your payouts. They should agree. If they ever do not, stop paying out and investigate.

## Amounts

Amounts are whole shillings because M-Pesa charges whole shillings. They are rounded once, when the order is created, and never again. Money is stored with 4 decimal places in the database and handled as exact decimals in code, never as floating-point numbers.
