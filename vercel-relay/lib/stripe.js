import Stripe from "stripe";
import { getStripeApiKey } from "./env.js";

export const STRIPE_API_VERSION = "2026-07-29.dahlia";

let client;

export function getStripe() {
  const apiKey = getStripeApiKey();

  client ??= new Stripe(apiKey, {
    apiVersion: STRIPE_API_VERSION,
    appInfo: {
      name: "GPT Library Manager Support Relay",
      version: "2.3.0"
    }
  });

  return client;
}
