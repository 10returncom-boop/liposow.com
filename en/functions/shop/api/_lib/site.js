//Multi-tenant (Plan A: The entire site group shares one D1, and uses site_id to sublease)
// Set SITE_ID (plain_text) for each Pages project, such as 331.today, audizoo.com.
// All tenant data (orders, events, settings, current limit) have site_id, and will be filtered when querying.
// Prevent station A from reading orders or switches from station B.

export function siteId(env) {
  const v = String((env && env.SITE_ID) || '').trim().toLowerCase();
  return v || 'unknown-site';
}

/** Set the key prefix of the table: the settings table uses <site_id>:<key> as the primary key, and there is no need to rebuild the data table */
export function tenantKey(env, key) {
  return siteId(env) + ':' + String(key);
}
