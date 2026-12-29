// POST /shop/api/checkout
// 331 / ShopKit checkout entrance: Verify data → Recalculate the amount on the server side → Write D1 → Return the Green World AioCheckOut parameter
//
// Protective layer (according to the 15-item cash flow list):
// 1. The global sales switch is_sale_open (D1 settings). When it is closed, no green order can be created for any request.
// 2. Rate limit (12 times per hour per IP, plus 60 seconds to prevent duplication of the same shopping cart)
// 3. Cloudflare Turnstile (enabled only if TURNSTILE_SECRET is set)
// 4. The amount is always recalculated by pricing.js, the front-end is not trusted
// 5. Parameter type/length/format check before entering SQL (all prepared statements)
//
// Inquiry form (unit price of vehicle 0) only creates orders and does not receive cash flow.

import { RULES } from './_lib/pricing.js';
import { priceItems, computeTotals, PriceError } from './_lib/totals.js';
import { json, db, getOrder, insertOrder, setPaymentMethod, logEvent } from './_lib/store.js';
import {
  buildCheckoutParams, buildItemName, ecpayAction, baseUrl, makeCheckMacValue,
} from './_lib/ecpay.js';
import {
  isSaleOpen, rateLimit, pruneRateLimits, verifyTurnstile, cartHash,
  findRecentDuplicate, clientIp, str, getSetting,
} from './_lib/guard.js';
import {
  GATEWAYS, isSubAllowed, gatewayStates, estimateFee, expireAtFor, needsExpiry, isCross
} from './_lib/gateways.js';

const ORDER_NO_RE = /^SK\d{6}[A-Z0-9]{4}$/;
const pickPayment = (id) => RULES.payment.methods.find((m) => m.id === id) || null;

function fail(error, status = 400, extra) {
  return json({ ok: false, error, ...(extra || {}) }, status);
}

function newTradeNo(orderNo) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return (orderNo + 'T' + s).slice(0, 20);
}

