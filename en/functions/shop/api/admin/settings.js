// GET /shop/api/admin/settings → Read sales switches, cash flow switches and environmental status (requires x-admin-token)
// POST /shop/api/admin/settings → Switch the global sales switch, store name, and various cash flow switches/modes
//
// This is the "back-end switch": after it is turned off, checkout will always return 503, and no order can be created even if the front-end button is still there.
//Multiple gold flows (items 34 and 41): Each gold flow is independent gw_open_<id> / gw_mode_<id> and does not affect each other.

import { json } from '../_lib/store.js';
import { requireAdmin, getSetting, setSetting, isSaleOpen, clientIp, rateLimit } from '../_lib/guard.js';
import { gatewayStates, GATEWAYS, GATEWAY_IDS } from '../_lib/gateways.js';

export async function onRequestGet({ request, env }) {
  const auth = requireAdmin(env, request);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
  const gws = await gatewayStates(env);
  return json({
    ok: true,
    isSaleOpen: await isSaleOpen(env),
    ecpayEnv: String(env.ECPAY_ENV || 'test'),
    logisticsEnabled: String(env.ECPAY_LOGISTICS_ENABLED || '') === '1',
    turnstile: !!env.TURNSTILE_SECRET,
    mail: !!env.RESEND_API_KEY,
    baseUrl: env.SHOP_BASE_URL || '',
    gateways: GATEWAY_IDS.map((id) => ({
      id, name: GATEWAYS[id].name, kind: GATEWAYS[id].kind,
      open: gws[id].open, mode: gws[id].mode,
      implemented: GATEWAYS[id].implemented,
      priority: GATEWAYS[id].priority,
      subs: GATEWAYS[id].subs,
    })),
  });
}

export async function onRequestPost({ request, env }) {
  const auth = requireAdmin(env, request);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
  const rl = await rateLimit(env, 'admin', clientIp(request), 200, 3600);
  if (!rl.ok) return json({ ok: false, error: 'too many requests' }, 429);

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'invalid json' }, 400); }

  if (typeof body.isSaleOpen === 'boolean') {
    await setSetting(env, 'is_sale_open', body.isSaleOpen ? '1' : '0');
  }
  if (typeof body.shopName === 'string' && body.shopName.trim()) {
    await setSetting(env, 'shop_name', body.shopName.trim().slice(0, 60));
  }
  if (typeof body.supportEmail === 'string' && body.supportEmail.trim()) {
    await setSetting(env, 'support_email', body.supportEmail.trim().slice(0, 120));
  }

  //Each cash flow switch (items 34 and 41): { gateways: { ecpay: { open: true, mode: 'test' } } }
  if (body.gateways && typeof body.gateways === 'object') {
    for (const id of GATEWAY_IDS) {
      const v = body.gateways[id];
      if (!v || typeof v !== 'object') continue;
      if (typeof v.open === 'boolean') await setSetting(env, 'gw_open_' + id, v.open ? '1' : '0');
      if (typeof v.mode === 'string' && (v.mode === 'test' || v.mode === 'live')) {
        await setSetting(env, 'gw_mode_' + id, v.mode);
      }
    }
  }

  const gws = await gatewayStates(env);
  return json({
    ok: true,
    isSaleOpen: await isSaleOpen(env),
    shopName: await getSetting(env, 'shop_name', ''),
    supportEmail: await getSetting(env, 'support_email', ''),
    gateways: GATEWAY_IDS.map((id) => ({ id, open: gws[id].open, mode: gws[id].mode })),
  });
}

export async function onRequest() {
  return json({ ok: false, error: 'method not allowed' }, 405);
}
