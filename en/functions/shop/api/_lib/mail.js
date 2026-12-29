//Notification letter: Shipping notice (including logistics order number and query link)
// Using Resend API, when RESEND_API_KEY is not set, only event records are written and the main process is not affected.

export async function sendShippedMail(env, order, ship) {
  const to = receiverEmail(order);
  const base = (env.SHOP_BASE_URL || 'https://331.today').replace(/\/+$/, '');
  const link = `${base}/shop/?pay=${encodeURIComponent(order.order_no)}`;
  const subject = `[shipped] order ${order.order_no}`;
  const html = `
  <div style="font-family:'Noto Sans TC',sans-serif;color:#2c2116;line-height:1.7">
    <h2 style="font-size:16px;margin:0 0 12px">Your order has been shipped</h2>
    <p>Order number: <b>${order.order_no}</b></p>
    <p>Logistics method: ${order.ship_method_name || ''}</p>
    <p>Logistics tracking number: <b>${ship.trackingNo || '(provided by the logistics provider later)'}</b></p>
    <p>Check order and logistics status: <a href="${link}">${link}</a></p>
    <p style="color:#6b5a44;font-size:12px;margin-top:20px">This letter is automatically sent by the system, please do not reply directly. </p>
  </div>`;

  if (!env.RESEND_API_KEY || !to) {
    return { sent: false, reason: env.RESEND_API_KEY ? 'no-receiver-email' : 'RESEND_API_KEY is not set' };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.ORDER_FROM || 'noreply@331.today',
        to: [to],
        subject,
        html,
      }),
    });
    const ok = res.ok;
    return { sent: ok, reason: ok ? '' : `HTTP ${res.status}` };
  } catch (e) {
    return { sent: false, reason: String(e && e.message || e) };
  }
}

function receiverEmail(order) {
  try {
    const r = typeof order.receiver_json === 'string' ? JSON.parse(order.receiver_json) : (order.receiver || {});
    return String(r.email || '').trim();
  } catch (e) {
    return '';
  }
}
