// GET /shop/api/admin/orders
//Backend order list and CSV export (requires x-admin-token, and ADMIN_TOKEN must exist)
//   ?limit=100&status=paid&since=2026-11-01&format=csv
// CSV contains logistics information: receiving information, logistics method, freight, logistics order number, logistics status (for logistics providers to check)

import { db, json, text, publicOrder } from '../_lib/store.js';
import { requireAdmin, rateLimit, clientIp } from '../_lib/guard.js';
import { shipStatusLabel, statusLabel } from '../_lib/store.js';
import { siteId } from '../_lib/site.js';

const CSV_FIELDS = [
  ['order_no', 'Order number'], ['created_at', 'Creation time'], ['status_label', 'Order status'],
  ['gateway', 'Finance provider'], ['gateway_name', 'Finance provider name'], ['sub_payment', 'Sub payment method'],
  ['provider_trade_no', 'cash flow order number'], ['fee_rate', 'handling rate'], ['fee_amount', 'handling fee'],
  ['settle_date', 'Appropriation date'], ['dispute_no', 'Dispute number'], ['expire_at', 'Payment deadline'],
  ['receiver_name', 'recipient'], ['receiver_phone', 'mobile phone'], ['receiver_email', 'Email'],
  ['address_text', 'Address/store'], ['store_id', 'Store code'],
  ['ship_method_name', 'Logistics method'], ['logistics_type', 'Logistics code'], ['logistics_no', 'Logistics order number'],
  ['ship_status_label', 'Logistics status'], ['shipped_at', 'Shipping time'],
  ['return_status', 'Return status'], ['return_no', 'Return order number'], ['return_reason', 'Return reason'],
  ['subtotal', 'subtotal'], ['discount', 'discount'], ['shipping', 'shipping'], ['tax', 'tax'], ['amount', 'total'],
  ['coupon', 'coupon'], ['payment_method', 'payment method'], ['ecpay_trade_no', 'Green World Trading Number'],
  ['paid_at', 'Payment time'], ['note', 'Customer notes'], ['admin_note', 'Internal notes'],
  ['items', 'item details'],
];

function csvCell(v) {
  const s = String(v == null ? '' : v).replace(/\r?\n/g, ' ');
  return /[",]/.test(s) ? '"' + s.replace(/\"/g, '""') + '"' : s;
}

export async function onRequestGet({ request, env }) {
  const auth = requireAdmin(env, request);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const rl = await rateLimit(env, 'admin', clientIp(request), 120, 3600);
  if (!rl.ok) return json({ ok: false, error: 'too many requests' }, 429);

  const d = db(env);
  if (!d) return json({ ok: false, error: 'SHOP_DB is not bound' }, 501);

  const url = new URL(request.url);
  const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 100));
  const status = (url.searchParams.get('status') || '').trim();
  const since = (url.searchParams.get('since') || '').trim();
  const format = (url.searchParams.get('format') || 'json').toLowerCase();

  let sql = 'SELECT * FROM orders WHERE site_id = ?';
  const binds = [siteId(env)];
  if (status) { sql += ' AND status = ?'; binds.push(status); }
  if (since) { sql += ' AND created_at >= ?'; binds.push(since); }
  sql += ' ORDER BY created_at DESC LIMIT ?';
  binds.push(limit);

  let rows = [];
  try {
    const stmt = d.prepare(sql);
    rows = await stmt.bind(...binds).all();
  } catch (e) {
    return json({ ok: false, error: 'query failed: ' + e.message }, 500);
  }

  const list = (rows.results || rows || []).map((r) => ({
    ...publicOrder(r),
    logistics: {
      type: r.logistics_type || '',
      no: r.logistics_no || '',
      status: r.ship_status || 'none',
      statusLabel: shipStatusLabel(r.ship_status),
      shippedAt: r.shipped_at || '',
    },
    adminNote: r.admin_note || '',
    note: r.note || '',
    statusText: statusLabel(r.status),
  }));

  if (format === 'csv') {
    const head = CSV_FIELDS.map((f) => csvCell(f[1])).join(',');
    const lines = (rows.results || rows || []).map((r) => {
      let items = [];
      try { items = JSON.parse(r.items_json || '[]'); } catch (e) { items = []; }
      const map = {
        order_no: r.order_no, created_at: r.created_at, status_label: statusLabel(r.status),
        gateway: r.gateway || 'ecpay', gateway_name: gatewayName(r.gateway),
        sub_payment: r.sub_payment || r.payment_method, provider_trade_no: r.provider_trade_no || r.ecpay_trade_no,
        fee_rate: r.fee_rate, fee_amount: r.fee_amount, settle_date: r.settle_date,
        dispute_no: r.dispute_no, expire_at: r.expire_at,
        receiver_name: safeReceiver(r).name, receiver_phone: safeReceiver(r).phone,
        receiver_email: safeReceiver(r).email, address_text: r.address_text, store_id: r.store_id,
        ship_method_name: r.ship_method_name, logistics_type: r.logistics_type, logistics_no: r.logistics_no,
        ship_status_label: shipStatusLabel(r.ship_status), shipped_at: r.shipped_at,
        return_status: r.return_status, return_no: r.return_no, return_reason: r.return_reason,
        subtotal: r.subtotal, discount: r.discount, shipping: r.shipping, tax: r.tax, amount: r.amount,
        coupon: r.coupon, payment_method: r.payment_method, ecpay_trade_no: r.ecpay_trade_no,
        paid_at: r.paid_at, note: r.note, admin_note: r.admin_note,
        items: items.map((i) => `${i.name}(${i.optionLabel || ''}) x${i.qty}`).join(' / '),
      };
      return CSV_FIELDS.map((f) => csvCell(map[f[0]])).join(',');
    });
    const csv = '\ufeff' + [head, ...lines].join('\r\n');
    const fname = `orders-${new Date().toISOString().slice(0, 10)}.csv`;
    return new Response(csv, {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="${fname}"`,
        'cache-control': 'no-store',
      },
    });
  }

  return json({ ok: true, count: list.length, orders: list });
}

function safeReceiver(r) {
  try { return JSON.parse(r.receiver_json || '{}'); } catch (e) { return {}; }
}

const GW_NAMES = {
  ecpay: 'Green World ECPay', newebpay: 'Blue New NewebPay', linepay: 'LINE Pay',
  twpay: 'TaiwanPay', paypal: 'PayPal', stripe: 'Stripe',
};
function gatewayName(id) { return GW_NAMES[String(id || 'ecpay')] || String(id || ''); }
