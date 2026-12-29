// POST /shop/api/admin/maintenance
// Overdue payment cleanup (Item 38): After taking the number at an ATM/supermarket, the payment has not been made beyond expire_at → Automatically cancel and write events.
//
// Why do we need to trigger it manually: Cloudflare Pages Functions does not have cron, so we need to rely on timing.
// ① Another Worker’s scheduled handler (cron trigger)
// ② Or external schedule (GitHub Actions / cron-job.org) to call this API every 15 minutes
// This API requires x-admin-token, returns the number of transactions processed, and can be safely called repeatedly (idempotent).
// Scheme A multi-tenant: only processes orders from this site (SITE_ID).

import { db, json, logEvent } from '../_lib/store.js';
import { requireAdmin, rateLimit, clientIp } from '../_lib/guard.js';
import { siteId } from '../_lib/site.js';

export async function onRequestPost({ request, env }) {
  const auth = requireAdmin(env, request);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const rl = await rateLimit(env, 'admin', clientIp(request), 60, 3600);
  if (!rl.ok) return json({ ok: false, error: 'too many requests' }, 429);

  const d = db(env);
  if (!d) return json({ ok: false, error: 'SHOP_DB is not bound' }, 501);

  const now = new Date().toISOString();
  const sid = siteId(env);
  let expired = [];
  try {
    const r = await d
      .prepare(
        `SELECT order_no, status, gateway, sub_payment, expire_at, amount FROM orders
         WHERE site_id = ? AND status IN ('pending','await_atm','await_cvs')
           AND expire_at <> '' AND expire_at IS NOT NULL AND expire_at < ?
         ORDER BY expire_at ASC LIMIT 200`
      )
      .bind(sid, now)
      .all();
    expired = r.results || r || [];
  } catch (e) {
    return json({ ok: false, error: 'query failed: ' + e.message }, 500);
  }

  const done = [];
  for (const row of expired) {
    try {
      await d
        .prepare("UPDATE orders SET status = 'cancelled', updated_at = ?, admin_note = COALESCE(admin_note,'') || '｜Automatic cancellation of overdue payment' WHERE order_no = ? AND site_id = ?")
        .bind(now, row.order_no, sid)
        .run();
      await logEvent(env, {
        orderNo: row.order_no,
        source: 'expire-cancel',
        rtnMsg: 'expired at ' + (row.expire_at || ''),
        amount: row.amount,
        raw: { gateway: row.gateway, sub: row.sub_payment },
      });
      done.push(row.order_no);
    } catch (e) {
      // Single pen failure does not affect other pens
    }
  }

  return json({ ok: true, siteId: sid, checkedAt: now, expiredCount: done.length, orders: done });
}

export async function onRequestGet({ request, env }) {
  const auth = requireAdmin(env, request);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
  const d = db(env);
  if (!d) return json({ ok: false, error: 'SHOP_DB is not bound' }, 501);
  const now = new Date().toISOString();
  const r = await d
    .prepare(
      `SELECT order_no, status, gateway, sub_payment, expire_at, amount FROM orders
       WHERE site_id = ? AND status IN ('pending','await_atm','await_cvs')
         AND expire_at <> '' AND expire_at IS NOT NULL
       ORDER BY expire_at ASC LIMIT 50`
    )
    .bind(siteId(env))
    .all();
  return json({ ok: true, siteId: siteId(env), now, upcoming: (r.results || r || []) });
}

export async function onRequest() {
  return json({ ok: false, error: 'method not allowed' }, 405);
}
