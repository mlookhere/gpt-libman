# One-time Stripe Checkout endpoint — deployment required

`api/one-time.mjs` is an **isolated companion** to the existing `gptlm-stripe-relay` Vercel `api/checkout` endpoint. Do not replace the existing checkout handler: that route serves monthly/custom checkout. Keep the Stripe secret on the server only, never in the extension.

Deploy the endpoint to the *same* Vercel project as `https://gptlm-stripe-relay.vercel.app`, with Node.js runtime, after verifying this is the intended GPT Library Manager Stripe merchant. The Vercel environment must have `STRIPE_SECRET_KEY` for that merchant. Configure Vercel firewall/rate-limiting because this route is publicly callable (and restrict CORS to the known extension ID in a fixed Chrome Web Store release if desired). An unpacked extension's ID varies, hence this template uses public CORS and no cookies; no secret is returned to the browser.

Request: `POST /api/one-time` JSON `{ "mode":"payment", "amount":10, "requestId":"<UUID>" }`. Response on success: `{ "mode":"payment", "url":"https://checkout.stripe.com/..." }`. The extension **will not open** checkout unless mode is exactly `payment` and host is exactly `checkout.stripe.com`. `404`, `503`, legacy response shapes and a returned subscription mode produce a visible failure rather than a recurring charge.

Use Stripe test mode and a test card to check a $5 fixed amount, a custom amount, cancellation, and a complete payment before enabling production. No entitlement is unlocked by this donation flow. Add a `checkout.session.completed` webhook only if future receipt or entitlement logic requires it; never infer successful payment from merely opening a checkout tab.

The endpoint has no npm dependencies (Node built-in `fetch`, `URLSearchParams`, `AbortSignal.timeout`), uses Stripe Checkout Session `mode=payment`, server-calculated cents, a UUID-derived Stripe idempotency key, amount validation, no-store headers, and an existing ChatGPT Library return URL. Stripe API documentation: https://docs.stripe.com/api/checkout/sessions/create
