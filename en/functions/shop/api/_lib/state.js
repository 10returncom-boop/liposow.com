// Order state machine: The status can only be changed through legal processes to avoid arbitrary writing causing accounting confusion.

export const ORDER_STATUSES = {
  pending: 'pending payment',
  await_atm: 'The number has been taken, waiting for ATM transfer',
  await_cvs: 'The number has been taken, waiting for payment at the supermarket',
  paid: 'paid',
  shipped: 'has been shipped',
  delivered: 'delivered',
  canceled: 'cancelled',
  refunded: 'Refunded',
  failed: 'Payment failed',
  inquiry: 'To be quoted',
};

// from → the state where you are allowed to go
const TRANSITIONS = {
  pending: ['await_atm', 'await_cvs', 'paid', 'failed', 'cancelled'],
  await_atm: ['paid', 'failed', 'cancelled'],
  await_cvs: ['paid', 'failed', 'cancelled'],
  paid: ['shipped', 'delivered', 'refunded', 'cancelled'],
  shipped: ['delivered', 'refunded', 'cancelled'],
  delivered: ['refunded'],
  failed: ['pending', 'cancelled', 'paid'],
  inquiry: ['pending', 'cancelled'],
  cancelled: [],
  refunded: [],
};

export function canTransition(from, to) {
  if (from === to) return true;
  const allowed = TRANSITIONS[from];
  if (!allowed) return false;
  return allowed.includes(to);
}

export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw new Error(`Order status cannot be changed from ${from} to ${to}`);
  }
  return true;
}

/* -------- Logistics state machine (recorded separately from order status) -------- */

export const SHIP_STATUSES = {
  none: 'Not scheduled',
  pending_pickup: 'To be shipped',
  label_created: 'Logistics order has been created',
  in_transit: 'Logistics in transit',
  delivered: 'delivered',
  returned: 'return',
  exception: 'Exception',
};

const SHIP_TRANSITIONS = {
  none: ['pending_pickup', 'label_created'],
  pending_pickup: ['label_created', 'exception', 'returned'],
  label_created: ['in_transit', 'exception', 'returned'],
  in_transit: ['delivered', 'exception', 'returned'],
  delivered: ['returned'],
  returned: [],
  exception: ['label_created', 'in_transit', 'returned', 'pending_pickup'],
};

export function canShipTransition(from, to) {
  if (from === to) return true;
  const allowed = SHIP_TRANSITIONS[from || 'none'];
  if (!allowed) return false;
  return allowed.includes(to);
}

export function assertShipTransition(from, to) {
  if (!canShipTransition(from, to)) {
    throw new Error(`Logistics status cannot be changed from ${from || 'none'} to ${to}`);
  }
  return true;
}
