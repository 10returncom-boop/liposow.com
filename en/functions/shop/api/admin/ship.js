// POST /shop/api/admin/ship
//Backend logistics operation (requires x-admin-token)
// body: { orderNo, action, ... }
// action = create_label → Create a logistics order (can only be done after payment has been made; when the logistics API is not activated, the manual mode prompt will be returned)
// = set_tracking → Manually backfill the logistics order number { trackingNo, note }
// = mark_shipped → mark shipped and send notification letter { trackingNo }
// = mark_delivered → mark delivered
// = mark_returned → return { reason, returnNo, logisticsCancel }
// = cancel_order → cancel order { reason, logisticsCancel }
// = refund_order → refund { reason, amount }
// = note → write internal notes/logistics notes { adminNote, logisticsNote }

import { json, getOrder, db, nowIso, logEvent } from '../_lib/store.js';
import { requireAdmin, rateLimit, clientIp, str } from '../_lib/guard.js';
import { siteId } from '../_lib/site.js';
import {
  createLabel, setTracking, markShipped, markDelivered, markReturned, cancelOrder, refundOrder,
} from '../_lib/ship.js';

const ACTIONS = ['create_label', 'set_tracking', 'mark_shipped', 'mark_delivered', 'mark_returned', 'cancel_order', 'refund_order', 'note'];

export async function onRequestPost({ request, env }) {
  const auth = requireAdmin(env, request);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const rl = await rateLimit(env, 'admin', clientIp(request), 200, 3600);
  if (!rl.ok) return json({ ok: false, error: 'too many requests' }, 429);

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'invalid json' }, 400); }

  const orderNo = str(body.orderNo, 20).toUpperCase();
  const action = str(body.action, 20);
  if (!orderNo) return json({ ok: false, error: 'Missing orderNo' }, 400);
  if (!ACTIONS.includes(action)) return json({ ok: false, error: 'Unsupported action:' + action }, 400);

  try {
    switch (action) {
      case 'create_label': {
        const r = await createLabel(env, orderNo, { type: str(body.type, 12), storeId: str(body.storeId, 20) });
        return json({
          ok: r.ok,
          mode: r.mode,
          trackingNo: r.trackingNo || '',
          message: r.ok
            ? (r.mode === 'manual' ? 'Recorded, please manually create an order with the logistics provider and fill in the order number' : 'Logistics order has been created')
            : r.error,
        }, r.ok ? 200 : 502);
      }
      case 'set_tracking': {
        const trackingNo = str(body.trackingNo, 40);
        if (!trackingNo) return json({ ok: false, error: 'Missing logistics tracking number' }, 400);
        const r = await setTracking(env, orderNo, trackingNo, str(body.note, 200));
        return json({ ok: r.ok, trackingNo: r.trackingNo });
      }
      case 'mark_shipped': {
        const r = await markShipped(env, orderNo, str(body.trackingNo, 40));
        return json({ ok: true, mail: r.mail });
      }
      case 'mark_delivered': {
        await markDelivered(env, orderNo);
        return json({ ok: true });
      }
      case 'mark_returned': {
        const r = await markReturned(env, orderNo, {
          reason: str(body.reason, 200),
          returnNo: str(body.returnNo, 40),
          logisticsCancel: body.logisticsCancel === true,
        });
        return json({ ok: true, hadLabel: r.hasLabel });
      }
      case 'cancel_order': {
        const r = await cancelOrder(env, orderNo, {
          reason: str(body.reason, 200),
          logisticsCancel: body.logisticsCancel === true,
        });
        return json({ ok: true, hadLabel: r.hasLabel });
      }
      case 'refund_order': {
        await refundOrder(env, orderNo, { reason: str(body.reason, 200), amount: Number(body.amount) || 0 });
        return json({ ok: true });
      }
      case 'note': {
        const d = db(env);
        if (!d) return json({ ok: false, error: 'SHOP_DB is not bound' }, 501);
        await d.prepare('UPDATE orders SET admin_note = ?, logistics_note = COALESCE(NULLIF(?,\'\'), logistics_note), updated_at = ? WHERE order_no = ? AND site_id = ?')
          .bind(str(body.adminNote, 500), str(body.logisticsNote, 500), nowIso(), orderNo, siteId(env)).run();
        return json({ ok: true });
      }
      default:
        return json({ ok: false, error: 'unreachable' }, 500);
    }
  } catch (e) {
    // Always intercept exceptions: do not throw the original error content directly to the browser
    const msg = String((e && e.message) || e);
    try { await logEvent(env, { orderNo, source: 'admin-ship-error', rtnMsg: action + ': ' + msg }); } catch (er) {}
    return json({ ok: false, error: msg.slice(0, 200) }, 400);
  }
}

export async function onRequestGet({ request, env }) {
  const auth = requireAdmin(env, request);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
  const url = new URL(request.url);
  const orderNo = str(url.searchParams.get('orderNo'), 20).toUpperCase();
  if (!orderNo) return json({ ok: false, error: 'need orderNo' }, 400);
  const row = await getOrder(env, orderNo);
  if (!row) return json({ ok: false, error: 'not found' }, 404);
  const d = db(env);
  const ship = await d.prepare('SELECT * FROM shipments WHERE order_no = ? ORDER BY id DESC').bind(orderNo).all();
  return json({ ok: true, order: row, shipments: ship.results || [] });
}
