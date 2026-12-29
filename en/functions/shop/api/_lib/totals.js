// Server-side amount recalculation (the only trusted source)
// Never read the price sent by the front end, only use SKU + quantity to push back the price to avoid someone changing JS to change 2,060 to 2.

import { PRICES, RULES } from './pricing.js';

export class PriceError extends Error {}

const MAX_QTY = RULES.cart.maxQtyPerLine;

/** Verify and convert [{sku, qty}] into details */
export function priceItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) throw new PriceError('items is empty');
  if (rawItems.length > 60) throw new PriceError('Too many items');

  const lines = [];
  for (const it of rawItems) {
    const sku = String((it && it.sku) || '').trim().toUpperCase();
    const qty = Math.min(MAX_QTY, Math.max(0, Math.round(Number(it && it.qty) || 0)));
    if (!sku) throw new PriceError('Missing sku');
    if (qty <= 0) throw new PriceError('Incorrect quantity:' + sku);
    const p = PRICES[sku];
    if (!p) throw new PriceError('No product found: ' + sku);
    lines.push({
      sku,
      name: p.name,
      optionLabel: String((it && it.optionLabel) || '').slice(0, 80),
      qty,
      price: p.price,
      digital: !!p.digital,
    });
  }
  return lines;
}

const allDigital = (lines) => lines.length > 0 && lines.every((l) => l.digital);

/**
 * The same set of rules as computeTotals of front-end shop/index.html:
 * Subtotal before tax → Coupon → Shipping fee (including remote surcharge) → 5% sales tax
 */
export function computeTotals(lines, couponCode, shipMethod, county, district) {
  let subtotal = 0;
  for (const l of lines) subtotal += l.price * l.qty;

  let discount = 0;
  let freeShip = false;
  let applied = '';
  const code = String(couponCode || '').trim().toUpperCase();
  if (code) {
    const c = RULES.coupons.find((x) => x.code.toUpperCase() === code && x.active);
    if (c && subtotal >= (c.minSubtotal || 0)) {
      if (c.type === 'fixed') discount = c.value;
      else if (c.type === 'percent') {
        discount = Math.min(Math.round(subtotal * c.value), c.maxDiscount || Infinity);
      } else if (c.type === 'shipping') freeShip = true;
      applied = c.code;
    }
  }
  if (discount > subtotal) discount = subtotal;

  const methods = RULES.shipping.methods;
  const method = methods.find((m) => m.id === shipMethod) || methods[0];
  if (!method) throw new PriceError('No shipping method available');

  // The whole vehicle is an inquiry item (unit price 0) → awaiting quotation, excluding freight and tax
  if (lines.length && subtotal === 0) {
    return {
      subtotal: 0, discount: 0, shipping: 0, tax: 0, total: 0,
      shipMethod: method.id, shipMethodName: method.name,
      couponApplied: '', freeShip: false, inquiry: true, digital: allDigital(lines),
    };
  }

  let shipping = 0;
  if (lines.length) {
    if (allDigital(lines)) {
      shipping = 0;
    } else {
      shipping = freeShip ? 0 : (subtotal >= method.freeOver ? 0 : method.fee);
      const zoneKey = county && district ? county + '-' + district : county;
      const isRemote = RULES.shipping.remoteZones.some((z) => z === county || z === zoneKey);
      if (isRemote && method.id === 'home_delivery') shipping += RULES.shipping.remoteSurcharge;
    }
  }

  const taxable = subtotal - discount + shipping;
  const tax = Math.round(taxable * RULES.tax.rate);
  return {
    subtotal, discount, shipping, tax,
    total: taxable + tax,
    shipMethod: method.id,
    shipMethodName: method.name,
    couponApplied: applied,
    freeShip,
    inquiry: false,
    digital: allDigital(lines),
  };
}
