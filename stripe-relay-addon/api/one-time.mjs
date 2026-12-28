/**
 * Optional Vercel endpoint: place alongside the existing /api/checkout.
 * Does not modify subscriptions or require a secret in the extension.
 * Set STRIPE_SECRET_KEY in the Vercel project environment.
 */
const MAX_AMOUNT = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIBRARY_URL = 'https://chatgpt.com/library?tab=all';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  const { amount, requestId, mode } = req.body || {};
  if (mode !== 'payment' || !Number.isInteger(amount) || amount < 1 || amount > MAX_AMOUNT ||
      typeof requestId !== 'string' || !UUID.test(requestId)) {
    return res.status(400).json({ error: 'invalid_payment_request' });
  }
  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret) return res.status(503).json({ error: 'payment_not_configured' });

  // Stripe Checkout in payment mode creates a one-time PaymentIntent, not a subscription.
  const form = new URLSearchParams({
    mode: 'payment',
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(amount * 100),
    'line_items[0][price_data][product_data][name]': 'GPT Library Manager — One-time support',
    'line_items[0][quantity]': '1',
    client_reference_id: requestId,
    success_url: LIBRARY_URL,
    cancel_url: LIBRARY_URL
  });
  try {
    const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': `gptlm-onetime-${requestId}`
      },
      body: form.toString(),
      signal: AbortSignal.timeout(12000)
    });
    const session = await response.json();
    let url;
    try { url = new URL(session?.url); } catch {}
    if (!response.ok || session?.mode !== 'payment' || url?.protocol !== 'https:' ||
        url?.hostname !== 'checkout.stripe.com') {
      return res.status(502).json({ error: 'checkout_unavailable' });
    }
    return res.status(200).json({ url: url.href, mode: 'payment' });
  } catch {
    return res.status(502).json({ error: 'checkout_unavailable' });
  }
}
