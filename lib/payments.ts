import Stripe from "stripe";
import { get, run } from "./db";
import { env } from "./env";
import { findBooking } from "./bookings";
import { notify } from "./notify";
import { decrypt } from "./secrets";
import type { Booking } from "./types";

type Keys = { user_id: number; api_key: string; webhook_secret: string };
const keysFor = (userId: number | null) => (userId ? get<Keys>("SELECT * FROM stripe_accounts WHERE user_id = ?", userId) : undefined);
export const takesPayments = (userId: number) => Boolean(keysFor(userId));

const connect = (apiKey: string) => new Stripe(apiKey, { httpClient: Stripe.createFetchHttpClient(), timeout: 15_000 });
function clientFor(userId: number | null) {
  const keys = keysFor(userId);
  if (!keys) throw new Error("Stripe isn't connected.");
  return connect(decrypt(keys.api_key));
}

/** Throws if the key is wrong or lacks permission to read checkout sessions. */
export const checkKey = (apiKey: string) => connect(apiKey).checkout.sessions.list({ limit: 1 });

/** Starts Stripe Checkout for a booking that is holding its time. */
export async function startCheckout(booking: Booking): Promise<string> {
  const page = `${env.appUrl}/booking/${booking.token}`;
  const session = await clientFor(booking.payee_id).checkout.sessions.create({
    mode: "payment",
    line_items: [{ quantity: 1, price_data: { currency: booking.currency, unit_amount: booking.amount, product_data: { name: booking.title } } }],
    customer_email: booking.guest_email,
    client_reference_id: String(booking.id),
    success_url: page,
    cancel_url: page,
    // Stripe's shortest allowed expiry is 30 minutes. The extra minute covers clock differences.
    expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
    integration_identifier: "daymark_kqvhzwtr",
  }, { idempotencyKey: `checkout-${booking.token}` });
  run("UPDATE bookings SET checkout_session = ?, checkout_url = ? WHERE id = ?", session.id, session.url ?? "", booking.id);
  return session.url!;
}

/** Drops a hold whose checkout could not be started. */
export const releaseHold = (id: number) => run("UPDATE bookings SET status = 'cancelled' WHERE id = ? AND status = 'awaiting_payment'", id);

/**
 * Brings a held booking in line with its Stripe session. The webhook, the booking page and the background jobs all call this,
 * in any order and any number of times: only the call that changes the row sends the emails.
 */
export async function settle(token: string): Promise<void> {
  const booking = findBooking(token);
  if (booking?.status !== "awaiting_payment" || !booking.checkout_session) return;
  const session = await clientFor(booking.payee_id).checkout.sessions.retrieve(booking.checkout_session, { expand: ["payment_intent"] });

  if (session.status === "complete" && session.payment_status !== "unpaid") {
    // Slow payment methods can settle after the meeting was due. Give that money back.
    const late = booking.start_at <= Date.now();
    const { changes } = run("UPDATE bookings SET status = ?, payment_status = ? WHERE id = ? AND status = 'awaiting_payment'",
      late ? "cancelled" : "confirmed", late ? "refund_due" : "paid", booking.id);
    if (changes) await (late ? refund(token) : notify("created", [findBooking(token)!]));
    return;
  }
  const intent = typeof session.payment_intent === "object" ? session.payment_intent : null;
  const failed = session.status === "complete" && (intent?.status === "requires_payment_method" || intent?.status === "canceled");
  // Free the time only once Stripe says nobody can pay for it any more.
  if (session.status === "expired" || failed) releaseHold(booking.id);
  // Paid by a method that takes days to clear. The checkout can't be reopened, so drop its link.
  else if (session.status === "complete") run("UPDATE bookings SET checkout_url = '' WHERE id = ?", booking.id);
}

/** Lets a guest give up a held time straight away. */
export async function abandonCheckout(booking: Booking): Promise<void> {
  try {
    await clientFor(booking.payee_id).checkout.sessions.expire(booking.checkout_session);
  } catch { /* Already paid or expired. Settling below finds out which. */ }
  await settle(booking.token);
}

export async function refund(token: string): Promise<void> {
  const booking = findBooking(token);
  if (booking?.payment_status !== "refund_due") return;
  const stripe = clientFor(booking.payee_id);
  const session = await stripe.checkout.sessions.retrieve(booking.checkout_session);
  const intent = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!intent) throw new Error(`Booking ${booking.id} has no payment to refund.`);
  try {
    await stripe.refunds.create({ payment_intent: intent }, { idempotencyKey: `refund-${booking.token}` });
  } catch (error) {
    // The host may have refunded it from their Stripe dashboard.
    if (!(error instanceof Stripe.errors.StripeError && error.code === "charge_already_refunded")) throw error;
  }
  run("UPDATE bookings SET payment_status = 'refunded' WHERE id = ?", booking.id);
}

/** Checks the signature of a Stripe event, then settles the booking it is about. */
export async function handleStripeEvent(userId: number, body: string, signature: string): Promise<void> {
  const keys = keysFor(userId);
  if (!keys) throw new Error("Stripe isn't connected.");
  const event = await connect(decrypt(keys.api_key)).webhooks.constructEventAsync(body, signature, decrypt(keys.webhook_secret));
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.async_payment_failed":
    case "checkout.session.expired": {
      const booking = get<Booking>("SELECT * FROM bookings WHERE checkout_session = ? AND payee_id = ?", event.data.object.id, userId);
      if (booking) await settle(booking.token);
    }
  }
}
