# GPT Library Manager Stripe relay

Vercel server-side relay for GPT Library Manager's custom monthly support amount.

## Stripe account

This relay must use the GPT Library Manager Stripe account. Do not reuse the True Quality Stripe restricted key.

GPT Library Manager live custom unit Price:

`price_1U4ze8JlFQM8Iy5tJkqVGwtq`

The Price is `$1/month`; the relay sets Checkout quantity equal to the whole-dollar amount selected in the extension. For example, quantity `17` creates a `$17/month` subscription.

## Required Vercel environment variable

`STRIPE_RESTRICTED_KEY`

Create a fresh live restricted key while the GPT Library Manager Stripe account is selected. Grant only Checkout Sessions write access, then store the key as a Sensitive production environment variable in Vercel. Never commit or paste the key into the extension repository.

The relay accepts whole-dollar amounts from `$1` through `$1,000`, creates a Stripe-hosted subscription Checkout Session, and returns only the hosted Checkout URL to the extension.

Expected endpoint after deployment:

`https://gptlm-stripe-relay.vercel.app/api/checkout`
