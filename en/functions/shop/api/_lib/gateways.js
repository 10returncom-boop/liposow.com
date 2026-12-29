// Multi-cash flow registry (architecture layer of items 32 to 37, 41, and 43)
// Principle: The gateway and sub-payment are recorded in two layers;
//Each cash flow is switched independently and test/live independently, without affecting each other;
// Domestic/cross-border use tags. Only look at tags for regional judgment. There is no need to change the judgment logic for new cash flow.
//
// Note: This document only provides "options and switches". The actual implementation of each cash flow merchant's API is in their respective
// _lib/<gateway>.js; Unactivated cash flow will not appear on the checkout page, nor will it be accepted by checkout.

import { getSetting } from './guard.js';

/** Sub-payment method (second level): The expiration time is used to calculate the ATM/supermarket payment period */
export const PAY_TYPES = {
  credit: { label: 'Credit Card', expireHours: 0, feeRate: 0.0275 },
  atm: { label: 'ATM transfer', expireHours: 72, feeRate: 0.0100 },
  cvs: { label: 'Super Business Code', expireHours: 72, feeRate: 0.0130 },
  barcode: { label: 'supermarket barcode', expireHours: 72, feeRate: 0.0130 },
  linepay:  { label: 'LINE Pay',   expireHours: 0,   feeRate: 0.0230 },
  twpay: { label: 'Taiwan Pay', expireHours: 0, feeRate: 0.0150 },
  paypal:   { label: 'PayPal',     expireHours: 0,   feeRate: 0.0499 },
  stripe: { label: 'Credit Card (Stripe)', expireHours: 0, feeRate: 0.0340 },
};

/**
 * Cash flow registration form. kind: domestic (domestic)/cross (cross-border).
 * defaultOpen: By default, only the green boundary of the new site is open, and the rest are closed (item 35).
 * implemented: Whether this project has actual API implementation (false means there is only routing and switch skeleton).
 */
export const GATEWAYS = {
  ecpay: { id: 'ecpay', name: 'Green World ECPay', kind: 'domestic', priority: 1, defaultOpen: true, implemented: true,
              subs: ['credit', 'atm', 'cvs', 'barcode'], notifyPath: '/shop/api/ecpay/notify' },
  newebpay: { id: 'newebpay', name: '蓝新NewebPay', kind: 'domestic', priority: 2, defaultOpen: false, implemented: false,
              subs: ['credit', 'atm', 'cvs'], notifyPath: '/shop/api/newebpay/notify' },
  linepay:  { id: 'linepay',  name: 'LINE Pay',        kind: 'domestic', priority: 3, defaultOpen: false, implemented: false,
              subs: ['linepay'], notifyPath: '/shop/api/linepay/confirm' },
  twpay: { id: 'twpay', name: 'Taiwan Pay', kind: 'domestic', priority: 4, defaultOpen: false, implemented: false,
              subs: ['twpay'], notifyPath: '/shop/api/twpay/notify' },
  paypal:   { id: 'paypal',   name: 'PayPal',          kind: 'cross',    priority: 5, defaultOpen: false, implemented: false,
              subs: ['paypal'], notifyPath: '/shop/api/paypal/webhook' },
  stripe:   { id: 'stripe',   name: 'Stripe',          kind: 'cross',    priority: 6, defaultOpen: false, implemented: false,
              subs: ['stripe'], notifyPath: '/shop/api/stripe/webhook' },
};

export const GATEWAY_IDS = Object.keys(GATEWAYS);

export function isCross(gatewayId) {
  const g = GATEWAYS[gatewayId];
  return !!g && g.kind === 'cross';
}

/** Is the sub-payment method legal (to prevent random sending by the front end) */
export function isSubAllowed(gatewayId, sub) {
  const g = GATEWAYS[gatewayId];
  return !!g && g.subs.indexOf(sub) >= 0;
}

/** The switch and mode of each gold flow (D1 settings: gw_open_<id>, gw_mode_<id>) */
export async function gatewayStates(env) {
  const out = {};
  for (const id of GATEWAY_IDS) {
    const g = GATEWAYS[id];
    const openRaw = await getSetting(env, 'gw_open_' + id, g.defaultOpen ? '1' : '0');
    const modeRaw = await getSetting(env, 'gw_mode_' + id, id === 'ecpay' ? String(env.ECPAY_ENV || 'test') : 'test');
    out[id] = { ...g, open: String(openRaw) === '1', mode: String(modeRaw) === 'test' ? 'test' : 'live' };
  }
  return out;
}

/**
 * Export available payment methods by region (item 34)
 *country provided by Cloudflare's CF-IPCountry; Taiwan (TW) does not show cross-border flows.
 * The responses are sorted by priority. The first one is the default payment option (Green Sector Priority).
 */
export async function listPaymentOptions(env, country) {
  const states = await gatewayStates(env);
  const c = String(country || '').toUpperCase();
  const isTW = !c || c === 'TW';
  const list = [];
  for (const id of GATEWAY_IDS) {
    const g = states[id];
    if (!g.open) continue;
    if (g.kind === 'cross' && isTW) continue; // Cross-border cash flow is only for overseas
    if (g.kind === 'domestic' && !isTW) continue; // Domestic cash flow is only given to Taiwan (to avoid failing overseas transactions)
    if (!g.implemented) continue; // Only skeleton and no implementation will not be displayed first
    list.push({
      gateway: g.id,
      name: g.name,
      kind: g.kind,
      mode: g.mode,
      priority: g.priority,
      methods: g.subs.map((s) => ({ id: s, label: (PAY_TYPES[s] || {}).label || s })),
    });
  }
  list.sort((a, b) => a.priority - b.priority);
  return {
    country: c || 'TW',
    region: isTW ? 'domestic' : 'overseas',
    defaultGateway: list.length ? list[0].gateway : '',
    options: list,
  };
}

/** Handling fee estimate (items 33 and 42): Deposit order, you can view it directly during reconciliation */
export function estimateFee(gatewayId, sub, amount) {
  const t = PAY_TYPES[sub] || {};
  const rate = Number(t.feeRate) || 0;
  return { rate, amount: Math.round(Number(amount || 0) * rate) };
}

/** Payment deadline (item 38): N hours after picking up the number at the ATM/supermarket */
export function expireAtFor(sub, fromDate) {
  const hours = (PAY_TYPES[sub] || {}).expireHours || 0;
  if (!hours) return '';
  const d = fromDate ? new Date(fromDate) : new Date();
  d.setHours(d.getHours() + hours);
  return d.toISOString();
}

/** Does this sub-payment method require a payment deadline */
export function needsExpiry(sub) {
  return ((PAY_TYPES[sub] || {}).expireHours || 0) > 0;
}
