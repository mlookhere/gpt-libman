"use strict";

const STRIPE_API = "https://api.stripe.com/v1/checkout/sessions";
const CUSTOM_UNIT_PRICE = "price_1U4ze8JlFQM8Iy5tJkqVGwtq";
const RETURN_URL = "https://chatgpt.com/library?show_all_file_types=true";
const MIN_AMOUNT = 1;
const MAX_AMOUNT = 1000;

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed" });
  }

  const stripeKey = process.env.STRIPE_RESTRICTED_KEY;
  if (!stripeKey) {
    return sendJson(res, 500, { error: "Checkout is not configured." });
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }

  const amount = Number(body?.amount);
  if (!Number.isInteger(amount) || amount < MIN_AMOUNT || amount > MAX_AMOUNT) {
    return sendJson(res, 400, {
      error: `Amount must be a whole dollar between $${MIN_AMOUNT} and $${MAX_AMOUNT}.`
    });
  }

  const requestId = typeof body?.requestId === "string" && body.requestId
    ? body.requestId
    : crypto.randomUUID();

  const params = new URLSearchParams();
  params.set("mode", "subscription");
  params.set("line_items[0][price]", CUSTOM_UNIT_PRICE);
  params.set("line_items[0][quantity]", String(amount));
  params.set("success_url", RETURN_URL);
  params.set("cancel_url", RETURN_URL);

  let stripeResponse;
  let stripeBody;
  try {
    stripeResponse = await fetch(STRIPE_API, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": `gptlm-support-${requestId}`
      },
      body: params.toString()
    });
    stripeBody = await stripeResponse.json();
  } catch (error) {
    console.error("[GPTLM Support] Stripe network error", error);
    return sendJson(res, 502, { error: "Could not reach Stripe." });
  }

  if (!stripeResponse.ok || typeof stripeBody?.url !== "string") {
    console.error(
      "[GPTLM Support] Stripe checkout error",
      stripeResponse.status,
      stripeBody?.error?.type,
      stripeBody?.error?.code,
      stripeBody?.error?.message
    );
    return sendJson(res, stripeResponse.status >= 400 && stripeResponse.status < 500 ? 400 : 502, {
      error: stripeBody?.error?.message || "Stripe could not create checkout."
    });
  }

  return sendJson(res, 200, { url: stripeBody.url });
};