export async function onRequestPost({ request, env }) {
  if (!db(env)) {
    return fail('D1 (SHOP_DB) has not been bound and the order cannot be created. Please bind D1 in Pages Project Settings → Bindings.', 501);
  }
  if (!env.ECPAY_MERCHANT_ID || !env.ECPAY_HASH_KEY || !env.ECPAY_HASH_IV) {
    return fail('The green sector key is not set (ECPAY_MERCHANT_ID / ECPAY_HASH_KEY / ECPAY_HASH_IV)', 501);
  }

  //Global sales switch: When turned off, it will be blocked directly and no green orders will be created.
  if (!(await isSaleOpen(env))) {
    try { await logEvent(env, { source: 'checkout-blocked', rtnMsg: 'is_sale_open=0' }); } catch (e) {}
    return fail('Sales are currently suspended, please try again later', 503);
  }

  // Rate limit: block first and then avoid junk orders from being written into D1
  const ip = clientIp(request);
  const rl = await rateLimit(env, 'checkout', ip, 12, 3600);
  if (!rl.ok) {
    return fail('The request is too frequent, please try again later', 429, { retryAfter: Math.ceil(rl.retryAfter) });
  }
  pruneRateLimits(env);

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return fail('invalid json');
  }

  // Turnstile (will only take effect if secret is set)
  const ts = await verifyTurnstile(env, body && body.turnstileToken, ip);
  if (!ts.ok) {
    await logEvent(env, { source: 'turnstile-rejected', rtnMsg: String(ts.reason || ts.codes || '') });
    return fail('Human-machine verification failed, please refresh the page and try again', 403);
  }

  const orderNo = String((body && body.orderNo) || '').toUpperCase();
  if (!ORDER_NO_RE.test(orderNo)) return fail('The order number format is incorrect (should be SK + 6 digit date + 4 digit)');

  const payId = str(body.paymentMethod, 20) || 'credit';
  const pay = pickPayment(payId);
  if (!pay) return fail('Unsupported payment method:' + payId);

  /* ---------- Multiple cash flow: cash flow merchant switch, region and sub-payment method verification (items 32~36, 41) ---------- */
  const country = String(request.headers.get('cf-ipcountry') || 'TW').toUpperCase();
  const gwId = str(body.gateway, 20) || 'ecpay';
  const gws = await gatewayStates(env);
  const gw = gws[gwId];
  if (!gw) return fail('Unsupported cash flow quotient: ' + gwId);
  if (!gw.open) return fail('This payment method is not currently open:' + gw.name, 400);
  if (isCross(gwId) && country === 'TW') return fail('Cross-border cash flow is only available for overseas orders', 400);
  if (gw.kind === 'domestic' && country !== 'TW' && country !== '') {
    return fail('Domestic cash flow is limited to orders in Taiwan, please use cross-border payment methods instead', 400);
  }
  if (!isSubAllowed(gwId, payId)) return fail('This payment method does not support this payment method: ' + gw.name + ' / ' + payId);
  if (!gw.implemented) {
    return fail(gw.name + ' Not yet activated (lack of merchant key and API implementation), please use Green World instead', 501);
  }

  /* ---------- Repay: directly use the order content and amount saved in D1 ---------- */
  if (body.repay) {
    const row = await getOrder(env, orderNo);
    if (!row) return fail('This order cannot be found', 404);
    if (row.status === 'paid' || row.status === 'shipped' || row.status === 'delivered') {
      return json({ ok: true, alreadyPaid: true, orderNo, amount: row.amount });
    }
    if (row.status === 'cancelled' || row.status === 'refunded') {
      return fail('This order has been' + (row.status === 'cancelled' ? 'Cancelled' : 'Refund') + ', cannot repay', 409);
    }
    if (!row.amount || Number(row.amount) <= 0) {
      return json({ ok: true, inquiry: true, orderNo, amount: 0 });
    }
    await setPaymentMethod(env, orderNo, pay.id);
    return await respondWithEcpay(env, request, {
      orderNo,
      amount: Number(row.amount),
      items: JSON.parse(row.items_json || '[]'),
      desc: RULES.shopName + 'order' + orderNo,
      pay,
    });
  }

  /* ---------- New order ---------- */
  const receiver = body.receiver || {};
  const name = str(receiver.name, 40);
  const phone = str(receiver.phone, 20).replace(/[^0-9]/g, '');
  const email = str(receiver.email, 120);
  if (name.length < 2) return fail('The recipient’s name must be at least 2 words');
  if (!/^09\d{8}$/.test(phone)) return fail('Mobile phone format should be 09xxxxxxxx');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Email format is incorrect');

  const ship = body.ship || {};
  const shipMethod = str(ship.method, 20);
  const storeId = str(ship.storeId, 20);
  const storeName = str(ship.storeName, 40);
  if (shipMethod === 'cvs_pickup' && (!storeId || !storeName)) {
    return fail('To pick up the goods from the supermarket, you need to fill in the store name and store code');
  }
  if (shipMethod === 'home_delivery' && !str(ship.addressText, 160) && !str(ship.address, 160)) {
    return fail('Home delivery requires filling in the complete delivery address');
  }

  let lines;
  try {
    lines = priceItems(body.items);
  } catch (e) {
    if (e instanceof PriceError) return fail(e.message);
    throw e;
  }

  let totals;
  try {
    totals = computeTotals(lines, body.coupon, shipMethod, str(ship.county, 30), str(ship.district, 30));
  } catch (e) {
    if (e instanceof PriceError) return fail(e.message);
    throw e;
  }

  // Resend the same order number (user rearranges/connects dots): existing data will be used and the amount will not be covered.
  const exist = await getOrder(env, orderNo);
  if (exist) {
    if (Number(exist.amount) === Number(totals.total)) {
      await setPaymentMethod(env, orderNo, pay.id);
      if (!totals.total) return json({ ok: true, inquiry: !!totals.inquiry, orderNo, amount: 0 });
      return await respondWithEcpay(env, request, {
        orderNo, amount: Number(exist.amount),
        items: JSON.parse(exist.items_json || '[]'),
        desc: RULES.shopName + 'order' + orderNo,
        pay,
      });
    }
    return fail('The same order number already exists with different amounts, please refresh the page before sending');
  }

  // Prevent duplicate orders: only create one order within 60 seconds for the same shopping cart content
  const idemKey = await cartHash(body.items, body.coupon, shipMethod, str(ship.county, 30));
  const dup = await findRecentDuplicate(env, idemKey, 60);
  if (dup) {
    const row = await getOrder(env, dup.order_no);
    if (row && Number(row.amount) === Number(totals.total)) {
      await setPaymentMethod(env, dup.order_no, pay.id);
      return await respondWithEcpay(env, request, {
        orderNo: dup.order_no,
        amount: Number(row.amount),
        items: JSON.parse(row.items_json || '[]'),
        desc: RULES.shopName + 'order' + dup.order_no,
        pay,
      });
    }
  }

  const digital = !!totals.digital;
  const addressText = digital
    ? 'Online activation (no shipping)'
    : str(ship.addressText, 160) ||
      (shipMethod === 'cvs_pickup'
        ? str(((ship.cvsBrand || '7-ELEVEN') + ' ' + (ship.county || '') + (ship.district || '') + '｜' + storeName + '（' + storeId + '）'), 160)
        : str((ship.zip || '') + ' ' + (ship.county || '') + (ship.district || '') + ' ' + (ship.address || ''), 160));

  await insertOrder(env, {
    orderNo,
    status: totals.inquiry ? 'inquiry' : 'pending',
    inquiry: !!totals.inquiry,
    amount: totals.total,
    subtotal: totals.subtotal,
    discount: totals.discount,
    shipping: totals.shipping,
    tax: totals.tax,
    coupon: totals.couponApplied || str(body.coupon, 30),
    items: lines,
    receiver: { name, phone, email, line: str(receiver.line, 60) },
    shipMethod: totals.digital ? 'digital' : totals.shipMethod,
    shipMethodName: digital ? 'Open online (not shipped)' : str(ship.shipMethodName, 40) || totals.shipMethodName,
    addressText,
    storeId,
    invoiceText: str(body.invoiceText, 120),
    note: str(body.note, 500),
    paymentMethod: pay.id,
    gateway: gwId,
    subPayment: pay.id,
    expireAt: needsExpiry(pay.id) ? expireAtFor(pay.id) : '',
    feeRate: estimateFee(gwId, pay.id, totals.total).rate,
    feeAmount: estimateFee(gwId, pay.id, totals.total).amount,
    idemKey,
    clientIp: ip,
  });

  await logEvent(env, {
    orderNo, source: 'create', rtnCode: '', rtnMsg: 'order created',
    amount: totals.total, tradeNo: '',
    raw: { payId, totals, items: lines.map((l) => ({ sku: l.sku, qty: l.qty, price: l.price })) },
  });

  // Inquiry: no cash flow
  if (totals.inquiry || totals.total <= 0) {
    return json({ ok: true, inquiry: true, orderNo, amount: 0 });
  }

  return await respondWithEcpay(env, request, {
    orderNo,
    amount: totals.total,
    items: lines,
    desc: RULES.shopName + 'order' + orderNo,
    pay,
  });
}

