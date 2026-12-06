/** Order lifecycle. Payment and delivery have their own lifecycles; an order only moves when their outcomes say so. */
export type OrderStatus = 'AWAITING_PAYMENT' | 'CONFIRMED' | 'IN_FULFILMENT' | 'FULFILLED' | 'CLOSED' | 'CANCELLED' | 'DISPUTED';
export type DeliveryStatus = 'NOT_SCHEDULED' | 'SCHEDULED' | 'DISPATCHED' | 'DELIVERED' | 'ACCEPTED' | 'PARTIALLY_ACCEPTED' | 'REJECTED';

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  AWAITING_PAYMENT: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['IN_FULFILMENT', 'DISPUTED'],
  IN_FULFILMENT: ['FULFILLED', 'DISPUTED'],
  FULFILLED: ['CLOSED', 'DISPUTED'],
  DISPUTED: ['FULFILLED', 'CLOSED', 'CANCELLED'],
  CLOSED: [],
  CANCELLED: [],
};

export const DELIVERY_TRANSITIONS: Record<DeliveryStatus, DeliveryStatus[]> = {
  NOT_SCHEDULED: ['SCHEDULED', 'DISPATCHED'],
  SCHEDULED: ['DISPATCHED'],
  DISPATCHED: ['DELIVERED'],
  DELIVERED: ['ACCEPTED', 'PARTIALLY_ACCEPTED', 'REJECTED'],
  ACCEPTED: [],
  PARTIALLY_ACCEPTED: [],
  REJECTED: [],
};

export function canMove<S extends string>(table: Record<S, S[]>, from: S, to: S): boolean {
  return table[from].includes(to);
}
