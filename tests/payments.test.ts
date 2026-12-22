import Stripe from "stripe";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cancelBooking, createBooking, findBooking, findEvent } from "@/lib/bookings";
import { run } from "@/lib/db";
import { runJobs } from "@/lib/jobs";
import { fromMinor, toMinor } from "@/lib/money";
import { handleStripeEvent, refund, settle, startCheckout } from "@/lib/payments";
import { encrypt } from "@/lib/secrets";
import { addEvent, addUser, type Call, fakeFetch, reset } from "./helpers";

const guest = { name: "Grace", email: "grace@example.com", timezone: "UTC", phone: "", answers: [], locale: "en", times: 1 };
let session: { id: string; url: string; status: string; payment_status: string; payment_intent: unknown };
let calls: Call[];
const refunds = () => calls.filter((c) => c.url.pathname === "/v1/refunds");
const book = async () => {
  const [b] = await createBooking(findEvent("ada", "paid")!, { ...guest, start: Math.ceil(Date.now() / 1_800_000 + 4) * 1_800_000 });
  await startCheckout(b!);
  return findBooking(b!.token)!;
};
const deliver = (type: string, secret = "whsec_test") => {
  const body = JSON.stringify({ id: "evt_1", object: "event", type, data: { object: { id: session.id } } });
  return handleStripeEvent(1, body, Stripe.webhooks.generateTestHeaderString({ payload: body, secret }));
};

beforeEach(() => {
  reset();
  addUser(1, "ada");
  addEvent({ user_id: 1, slug: "paid", price: 5000, currency: "eur", payee_id: 1 });
  run("INSERT INTO stripe_accounts VALUES (1, ?, ?)", encrypt("rk_test_x"), encrypt("whsec_test"));
  session = { id: "cs_1", url: "https://checkout.stripe.com/x", status: "open", payment_status: "unpaid", payment_intent: null };
  calls = fakeFetch(({ url }) => (url.pathname === "/v1/refunds" ? { json: { id: "re_1" } } : { json: session }));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("holds the time, then confirms only on a genuine, paid Stripe event", async () => {
  const b = await book();
  expect(b).toMatchObject({ status: "awaiting_payment", amount: 5000, checkout_url: session.url });
  const sent = new URLSearchParams(calls[0]!.body);
  expect(sent.get("line_items[0][price_data][unit_amount]")).toBe("5000");
  expect([...sent.keys()].some((k) => k.startsWith("payment_method_types"))).toBe(false);

  session = { ...session, status: "complete", payment_status: "paid", payment_intent: { id: "pi_1", status: "succeeded" } };
  await expect(deliver("checkout.session.completed", "whsec_forged")).rejects.toThrow();
  expect(findBooking(b.token)!.status).toBe("awaiting_payment");
  await deliver("checkout.session.completed");
  expect(findBooking(b.token)).toMatchObject({ status: "confirmed", payment_status: "paid" });
});

it("keeps holding while a slow payment clears, and frees the time if it fails", async () => {
  const b = await book();
  session = { ...session, status: "complete", payment_intent: { id: "pi_1", status: "processing" } };
  await deliver("checkout.session.completed");
  expect(findBooking(b.token)!.status).toBe("awaiting_payment");
  session.payment_intent = { id: "pi_1", status: "requires_payment_method" };
  await deliver("checkout.session.async_payment_failed");
  expect(findBooking(b.token)!.status).toBe("cancelled");
});

it("catches up in the background when the webhook never arrives", async () => {
  const b = await book();
  run("UPDATE bookings SET created_at = created_at - 600000");
  session = { ...session, status: "complete", payment_status: "paid", payment_intent: { id: "pi_1", status: "succeeded" } };
  await runJobs();
  expect(findBooking(b.token)!.status).toBe("confirmed");
});

it("refunds by the event's rules, always when the host cancels, and once", async () => {
  const pay = async () => {
    const b = await book();
    session = { ...session, status: "complete", payment_status: "paid", payment_intent: "pi_1" };
    await settle(b.token);
    return b;
  };
  run("UPDATE event_types SET refund_on_cancel = 0");
  const kept = await pay();
  cancelBooking(kept.token, "");
  expect(findBooking(kept.token)!.payment_status).toBe("paid");

  const returned = await pay();
  cancelBooking(returned.token, "", { byHost: true });
  await refund(returned.token);
  await refund(returned.token);
  expect(findBooking(returned.token)!.payment_status).toBe("refunded");
  expect(refunds()).toHaveLength(1);
});

it("converts amounts in currencies with and without decimals", () => {
  expect(toMinor(19.99, "usd")).toBe(1999);
  expect(toMinor(500, "jpy")).toBe(500);
  expect(fromMinor(1999, "usd")).toBe(19.99);
});
