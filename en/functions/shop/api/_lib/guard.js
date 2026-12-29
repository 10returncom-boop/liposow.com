// Request layer protection: global sales switch, rate limit, Turnstile, management side token, duplicate order protection
// All use D1 as the source of truth to avoid false switches that are "only turned off at the front end".

import { db, nowIso, logEvent } from './store.js';
import { siteId, tenantKey } from './site.js';

/* ---------------- Global settings ---------------- */

// Option A: The keys in the settings table will all be stored as <site_id>:<key>, and the same D1 will not overwrite each other.
export async function getSetting(env, key, def) {
  const d = db(env);
  if (!d) return def;
  try {
    const row = await d.prepare('SELECT value FROM settings WHERE key = ?').bind(tenantKey(env, key)).first();
    return row ? row.value : def;
  } catch (e) {
    return def;
  }
}

export async function setSetting(env, key, value) {
  const d = db(env);
  if (!d) throw new Error('SHOP_DB is not bound');
  await d
    .prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?,?,?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .bind(tenantKey(env, key), String(value), nowIso())
    .run();
}

/** Global sales switch: When it is turned off, any checkout cannot create green orders (return to 503) */
export async function isSaleOpen(env) {
  const v = await getSetting(env, 'is_sale_open', '1');
  return String(v) !== '0' && String(v).toLowerCase() !== 'false';
}

/* ---------------- Rate Limit ---------------- */

/**
 * Fixed window counter. bucket such as checkout/admin/notify.
 * Return { ok, remaining, retryAfter }
 */
export async function rateLimit(env, bucket, key, limit, windowSec) {
  const d = db(env);
  if (!d) return { ok: true, remaining: limit, retryAfter: 0 };
  const win = Math.floor(Date.now() / 1000 / windowSec) * windowSec;
  const bkey = `${siteId(env)}|${bucket}:${key}:${win}`;
  try {
    await d
      .prepare(
        `INSERT INTO rate_limits (bucket, count, window_start, updated_at) VALUES (?,1,?,?)
         ON CONFLICT(bucket) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at`
      )
      .bind(bkey, win, nowIso())
      .run();
    const row = await d.prepare('SELECT count FROM rate_limits WHERE bucket = ?').bind(bkey).first();
    const count = row ? Number(row.count) : 1;
    return {
      ok: count <= limit,
      remaining: Math.max(0, limit - count),
      retryAfter: count <= limit ? 0 : windowSec - (Date.now() / 1000 - win),
    };
  } catch (e) {
    // If the current limit table is abnormal, the transaction cannot be blocked, just record it.
    await logEvent(env, { source: 'rate-limit-error', rtnMsg: String(e && e.message || e) });
    return { ok: true, remaining: limit, retryAfter: 0 };
  }
}

/** Clean up old data (only delete windows two hours ago; window_start is the hourly epoch and cannot be compared with "now - 600 seconds") */
export async function pruneRateLimits(env) {
  const d = db(env);
  if (!d) return;
  try {
    const cutoff = Math.floor(Date.now() / 1000) - 7200;
    await d.prepare('DELETE FROM rate_limits WHERE window_start <= ?').bind(cutoff).run();
  } catch (e) {
    /* neglect */
  }
}

/* ---------------- Cloudflare Turnstile ---------------- */

/**
 * Verify Turnstile token. Returns { ok:true, skipped:true } when TURNSTILE_SECRET is not set,
 * And write the event record so that "it is turned on but not set" and "it is not turned on in the first place" can be distinguished.
 */
export async function verifyTurnstile(env, token, ip) {
  const secret = env.TURNSTILE_SECRET;
  if (!secret) return { ok: true, skipped: true };
  if (!token) return { ok: false, reason: 'missing-token' };
  try {
    const form = new FormData();
    form.append('secret', secret);
    form.append('response', String(token));
    if (ip) form.append('remoteip', ip);
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
    });
    const j = await res.json();
    return { ok: !!j.success, skipped: false, codes: j['error-codes'] || [] };
  } catch (e) {
    // Follow fail-open when unable to connect to Turnstile, but leave a record
    await logEvent(env, { source: 'turnstile-error', rtnMsg: String(e && e.message || e) });
    return { ok: true, skipped: true, degraded: true };
  }
}

/* ---------------- Management Scepter ---------------- */

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The management side must carry the x-admin-token header and match env.ADMIN_TOKEN; if ADMIN_TOKEN is not set, it will be rejected */
export function requireAdmin(env, request) {
  const expect = env.ADMIN_TOKEN;
  if (!expect) return { ok: false, status: 503, error: 'ADMIN_TOKEN is not set, the management terminal has been disabled' };
  const got = request.headers.get('x-admin-token') || '';
  if (!timingSafeEqualStr(expect, got)) return { ok: false, status: 401, error: 'unauthorized' };
  return { ok: true };
}

/* ---------------- Duplicate order protection ---------------- */

export async function cartHash(items, coupon, shipMethod, county) {
  const norm = (items || [])
    .map((i) => `${i.sku}#${i.optionLabel || ''}#${i.qty}`)
    .sort()
    .join('|');
  const payload = [norm, coupon || '', shipMethod || '', county || ''].join('::');
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/** Whether there is an unpaid order in the same shopping cart within N seconds (if there is, it will be used and the green order will not be reopened) */
export async function findRecentDuplicate(env, hash, seconds) {
  const d = db(env);
  if (!d) return null;
  const since = new Date(Date.now() - seconds * 1000).toISOString();
  try {
    return await d
      .prepare(
        `SELECT order_no, amount FROM orders
         WHERE site_id = ? AND idem_key = ? AND created_at >= ? AND status IN ('pending','await_atm','await_cvs')
         ORDER BY created_at DESC LIMIT 1`
      )
      .bind(siteId(env), String(hash), since)
      .first();
  } catch (e) {
    return null;
  }
}

/* ---------------- Miscellaneous ---------------- */

export function clientIp(request) {
  return (
    request.headers.get('cf-connecting-ip') ||
    (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'unknown'
  );
}

export function str(v, max = 120) {
  return typeof v === 'string' ? v.slice(0, max).trim() : '';
}

export function clampInt(v, min, max, def) {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function safeJson(str, def) {
  try {
    return JSON.parse(str);
  } catch (e) {
    return def;
  }
}
