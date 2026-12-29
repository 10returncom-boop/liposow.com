// Green World ECPay all-round cash flow (AioCheckOut V5) shared logic
// Only executed on the server side (Pages Functions), HashKey / HashIV will never flow out to the front end.
//
// Environment variables (Cloudflare Pages Project → Settings → Variables and Secrets):
// ECPAY_MERCHANT_ID special store code (test environment is 2000132)
// ECPAY_HASH_KEY test: 5294y06JbISpM5x9 (officially please use your own backend key)
// ECPAY_HASH_IV test: v77hoKGq4kWxNNIS
// ECPAY_ENV test (default) or production
// SHOP_BASE_URL site URL, default https://331.today
// SHOP_DB D1 database binding (order table)

const STAGE_ACTION = 'https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5';
const PROD_ACTION = 'https://payment.ecpay.com.tw/Cashier/AioCheckOut/V5';

export function ecpayAction(env) {
  return String((env && env.ECPAY_ENV) || 'test').toLowerCase() === 'production' ? PROD_ACTION : STAGE_ACTION;
}

export function baseUrl(env, request) {
  const fixed = env && env.SHOP_BASE_URL;
  if (fixed) return String(fixed).replace(/\/+$/, '');
  const u = new URL(request.url);
  return u.origin;
}

/**
 * ".NET Encoding (ecpay)" equivalent encoding required by the green sector.
 * Different from PHP urlencode: `! * ( )` must maintain the original characters (cannot become %21 %2A %28 %29),
 * And `''` and `~` must be encoded; blanks are converted to `+`.
 * Reference: https://developers.ecpay.com.tw/?p=38243（URLENCODE CONVERSION TABLE）
 */
export function ecpayUrlEncode(input) {
  return encodeURIComponent(String(input))
    .replace(/%20/g, '+')
    .replace(/~/g, '%7E')
    .replace(/'/g, '%27');
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Green World CheckMacValue:
 * Parameters (excluding CheckMacValue) are sorted by key → HashKey=k1=v1&...&HashIV
 * → ECPay version URL encodes the entire string → Convert to lower case → SHA-256 → Convert to upper case
 * (EncryptType=1 uses SHA-256; the old API without EncryptType is MD5)
 */
export async function makeCheckMacValue(params, hashKey, hashIV) {
  const keys = Object.keys(params)
    .filter((k) => k !== 'CheckMacValue' && params[k] !== undefined && params[k] !== null)
    .sort();
  let raw = 'HashKey=' + hashKey;
  for (const k of keys) raw += '&' + k + '=' + params[k];
  raw += '&HashIV=' + hashIV;
  const encoded = ecpayUrlEncode(raw).toLowerCase();
  return (await sha256Hex(encoded)).toUpperCase();
}

function timingSafeEqual(a, b) {
  const x = String(a || '');
  const y = String(b || '');
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

/** Verify the CheckMacValue returned by the green sector (case-independent) */
export async function verifyCheckMacValue(params, hashKey, hashIV) {
  const got = String(params.CheckMacValue || '').toUpperCase();
  if (!got) return false;
  const expect = await makeCheckMacValue(params, hashKey, hashIV);
  return timingSafeEqual(expect, got);
}

/** Taiwan time string: yyyy/MM/dd HH:mm:ss (Green World MerchantTradeDate format) */
export function twDateTime(date = new Date()) {
  const d = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return (
    d.getUTCFullYear() + '/' + p(d.getUTCMonth() + 1) + '/' + p(d.getUTCDate()) +
    ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds())
  );
}

/** The special characters that are not accepted in the green field should be cleared first to avoid the signature not matching or the transaction being returned */
function clean(value, max) {
  const s = String(value == null ? '' : value)
    .replace(/[&<>"'`\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return max ? s.slice(0, max) : s;
}

/**
 * Set AioCheckOut parameters (not yet signed)
 * @param {object} o
 * @param {string} o.merchantId
 * @param {string} o.merchantTradeNo English number within 20 digits
 * @param {number} o.totalAmount integer, New Taiwan Dollar
 * @param {string} o.itemName Product name, multiple items separated by #
 * @param {string} o.tradeDesc
 * @param {string} o.returnUrl server-side NotifyURL (required)
 * @param {string} o.clientBackUrl The browser returns after the consumer completes payment
 * @param {string} o.paymentInfoUrl ATM/supermarket account pickup notification (can be the same as returnUrl)
 * @param {string} o.choosePayment    ALL / Credit / ATM / CVS
 */
export function buildCheckoutParams(o) {
  const params = {
    MerchantID: String(o.merchantId),
    MerchantTradeNo: String(o.merchantTradeNo).slice(0, 20),
    MerchantTradeDate: twDateTime(),
    PaymentType: 'aio',
    TotalAmount: String(Math.round(Number(o.totalAmount))),
    TradeDesc: clean(o.tradeDesc, 200),
    ItemName: clean(o.itemName, 200),
    ReturnURL: o.returnUrl,
    ChoosePayment: o.choosePayment || 'ALL',
    EncryptType: '1',
  };
  if (o.clientBackUrl) params.ClientBackURL = o.clientBackUrl;
  if (o.paymentInfoUrl) params.PaymentInfoURL = o.paymentInfoUrl;
  if (o.remark) params.Remark = clean(o.remark, 100);
  if (o.customField1) params.CustomField1 = clean(o.customField1, 20);
  return params;
}

/** Product details string: name x quantity, separated by # */
export function buildItemName(items) {
  return items
    .map((it) => clean(it.name, 60) + ' x' + Number(it.qty || 0))
    .join('#')
    .slice(0, 200);
}
