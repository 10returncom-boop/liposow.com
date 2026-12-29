// POST /shop/api/newebpay/notify
// Lanxin NewebPay callback (Item 43: independent routing, independent signature verification, does not share logic with Green World)
//
// Current status: The skeleton has been reserved and has not yet been opened. Reason: NewebPay store MerKey/MerIV and store code are required.
// And the callback content is TradeInfo encrypted by AES-256-CBC. The signature verification needs to be decrypted with SubtleCrypto and then compared.
// TradeSha(SHA256). Always respond to 501 before activation to prevent any source from being regarded as a valid notification and changing the order.

import { json } from '../_lib/store.js';
import { gatewayStates } from '../_lib/gateways.js';
import { logEvent } from '../_lib/store.js';

export async function onRequestPost({ request, env }) {
  const gws = await gatewayStates(env);
  if (!gws.newebpay.open || !gws.newebpay.implemented) {
    try { await logEvent(env, { source: 'newebpay-notify-rejected', rtnMsg: 'gateway disabled' }); } catch (e) {}
    return json({ ok: false, error: 'NewebPay has not been activated yet (missing MerKey/MerIV)' }, 501);
  }
  // TODO (when activated): Verify TradeSha → Decrypt TradeInfo → Compare MerchantOrderNo/Amount → Update D1 → Return to 200
  return json({ ok: false, error: 'not implemented' }, 501);
}

export async function onRequest() {
  return json({ ok: false, error: 'method not allowed' }, 405);
}
