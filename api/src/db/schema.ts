import { sql } from 'drizzle-orm';
import {
  bigserial,
  char,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  boolean,
} from 'drizzle-orm/pg-core';

/* ------------------------------------------------------------------ */
/* Enumerations. Order, payment and delivery are separate lifecycles. */
/* ------------------------------------------------------------------ */

export const userRole = pgEnum('user_role', ['FARMER', 'BUYER', 'ADMIN']);
export const accountStatus = pgEnum('account_status', ['ACTIVE', 'SUSPENDED']);
export const verificationStatus = pgEnum('verification_status', ['UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED']);
export const listingStatus = pgEnum('listing_status', ['DRAFT', 'ACTIVE', 'PAUSED', 'SOLD_OUT', 'EXPIRED', 'WITHDRAWN']);
export const offerStatus = pgEnum('offer_status', ['PENDING', 'ACCEPTED', 'REJECTED', 'COUNTERED', 'WITHDRAWN', 'EXPIRED']);
export const deliveryMode = pgEnum('delivery_mode', ['COLLECT', 'DELIVER']);
export const orderStatus = pgEnum('order_status', [
  'AWAITING_PAYMENT',
  'CONFIRMED',
  'IN_FULFILMENT',
  'FULFILLED',
  'CLOSED',
  'CANCELLED',
  'DISPUTED',
]);
export const paymentStatus = pgEnum('payment_status', [
  'CREATED',
  'PENDING',
  'SUCCEEDED',
  'FAILED',
  'EXPIRED',
  'REQUIRES_REVIEW',
  'REFUND_PENDING',
  'REFUNDED',
]);
export const deliveryStatus = pgEnum('delivery_status', [
  'NOT_SCHEDULED',
  'SCHEDULED',
  'DISPATCHED',
  'DELIVERED',
  'ACCEPTED',
  'PARTIALLY_ACCEPTED',
  'REJECTED',
]);
export const disputeStatus = pgEnum('dispute_status', ['OPEN', 'RESOLVED']);
export const settlementStatus = pgEnum('settlement_status', ['PENDING_APPROVAL', 'COMPLETED']);
export const refundStatus = pgEnum('refund_status', ['PENDING', 'COMPLETED']);
export const accountType = pgEnum('ledger_account_type', ['ASSET', 'LIABILITY', 'REVENUE', 'EXPENSE']);

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();
const money = (name: string) => numeric(name, { precision: 19, scale: 4 });
const quantity = (name: string) => numeric(name, { precision: 14, scale: 3 });

/* ------------------------------------------------------------------ */
/* Identity                                                            */
/* ------------------------------------------------------------------ */

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email'),
    phone: text('phone').notNull(),
    passwordHash: text('password_hash'),
    fullName: text('full_name').notNull(),
    role: userRole('role').notNull(),
    status: accountStatus('status').notNull().default('ACTIVE'),
    verification: verificationStatus('verification').notNull().default('UNVERIFIED'),
    county: text('county'),
    subCounty: text('sub_county'),
    ussdOnly: boolean('ussd_only').notNull().default(false),
    failedLogins: integer('failed_logins').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('users_phone_key').on(t.phone),
    uniqueIndex('users_email_key').on(sql`lower(${t.email})`),
    check('users_phone_e164', sql`${t.phone} ~ '^\\+[1-9][0-9]{7,14}$'`),
    check('users_has_credential', sql`${t.passwordHash} IS NOT NULL OR ${t.ussdOnly}`),
  ],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    familyId: uuid('family_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('refresh_tokens_hash_key').on(t.tokenHash), index('refresh_tokens_user_idx').on(t.userId)],
);

/* ------------------------------------------------------------------ */
/* Farms and listings                                                  */
/* ------------------------------------------------------------------ */

export const farms = pgTable(
  'farms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    county: text('county').notNull(),
    subCounty: text('sub_county').notNull(),
    areaAcres: numeric('area_acres', { precision: 10, scale: 2 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('farms_owner_idx').on(t.ownerId), check('farms_area_positive', sql`${t.areaAcres} IS NULL OR ${t.areaAcres} > 0`)],
);

export const listings = pgTable(
  'listings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    farmId: uuid('farm_id').references(() => farms.id, { onDelete: 'set null' }),
    crop: text('crop').notNull(),
    grade: text('grade').notNull(),
    description: text('description'),
    quantityKg: quantity('quantity_kg').notNull(),
    reservedKg: quantity('reserved_kg').notNull().default('0'),
    soldKg: quantity('sold_kg').notNull().default('0'),
    pricePerKg: money('price_per_kg').notNull(),
    currency: char('currency', { length: 3 }).notNull().default('KES'),
    county: text('county').notNull(),
    subCounty: text('sub_county').notNull(),
    harvestDate: date('harvest_date'),
    status: listingStatus('status').notNull().default('DRAFT'),
    version: integer('version').notNull().default(1),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('listings_search_idx').on(t.status, t.crop, t.county),
    index('listings_seller_idx').on(t.sellerId),
    check('listings_quantity_positive', sql`${t.quantityKg} > 0`),
    check('listings_price_positive', sql`${t.pricePerKg} > 0`),
    check('listings_no_oversell', sql`${t.reservedKg} >= 0 AND ${t.soldKg} >= 0 AND ${t.reservedKg} + ${t.soldKg} <= ${t.quantityKg}`),
  ],
);

