import { canMove, DELIVERY_TRANSITIONS, DeliveryStatus, ORDER_TRANSITIONS, OrderStatus } from './order-state';

const orderStates = Object.keys(ORDER_TRANSITIONS) as OrderStatus[];
const deliveryStates = Object.keys(DELIVERY_TRANSITIONS) as DeliveryStatus[];

function reachable<S extends string>(table: Record<S, S[]>, from: S): Set<S> {
  const seen = new Set<S>([from]);
  const queue: S[] = [from];
  while (queue.length) for (const next of table[queue.shift() as S]) if (!seen.has(next)) (seen.add(next), queue.push(next));
  return seen;
}

describe('order lifecycle', () => {
  it('starts at AWAITING_PAYMENT and can reach every other state', () => {
    expect([...reachable(ORDER_TRANSITIONS, 'AWAITING_PAYMENT')].sort()).toEqual([...orderStates].sort());
  });

  it('has CLOSED and CANCELLED as final states with no way out', () => {
    expect(ORDER_TRANSITIONS.CLOSED).toEqual([]);
    expect(ORDER_TRANSITIONS.CANCELLED).toEqual([]);
  });

  it('allows the documented forward moves', () => {
    expect(canMove(ORDER_TRANSITIONS, 'AWAITING_PAYMENT', 'CONFIRMED')).toBe(true);
    expect(canMove(ORDER_TRANSITIONS, 'CONFIRMED', 'IN_FULFILMENT')).toBe(true);
    expect(canMove(ORDER_TRANSITIONS, 'IN_FULFILMENT', 'FULFILLED')).toBe(true);
    expect(canMove(ORDER_TRANSITIONS, 'FULFILLED', 'CLOSED')).toBe(true);
  });

  it.each([
    ['AWAITING_PAYMENT', 'FULFILLED'],
    ['AWAITING_PAYMENT', 'IN_FULFILMENT'],
    ['CONFIRMED', 'CLOSED'],
    ['CONFIRMED', 'AWAITING_PAYMENT'],
    ['CLOSED', 'CANCELLED'],
    ['CANCELLED', 'CONFIRMED'],
    ['FULFILLED', 'CANCELLED'],
  ] as Array<[OrderStatus, OrderStatus]>)('refuses %s to %s', (from, to) => {
    expect(canMove(ORDER_TRANSITIONS, from, to)).toBe(false);
  });

  it('never lets an order skip payment: only AWAITING_PAYMENT leads to CONFIRMED', () => {
    const into = orderStates.filter((s) => ORDER_TRANSITIONS[s].includes('CONFIRMED'));
    expect(into).toEqual(['AWAITING_PAYMENT']);
  });

  it('can be disputed only while money is held and the buyer has not accepted', () => {
    const disputable = orderStates.filter((s) => ORDER_TRANSITIONS[s].includes('DISPUTED')).sort();
    expect(disputable).toEqual(['CONFIRMED', 'FULFILLED', 'IN_FULFILMENT']);
  });

  it('never refers to a state that does not exist', () => {
    for (const s of orderStates) for (const n of ORDER_TRANSITIONS[s]) expect(orderStates).toContain(n);
  });
});

describe('delivery lifecycle', () => {
  it('moves forward only: dispatch, deliver, then one of three outcomes', () => {
    expect(canMove(DELIVERY_TRANSITIONS, 'NOT_SCHEDULED', 'DISPATCHED')).toBe(true);
    expect(canMove(DELIVERY_TRANSITIONS, 'DISPATCHED', 'DELIVERED')).toBe(true);
    for (const outcome of ['ACCEPTED', 'PARTIALLY_ACCEPTED', 'REJECTED'] as const)
      expect(canMove(DELIVERY_TRANSITIONS, 'DELIVERED', outcome)).toBe(true);
  });

  it('cannot be accepted before it is delivered, and outcomes are final', () => {
    expect(canMove(DELIVERY_TRANSITIONS, 'DISPATCHED', 'ACCEPTED')).toBe(false);
    expect(canMove(DELIVERY_TRANSITIONS, 'NOT_SCHEDULED', 'DELIVERED')).toBe(false);
    for (const s of ['ACCEPTED', 'PARTIALLY_ACCEPTED', 'REJECTED'] as const) expect(DELIVERY_TRANSITIONS[s]).toEqual([]);
  });

  it('can reach every state from the start', () => {
    expect([...reachable(DELIVERY_TRANSITIONS, 'NOT_SCHEDULED')].sort()).toEqual([...deliveryStates].sort());
  });
});
