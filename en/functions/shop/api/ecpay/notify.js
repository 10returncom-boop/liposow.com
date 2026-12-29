// POST /shop/api/ecpay/notify
// Green World’s server-side callback (ReturnURL and PaymentInfoURL share this one)
// - Payment completion notification: RtnCode=1 + PaymentDate → Mark D1 order paid
// - ATM/supermarket account retrieval notification: There is vAccount/PaymentNo → write down the payment information, and the status changes to pending payment
// - Failure notification: RtnCode≠1 → mark failed
//
//The response subject must be "1|OK", otherwise the green field will continue to resend. No action will be taken if the signature fails to be verified.

import { verifyCheckMacValue } from '../_lib/ecpay.js';
import { text } from '../_lib/store.js';
import { getOrder, markPaid, setPendingPaymentInfo, setStatus, logEvent } from '../_lib/store.js';

function orderNoFrom(params) {
  const custom = String(params.CustomField1 || '').trim().toUpperCase();
  if (/^SK\d{6}[A-Z0-9]{4}$/.test(custom)) return custom;
  // Use MerchantTradeNo to push the return (this site’s format: order number + T + 4 code)
  const m = /^(SK\d{6}[A-Z0-9]{4})T[A-Z0-9]{4}$/.exec(String(params.MerchantTradeNo || '').toUpperCase());
  return m ? m[1] : '';
}

async function readParams(request) {
  const ct = (request.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('application/json')) {
    const j = await request.json();
    return Object.fromEntries(Object.entries(j || {}).map(([k, v]) => [k, String(v)]));
  }
  const form = await request.formData();
  return Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
}

export async function onRequestPost({ request, env }) {
  let params;
  try {
    params = await readParams(request);
  } catch (e) {
    return text('0|Bad Request', 400);
  }

  const orderNo = orderNoFrom(params);

  if (!env.ECPAY_HASH_KEY || !env.ECPAY_HASH_IV) {
    await logEvent(env, { orderNo, source: 'notify', rtnMsg: 'hash key missing', raw: params });
    return text('0|Config Error', 500);
  }

  const valid = await verifyCheckMacValue(params, env.ECPAY_HASH_KEY, env.ECPAY_HASH_IV);
  if (!valid) {
    await logEvent(env, { orderNo, source: 'notify', rtnMsg: 'CheckMacValue verification failed (may be forged or the key does not match)', raw: params });
    return text('0|CheckMacValue Error', 400);
  }

  if (!orderNo) {
    await logEvent(env, { source: 'notify', rtnMsg: 'The corresponding order number cannot be found', raw: params });
    return text('1|OK'); //Response OK to avoid infinite resending, but a record has been left for processing.
  }

  let row = null;
  try {
    row = await getOrder(env, orderNo);
  } catch (e) {
    await logEvent(env, { orderNo, source: 'notify', rtnMsg: 'D1 reading failed: ' + e.message, raw: params });
    return text('0|DB Error', 500);
  }
  if (!row) {
    await logEvent(env, { orderNo, source: 'notify', rtnMsg: 'D1 found no such order', raw: params });
    return text('1|OK');
  }

  const rtnCode = String(params.RtnCode || '');
  const rtnMsg = String(params.RtnMsg || '');
  const tradeAmt = Number(params.TradeAmt || 0) || 0;
  const hasPayDate = !!params.PaymentDate;
  const pickupInfo = !!(params.PaymentNo || params.vAccount);

  await logEvent(env, {
    orderNo, source: hasPayDate ? 'notify-paid' : (pickupInfo ? 'notify-pickup' : 'notify'),
    rtnCode, rtnMsg, amount: tradeAmt, tradeNo: params.TradeNo || '', raw: params,
  });

  // The status after payment is completed (paid/shipped/delivered/refunded) will not be changed (Green World will resend multiple times)
  if (['paid', 'shipped', 'delivered', 'refunded'].includes(row.status)) return text('1|OK');

  if (rtnCode === '1' && hasPayDate) {
    if (tradeAmt !== Number(row.amount)) {
      await setStatus(env, orderNo, 'failed', rtnCode, 'Amount does not match: return ' + tradeAmt + ', order ' + row.amount);
      return text('1|OK');
    }
    await markPaid(env, orderNo, {
      paidAt: params.PaymentDate || '',
      tradeNo: params.TradeNo || '',
      paymentType: params.PaymentType || '',
      rtnCode, rtnMsg, amount: tradeAmt,
    });
    return text('1|OK');
  }

  if (rtnCode === '1' && pickupInfo) {
    const isAtm = !!params.vAccount;
    await setPendingPaymentInfo(env, orderNo, {
      status: isAtm ? 'await_atm' : 'await_cvs',
      vaAccount: params.vAccount || '',
      paymentNo: params.PaymentNo || '',
      expireDate: params.ExpireDate || '',
      rtnCode, rtnMsg,
    });
    return text('1|OK');
  }

  if (rtnCode !== '1') {
    await setStatus(env, orderNo, 'failed', rtnCode, rtnMsg);
    return text('1|OK');
  }

  return text('1|OK');
}

export async function onRequestGet() {
  return text('ECPay notify endpoint (POST only)', 405);
}
