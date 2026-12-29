// GET /shop/api/payment-options
// Output from the backend "What payment methods can be used in this region" (Item 34)
// Payment options are not allowed to be hard-written on the front end, and this one will always be called; Taiwan defaults to green boundary, and PayPal/Stripe cannot be seen.

import { json } from './_lib/store.js';
import { listPaymentOptions } from './_lib/gateways.js';
import { rateLimit, clientIp } from './_lib/guard.js';

export async function onRequestGet({ request, env }) {
  const rl = await rateLimit(env, 'payopt', clientIp(request), 240, 3600);
  if (!rl.ok) return json({ ok: false, error: 'too many requests' }, 429);

  const country = String(request.headers.get('cf-ipcountry') || 'TW').toUpperCase();
  const data = await listPaymentOptions(env, country);
  return json({ ok: true, ...data });
}

export async function onRequest() {
  return json({ ok: false, error: 'method not allowed' }, 405);
}
