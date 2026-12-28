import { getStripe } from "../lib/stripe.js";

const TRACKED_EVENTS = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "invoice.paid",
  "invoice.payment_failed",
  "customer.subscription.deleted"
]);

export async function POST(request) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const signature = request.headers.get("stripe-signature");
  if (!webhookSecret || !signature) {
    return new Response("Webhook is not configured.", { status: 500 });
  }

  const payload = await request.text();
  let event;
  try {
    event = getStripe().webhooks.constructEvent(payload, signature, webhookSecret);
  } catch (error) {
    console.warn("[GPTLM Support] Invalid Stripe webhook signature", {
      message: error instanceof Error ? error.message : String(error)
    });
    return new Response("Invalid signature.", { status: 400 });
  }

  if (TRACKED_EVENTS.has(event.type)) {
    const object = event.data.object;
    console.info("[GPTLM Support] Stripe event", {
      eventId: event.id,
      type: event.type,
      objectId: object?.id,
      paymentStatus: object?.payment_status,
      status: object?.status,
      cadence: object?.metadata?.cadence,
      amountUsd: object?.metadata?.support_amount_usd
    });
  }

  return Response.json({ received: true });
}
