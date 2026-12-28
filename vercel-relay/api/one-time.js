"use strict";

const STRIPE_CHECKOUT_URL = "https://api.stripe.com/v1/checkout/sessions";
const RETURN_URL = "https://chatgpt.com/library?tab=all";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}

module.exports = async function oneTimeCheckout(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "method_not_allowed" });
  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  const { mode, amount, requestId } = body || {};
  if (mode !== "payment" || !Number.isInteger(amount) || amount < 1 || amount > 1000 ||
      typeof requestId !== "string" || !UUID.test(requestId)) {
    return json(res, 400, { error: "invalid_payment_request" });
  }

  // Reuse the restricted Stripe key already configured for the monthly relay.
  const stripeKey = process.env.STRIPE_RESTRICTED_KEY;
  if (!stripeKey) return json(res, 503, { error: "payment_not_configured" });

  const form = new URLSearchParams({
    mode: "payment",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(amount * 100),
    "line_items[0][price_data][product_data][name]": "GPT Library Manager one-time contribution",
    "line_items[0][quantity]": "1",
    client_reference_id: requestId,
    success_url: RETURN_URL,
    cancel_url: RETURN_URL
  });
  try {
    const response = await fetch(STRIPE_CHECKOUT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": `gptlm-onetime-${requestId}`
      },
      body: form.toString(),
      signal: AbortSignal.timeout(12000)
    });
    const session = await response.json();
    let checkout;
    try { checkout = new URL(session?.url); } catch {}
    if (!response.ok || session?.mode !== "payment" || checkout?.protocol !== "https:" ||
        checkout.hostname !== "checkout.stripe.com") {
      return json(res, 502, { error: "checkout_unavailable" });
    }
    return json(res, 200, { mode: "payment", url: checkout.href });
  } catch {
    return json(res, 502, { error: "checkout_unavailable" });
  }
};