/* ------------------------------------------------------------------ */
/* Offers: a counteroffer is a new row linked to its parent.           */
/* ------------------------------------------------------------------ */

export const offers = pgTable(
  'offers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'restrict' }),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    parentOfferId: uuid('parent_offer_id'),
    proposedBy: uuid('proposed_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    quantityKg: quantity('quantity_kg').notNull(),
    pricePerKg: money('price_per_kg').notNull(),
    deliveryMode: deliveryMode('delivery_mode').notNull(),
    deliveryLocation: text('delivery_location'),
    note: text('note'),
    status: offerStatus('status').notNull().default('PENDING'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('offers_listing_idx').on(t.listingId, t.status),
    index('offers_buyer_idx').on(t.buyerId),
    index('offers_seller_idx').on(t.sellerId),
    uniqueIndex('offers_one_pending_per_buyer')
      .on(t.listingId, t.buyerId)
      .where(sql`${t.status} = 'PENDING'`),
    check('offers_quantity_positive', sql`${t.quantityKg} > 0`),
    check('offers_price_positive', sql`${t.pricePerKg} > 0`),
    check('offers_parties_differ', sql`${t.buyerId} <> ${t.sellerId}`),
  ],
);

/* ------------------------------------------------------------------ */
/* Orders, deliveries, payments                                        */
/* ------------------------------------------------------------------ */

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderNumber: text('order_number').notNull(),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'restrict' }),
    offerId: uuid('offer_id').references(() => offers.id, { onDelete: 'restrict' }),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    quantityKg: quantity('quantity_kg').notNull(),
    pricePerKg: money('price_per_kg').notNull(),
    subtotal: money('subtotal').notNull(),
    platformFee: money('platform_fee').notNull(),
    total: money('total').notNull(),
    currency: char('currency', { length: 3 }).notNull().default('KES'),
    deliveryMode: deliveryMode('delivery_mode').notNull(),
    deliveryLocation: text('delivery_location'),
    cropSnapshot: text('crop_snapshot').notNull(),
    gradeSnapshot: text('grade_snapshot').notNull(),
    countySnapshot: text('county_snapshot').notNull(),
    status: orderStatus('status').notNull().default('AWAITING_PAYMENT'),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('orders_number_key').on(t.orderNumber),
    uniqueIndex('orders_offer_key').on(t.offerId),
    index('orders_buyer_idx').on(t.buyerId),
    index('orders_seller_idx').on(t.sellerId),
    index('orders_status_idx').on(t.status),
    check('orders_parties_differ', sql`${t.buyerId} <> ${t.sellerId}`),
    check(
      'orders_amounts_valid',
      sql`${t.quantityKg} > 0 AND ${t.subtotal} > 0 AND ${t.platformFee} >= 0 AND ${t.total} = ${t.subtotal} + ${t.platformFee}`,
    ),
  ],
);

export const deliveries = pgTable(
  'deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    status: deliveryStatus('status').notNull().default('NOT_SCHEDULED'),
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }),
    dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    deliveredKg: quantity('delivered_kg'),
    acceptedKg: quantity('accepted_kg'),
    notes: text('notes'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('deliveries_order_key').on(t.orderId)],
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    idempotencyKey: text('idempotency_key').notNull(),
    provider: text('provider').notNull(),
    checkoutRequestId: text('checkout_request_id').notNull(),
    providerReference: text('provider_reference'),
    payerPhone: text('payer_phone').notNull(),
    amount: money('amount').notNull(),
    currency: char('currency', { length: 3 }).notNull().default('KES'),
    status: paymentStatus('status').notNull().default('CREATED'),
    failureReason: text('failure_reason'),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('payments_idempotency_key').on(t.idempotencyKey),
    uniqueIndex('payments_checkout_key').on(t.checkoutRequestId),
    uniqueIndex('payments_provider_ref_key').on(t.provider, t.providerReference),
    index('payments_order_idx').on(t.orderId),
    check('payments_amount_positive', sql`${t.amount} > 0`),
  ],
);

