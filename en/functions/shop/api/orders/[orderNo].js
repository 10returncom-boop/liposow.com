// GET /shop/api/orders/:orderNo?email=xxx
// Retrieve the order from D1 (requires email comparison to avoid seeing other people’s receipt information by knowing the number)
// The payment status is based on this; the front-end local record is only cached.

import { json, getOrder, publicOrder } from '../_lib/store.js';

export async function onRequestGet({ request, env, params }) {
  const orderNo = String((params && params.orderNo) || '').toUpperCase();
  if (!/^SK\d{6}[A-Z0-9]{4}$/.test(orderNo)) return json({ ok: false, error: 'bad orderNo' }, 400);

  const email = (new URL(request.url).searchParams.get('email') || '').trim().toLowerCase();
  if (!email) return json({ ok: false, error: 'need email' }, 400);

  let row;
  try {
    row = await getOrder(env, orderNo);
  } catch (e) {
    return json({ ok: false, error: 'D1 is not bound or query failed: ' + e.message }, 501);
  }
  if (!row) return json({ ok: false, error: 'not found' }, 404);

  let owner = '';
  try {
    owner = String((JSON.parse(row.receiver_json || '{}') || {}).email || '').toLowerCase();
  } catch (e) {
    owner = '';
  }
  if (owner !== email) return json({ ok: false, error: 'not found' }, 404);

  return json({ ok: true, order: publicOrder(row) });
}

export async function onRequestPost() {
  return json({ ok: false, error: 'method not allowed' }, 405);
}
