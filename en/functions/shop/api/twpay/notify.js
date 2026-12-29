// POST /shop/api/twpay/notify
//Taiwan Pay return (Item 43: independent routing, independent signature verification, does not share logic with other cash flows)
//
// Current status: The skeleton has been reserved and has not yet been opened. Reason: Store code and signature certificate are required.
// Always return 501 before activation to prevent any source from being regarded as a valid notification and changing the D1 order status.

import { json, logEvent } from '../_lib/store.js';
import { gatewayStates } from '../_lib/gateways.js';

export async function onRequestPost({ request, env }) {
  const gws = await gatewayStates(env);
  if (!gws.twpay.open || !gws.twpay.implemented) {
    try { await logEvent(env, { source: 'twpay-notify-rejected', rtnMsg: 'gateway disabled' }); } catch (e) {}
    return json({ ok: false, error: 'Taiwan Pay has not been opened yet (missing store code and signature certificate)' }, 501);
  }
  // TODO (when activated): Verify signature → Compare order number and amount → Update D1 → Return success code according to each cash flow specification
  return json({ ok: false, error: 'not implemented' }, 501);
}

export async function onRequest() {
  return json({ ok: false, error: 'method not allowed' }, 405);
}