async function respondWithEcpay(env, request, o) {
  const base = baseUrl(env, request);
  const tradeNo = newTradeNo(o.orderNo);
  // Store name: D1 settings.shop_name takes priority (can be changed in the background, no need to regenerate pricing.js)
  const shopName = (await getSetting(env, 'shop_name', '')) || RULES.shopName;

  const params = buildCheckoutParams({
    merchantId: env.ECPAY_MERCHANT_ID,
    merchantTradeNo: tradeNo,
    totalAmount: o.amount,
    itemName: buildItemName(o.items),
    tradeDesc: (shopName + ' order ' + o.orderNo).slice(0, 200),
    returnUrl: base + '/shop/api/ecpay/notify',
    paymentInfoUrl: base + '/shop/api/ecpay/notify',
    clientBackUrl: base + '/shop/?pay=' + encodeURIComponent(o.orderNo),
    choosePayment: o.pay.ecpayCode,
    customField1: o.orderNo,
    remark: 'Order' + o.orderNo,
  });

  params.CheckMacValue = await makeCheckMacValue(params, env.ECPAY_HASH_KEY, env.ECPAY_HASH_IV);

  return json({
    ok: true,
    orderNo: o.orderNo,
    amount: o.amount,
    merchantTradeNo: tradeNo,
    action: ecpayAction(env),
    env: String(env.ECPAY_ENV || 'test'),
    params,
  });
}

export async function onRequestGet() {
  return fail('method not allowed', 405);
}
