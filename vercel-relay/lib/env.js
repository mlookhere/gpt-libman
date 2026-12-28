export function getStripeApiKey() {
  const apiKey = process.env.STRIPE_RESTRICTED_KEY;
  if (!apiKey) throw new Error("Checkout is not configured.");
  return apiKey;
}
