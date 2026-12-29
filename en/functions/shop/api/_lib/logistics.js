// Third-party logistics (green sector logistics) interface layer
//
// Status description (2026-11-12):
// This module has written parameters, signatures, and error handling in accordance with Green World Logistics' CreateShippingOrder specifications.
// But ** it has not been tested with a real logistics account ** (the test store has not opened logistics services). Therefore disabled by default:
// The API will only be called when env.ECCPAY_LOGISTICS_ENABLED === '1'.
// Otherwise, always use the "manual filling in order number" mode, and write the reason into shipments.error.
//
// Required Secrets:
//   ECPAY_LOGISTICS_ENABLED=1
// ECPAY_LOGISTICS_MERCHANT_ID (usually the same as Jinliute store)
//   ECPAY_LOGISTICS_HASH_KEY / ECPAY_LOGISTICS_HASH_IV
//   ECPAY_LOGISTICS_SENDER_NAME / ECPAY_LOGISTICS_SENDER_PHONE / ECPAY_LOGISTICS_SENDER_ZIP /
// ECPAY_LOGISTICS_SENDER_ADDRESS (sender information, required for supermarket pickup)

import { ecpayUrlEncode } from './ecpay.js';
import { md5Hex } from './md5.js';

const ENDPOINTS = {
  create: 'https://logistics.ecpay.com.tw/Express/Create',
  create_home: 'https://logistics.ecpay.com.tw/Express/Create',
  print: 'https://logistics.ecpay.com.tw/helper/printTradeDocument',
};

// The CheckMacValue of the logistics API is MD5 (different from the SHA-256 of the cash flow AioCheckOut)
export function makeLogisticsCheckMac(params, hashKey, hashIV) {
  const keys = Object.keys(params)
    .filter((k) => k !== 'CheckMacValue' && params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort();
  let raw = 'HashKey=' + hashKey;
  for (const k of keys) raw += '&' + k + '=' + params[k];
  raw += '&HashIV=' + hashIV;
  return md5Hex(ecpayUrlEncode(raw).toLowerCase());
}

/** Logistics code: UNIMART (7-11) / FAMI (FamilyMart) / HILIFE (Lairfu) / HOME (Home Delivery) */
export const LOGISTICS_TYPES = {
  UNIMART: { label: '7-ELEVEN Pickup', cvs: true },
  FAMI: { label: 'Family Pickup', cvs: true },
  HILIFE: { label: 'Lylefu pickup', cvs: true },
  HOME: { label: 'Home delivery', cvs: false },
};

export function logisticsReady(env) {
  return String(env.ECPAY_LOGISTICS_ENABLED || '') === '1'
    && !!env.ECPAY_LOGISTICS_MERCHANT_ID
    && !!env.ECPAY_LOGISTICS_HASH_KEY
    && !!env.ECPAY_LOGISTICS_HASH_IV;
}

/**
 * Create logistics list.
 * Return { mode: 'api'|'manual', ok, trackingNo, logisticsId, error, raw }
 * The caller (admin/ship.js) is responsible for writing the results into shipments/orders.
 */
export async function createShippingOrder(env, order) {
  const type = String(order.logistics_type || (order.ship_method === 'cvs_pickup' ? 'UNIMART' : 'HOME')) .toUpperCase();
  const meta = LOGISTICS_TYPES[type] || LOGISTICS_TYPES.HOME;

  if (!logisticsReady(env)) {
    return {
      mode: 'manual',
      ok: true,
      error: 'Logistics API is not enabled (ECPAY_LOGISTICS_* is not set), please manually create a logistics order and fill in the order number',
      trackingNo: '',
      logisticsId: '',
    };
  }

  const goodsAmount = Number(order.amount) || 0;
  const receiver = safeObj(order.receiver_json);
  const params = {
    MerchantID: env.ECPAY_LOGISTICS_MERCHANT_ID,
    MerchantTradeNo: String(order.order_no).slice(0, 20),
    MerchantTradeDate: twNow(),
    LogisticsType: meta.cvs ? 'CVS' : 'HOME',
    LogisticsSubType: meta.cvs ? type : (type === 'HOME' ? 'TCAT' : type),
    GoodsAmount: String(goodsAmount),
    GoodsName: 'a batch of goods',
    ReceiverName: String(receiver.name || '').slice(0, 10),
    ReceiverPhone: String(receiver.phone || '').replace(/[^0-9]/g, '').slice(0, 10),
    ReceiverCellPhone: String(receiver.phone || '').replace(/[^0-9]/g, '').slice(0, 10),
    ReceiverEmail: String(receiver.email || '').slice(0, 50),
    ReceiverStoreID: String(order.store_id || '').slice(0, 10),
    ServerReplyURL: `${base(env)}/shop/api/ecpay/logistics-notify`,
    SenderName: env.ECPAY_LOGISTICS_SENDER_NAME || 'store',
    SenderPhone: String(env.ECPAY_LOGISTICS_SENDER_PHONE || '').replace(/[^0-9]/g, '').slice(0, 10),
    SenderZipCode: env.ECPAY_LOGISTICS_SENDER_ZIP || '',
    SenderAddress: env.ECPAY_LOGISTICS_SENDER_ADDRESS || '',
  };
  if (!meta.cvs) {
    params.ReceiverAddress = String(order.address_text || '').replace(/\s+/g, ' ').replace(/^\d{3,5}\s*/, '');
    params.ReceiverZipCode = (String(order.address_text || '').match(/^(\d{3,5})/) || [])[1] || '';
    params.Temperature = '0001';
    params.Distance = '00';
    params.Specification = '0001';
    params.IsCollection = 'N';
  } else if (!params.ReceiverStoreID) {
    return { mode: 'api', ok: false, error: 'The store code for picking up goods from the supermarket is missing, and the logistics order cannot be created', trackingNo: '', logisticsId: '' };
  }

  params.CheckMacValue = makeLogisticsCheckMac(params, env.ECPAY_LOGISTICS_HASH_KEY, env.ECPAY_LOGISTICS_HASH_IV);

  try {
    const body = new URLSearchParams(params).toString();
    const res = await fetch(ENDPOINTS.create, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const txt = await res.text();
    const j = parseJsonish(txt);
    if (!j || String(j.RtnCode) !== '1') {
      return {
        mode: 'api', ok: false,
        error: 'Logistics API return failure:' + (j ? `${j.RtnCode} ${j.RtnMsg || ''}` : txt.slice(0, 120)),
        trackingNo: '', logisticsId: '', raw: txt.slice(0, 2000),
      };
    }
    return {
      mode: 'api', ok: true,
      trackingNo: String(j.BookingNote || j.AllPayLogisticsID || ''),
      logisticsId: String(j.AllPayLogisticsID || ''),
      raw: txt.slice(0, 2000),
    };
  } catch (e) {
    return { mode: 'api', ok: false, error: 'Logistics API connection failed:' + (e && e.message || e), trackingNo: '', logisticsId: '' };
  }
}

function safeObj(v) {
  try { return typeof v === 'string' ? JSON.parse(v) : (v || {}); } catch (e) { return {}; }
}

function parseJsonish(txt) {
  try { return JSON.parse(txt); } catch (e) { /* Green World Logistics return format may be URL-encoded */ }
  try {
    const o = {};
    new URLSearchParams(txt).forEach((v, k) => { o[k] = v; });
    return Object.keys(o).length ? o : null;
  } catch (e) { return null; }
}

function twNow() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}/${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

function base(env) {
  return (env.SHOP_BASE_URL || 'https://331.today').replace(/\/+$/, '');
}
