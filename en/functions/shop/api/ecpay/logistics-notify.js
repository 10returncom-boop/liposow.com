// POST /shop/api/ecpay/logistics-notify
// Green World Logistics’ server-side callback (ServerReplyURL)
// - Verify logistics signature (MD5) → Update shipments / orders.ship_status according to LogisticsStatus
// - Always return 1|OK to avoid green boundary re-sending; if verification fails, return 0|Error
//
//Status comparison (Green World Logistics LogisticsStatus):
// 300 Order received / 310 Shipped to store / 2007 Delivery / 3024 Delivered / 4019 Returned / Others → exception

import { makeLogisticsCheckMac } from '../_lib/logistics.js';
import { json, getOrder, db, nowIso, logEvent } from '../_lib/store.js';
import { siteId } from '../_lib/site.js';

function text(body, status = 200) {
  return new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}

export async function onRequestPost({ request, env }) {
  let params;
  try {
    const form = await request.formData();
    params = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  } catch (e) {
    return text('0|Bad Request', 400);
  }

  const key = env.ECPAY_LOGISTICS_HASH_KEY || env.ECPAY_HASH_KEY;
  const iv = env.ECPAY_LOGISTICS_HASH_IV || env.ECPAY_HASH_IV;
  const got = String(params.CheckMacValue || '').toUpperCase();
  const expect = makeLogisticsCheckMac(params, key, iv);
  if (!got || got !== expect) {
    await logEvent(env, { source: 'logistics-notify', rtnMsg: 'CMV verification failed', raw: params });
    return text('0|CheckMacValue Error', 400);
  }

  const orderNo = String(params.MerchantTradeNo || '').slice(0, 12).toUpperCase();
  const status = String(params.LogisticsStatus || '');
  const trackingNo = String(params.BookingNote || params.AllPayLogisticsID || '');

  const map = {
    300: 'label_created', 310: 'label_created', 3018: 'in_transit', 2007: 'in_transit',
    3024: 'delivered', 4019: 'returned', 4013: 'exception',
  };
  const shipStatus = map[status] || 'exception';

  try {
    const d = db(env);
    if (d && orderNo) {
      await d.prepare(
        `UPDATE shipments SET status = ?, tracking_no = COALESCE(NULLIF(?,''), tracking_no), updated_at = ?
         WHERE order_no = ? AND site_id = ?`
      ).bind(shipStatus, trackingNo, nowIso(), siteId(env), orderNo).run();
      await d.prepare('UPDATE orders SET ship_status = ?, logistics_no = COALESCE(NULLIF(?,\'\'), logistics_no), updated_at = ? WHERE order_no = ? AND site_id = ?')
        .bind(shipStatus, trackingNo, nowIso(), orderNo, siteId(env)).run();
    }
    await logEvent(env, { orderNo, source: 'logistics-notify', rtnMsg: status + ' → ' + shipStatus, raw: params });
  } catch (e) {
    return text('0|DB Error', 500);
  }
  return text('1|OK');
}

export async function onRequestGet() {
  return text('ECPay logistics notify (POST only)', 405);
}