export const providerEvents = pgTable(
  'provider_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    provider: text('provider').notNull(),
    eventId: text('event_id').notNull(),
    payload: jsonb('payload').notNull(),
    signatureValid: boolean('signature_valid').notNull(),
    outcome: text('outcome').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('provider_events_key').on(t.provider, t.eventId)],
);

/* ------------------------------------------------------------------ */
/* Ledger. Posted rows are immutable; corrections are reversals.       */
/* ------------------------------------------------------------------ */

export const ledgerAccounts = pgTable(
  'ledger_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    type: accountType('type').notNull(),
    ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('ledger_accounts_code_key').on(t.code)],
);

export const settlements = pgTable(
  'settlements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    grossAmount: money('gross_amount').notNull(),
    feeAmount: money('fee_amount').notNull(),
    netAmount: money('net_amount').notNull(),
    status: settlementStatus('status').notNull().default('PENDING_APPROVAL'),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'restrict' }),
    payoutReference: text('payout_reference'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('settlements_order_key').on(t.orderId),
    check(
      'settlements_amounts_valid',
      sql`${t.grossAmount} >= 0 AND ${t.feeAmount} >= 0 AND ${t.netAmount} = ${t.grossAmount} - ${t.feeAmount}`,
    ),
  ],
);

export const refunds = pgTable(
  'refunds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'restrict' }),
    amount: money('amount').notNull(),
    reason: text('reason').notNull(),
    status: refundStatus('status').notNull().default('PENDING'),
    payoutReference: text('payout_reference'),
    completedBy: uuid('completed_by').references(() => users.id, { onDelete: 'restrict' }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('refunds_status_idx').on(t.status),
    index('refunds_order_idx').on(t.orderId),
    check('refunds_amount_positive', sql`${t.amount} > 0`),
  ],
);

export const journalEntries = pgTable(
  'journal_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reference: text('reference').notNull(),
    type: text('type').notNull(),
    description: text('description').notNull(),
    currency: char('currency', { length: 3 }).notNull().default('KES'),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'restrict' }),
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'restrict' }),
    settlementId: uuid('settlement_id').references(() => settlements.id, { onDelete: 'restrict' }),
    reversesEntryId: uuid('reverses_entry_id'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('journal_entries_reference_key').on(t.reference),
    uniqueIndex('journal_entries_reverses_key').on(t.reversesEntryId),
    index('journal_entries_order_idx').on(t.orderId),
  ],
);

export const journalLines = pgTable(
  'journal_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entryId: uuid('entry_id')
      .notNull()
      .references(() => journalEntries.id, { onDelete: 'restrict' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => ledgerAccounts.id, { onDelete: 'restrict' }),
    debit: money('debit').notNull().default('0'),
    credit: money('credit').notNull().default('0'),
  },
  (t) => [
    index('journal_lines_entry_idx').on(t.entryId),
    index('journal_lines_account_idx').on(t.accountId),
    check('journal_lines_one_sided', sql`${t.debit} >= 0 AND ${t.credit} >= 0 AND (${t.debit} > 0) <> (${t.credit} > 0)`),
  ],
);

/* ------------------------------------------------------------------ */
/* Disputes, history, audit                                            */
/* ------------------------------------------------------------------ */

export const disputes = pgTable(
  'disputes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    raisedBy: uuid('raised_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    reason: text('reason').notNull(),
    status: disputeStatus('status').notNull().default('OPEN'),
    resolution: text('resolution'),
    refundBuyer: boolean('refund_buyer'),
    resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'restrict' }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('disputes_order_idx').on(t.orderId),
    uniqueIndex('disputes_one_open_per_order')
      .on(t.orderId)
      .where(sql`${t.status} = 'OPEN'`),
  ],
);

export const statusHistory = pgTable(
  'status_history',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    fromState: text('from_state'),
    toState: text('to_state').notNull(),
    actorId: uuid('actor_id'),
    reason: text('reason'),
    createdAt: createdAt(),
  },
  (t) => [index('status_history_entity_idx').on(t.entityType, t.entityId)],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    actorId: uuid('actor_id'),
    action: text('action').notNull(),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    metadata: jsonb('metadata'),
    ip: text('ip'),
    createdAt: createdAt(),
  },
  (t) => [index('audit_log_entity_idx').on(t.entityType, t.entityId), index('audit_log_actor_idx').on(t.actorId)],
);
