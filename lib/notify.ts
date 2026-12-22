import { createHmac } from "node:crypto";
import nodemailer, { type Transporter } from "nodemailer";
import { syncAll, targetCalendar } from "./accounts";
import { bookingHosts, findBooking } from "./bookings";
import { all, get, run } from "./db";
import { env } from "./env";
import { formatWhen, type TextKey, translator } from "./i18n";
import { writeCalendar } from "./ics";
import { formatMoney } from "./money";
import { safeRequest } from "./net";
import type { Answer, Booking, User, Webhook } from "./types";

export type Change = "created" | "requested" | "rescheduled" | "cancelled" | "declined" | "reminder" | "link";

let transport: Transporter | undefined;
async function send(message: Parameters<Transporter["sendMail"]>[0], what: string) {
  if (!env.smtpUrl) return;
  transport ??= nodemailer.createTransport(env.smtpUrl);
  try { await transport.sendMail({ from: env.mailFrom, ...message }); } catch (error) { console.error(`Email about ${what} failed:`, error); }
}

const SUBJECTS: Record<Change, TextKey> = {
  created: "subjectCreated", requested: "subjectRequested", rescheduled: "subjectMoved", cancelled: "subjectCancelled",
  declined: "subjectDeclined", reminder: "subjectReminder", link: "subjectLink",
};
const OPENERS: Record<Change, TextKey> = {
  created: "booked", requested: "requested", rescheduled: "moved", cancelled: "cancelled", declined: "mailDeclined", reminder: "mailReminder", link: "mailLink",
};

/** One email covers every date in the list. */
function compose(change: Change, bookings: Booking[], host: User, forHost: boolean) {
  const b = bookings[0]!;
  const locale = forHost ? "en" : b.guest_locale;
  const zone = forHost ? host.timezone : b.guest_timezone;
  const t = translator(locale);
  const over = change === "cancelled" || change === "declined";
  const opener = !forHost ? t(OPENERS[change], { host: host.name })
    : { created: "You have a new booking.", requested: "Someone asked for a time. Accept or decline it in Daymark.", rescheduled: "A booking has moved.", cancelled: "A booking was cancelled.",
        declined: "You declined this request.", reminder: "Your meeting is coming up.", link: "The meeting link is ready." }[change];
  return {
    subject: t(SUBJECTS[change], { title: b.title, name: forHost ? b.guest_name : host.name }),
    text: [
      opener,
      ...(!forHost && change === "requested" ? [t("requestedNote", { host: host.name })] : []),
      "",
      t("withHost", { title: b.title, name: forHost ? `${b.guest_name} (${b.guest_email})` : host.name }),
      ...bookings.map((x) => formatWhen(x.start_at, zone, locale)),
      ...(over
        ? [...(b.cancel_reason ? [t("reasonIs", { reason: b.cancel_reason })] : []), ...(b.payment_status.startsWith("refund") ? [t("refundDue")] : [])]
        : [b.location, ...(b.amount ? [`${t("price")}: ${formatMoney(b.amount, b.currency, locale)}`] : []), ...(JSON.parse(b.answers) as Answer[]).map((a) => `${a.label}: ${a.value}`), "",
           forHost && change === "requested" ? `${env.appUrl}/bookings?view=requests` : t("change", { url: `${env.appUrl}/booking/${b.token}` })]),
    ].filter((line, i, lines) => line || lines[i - 1]).join("\n"),
  };
}

async function sendMail(change: Change, bookings: Booking[], hosts: User[]) {
  const b = bookings[0]!;
  const organiser = hosts.find((h) => h.id === b.user_id) ?? hosts[0]!;
  // Calendar apps accept one meeting per invite, so a series goes out as a plain calendar file instead.
  const method = bookings.length > 1 ? "PUBLISH" : change === "cancelled" ? "CANCEL" : "REQUEST";
  const attach = !["requested", "declined", "reminder"].includes(change) && !(bookings.length > 1 && change === "cancelled");
  const icalEvent = attach ? { method, filename: "invite.ics", content: writeCalendar(bookings, organiser, method) } : undefined;
  const what = `booking ${b.id}`;
  await Promise.all([
    send({ to: { name: b.guest_name, address: b.guest_email }, replyTo: { name: organiser.name, address: organiser.email }, ...compose(change, bookings, organiser, false), icalEvent }, what),
    ...hosts.map((host) => send({
      to: { name: host.name, address: host.email }, replyTo: { name: b.guest_name, address: b.guest_email }, ...compose(change, bookings, host, true),
      // A host with a connected calendar already has the event. A second copy would come from the invite.
      icalEvent: targetCalendar(host.id) ? undefined : icalEvent,
    }, what)),
  ]);
}

// ---------- Webhooks ----------

export const sign = (secret: string, timestamp: number, body: string) => createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
type Delivery = { id: number; webhook_id: number; body: string; attempts: number; next_at: number };
const RETRY = [1, 5, 30, 120, 720].map((m) => m * 60_000);
const sending = new Set<number>();

async function deliver(delivery: Delivery) {
  const hook = get<Webhook>("SELECT * FROM webhooks WHERE id = ?", delivery.webhook_id);
  if (!hook || sending.has(delivery.id)) return;
  sending.add(delivery.id);
  let result: string;
  let ok = false;
  try {
    const timestamp = Math.floor(Date.now() / 1000);
    const { status } = await safeRequest(hook.url, {
      method: "POST", body: delivery.body, maxBytes: 100_000,
      headers: { "Content-Type": "application/json", "X-Daymark-Signature": `t=${timestamp},v1=${sign(hook.secret, timestamp, delivery.body)}` },
    });
    ok = status >= 200 && status < 300;
    result = ok ? `Delivered (${status})` : `Failed (${status})`;
  } catch (error) {
    result = `Failed: ${error instanceof Error ? error.message : "unknown error"}`;
  }
  const wait = RETRY[delivery.attempts];
  if (ok || wait === undefined) run("DELETE FROM deliveries WHERE id = ?", delivery.id);
  else {
    run("UPDATE deliveries SET attempts = attempts + 1, next_at = ? WHERE id = ?", Date.now() + wait, delivery.id);
    result += ", trying again soon";
  }
  run("UPDATE webhooks SET last_result = ? WHERE id = ?", result, hook.id);
  sending.delete(delivery.id);
}
export const deliverDue = () => Promise.all(all<Delivery>("SELECT * FROM deliveries WHERE next_at <= ? LIMIT 50", Date.now()).map(deliver));

async function queueWebhooks(change: Change, bookings: Booking[], hosts: User[]) {
  const hooks = all<Webhook>(`SELECT * FROM webhooks WHERE user_id IN (${hosts.map(() => "?").join(", ")})`, ...hosts.map((h) => h.id));
  const queued = hooks.flatMap((hook) => bookings.map((b) => {
    const body = JSON.stringify({
      event: `booking.${change}`,
      booking: {
        id: b.id, title: b.title, status: b.status, start: new Date(b.start_at).toISOString(), end: new Date(b.end_at).toISOString(),
        location: b.location, answers: JSON.parse(b.answers), cancelReason: b.cancel_reason, seriesId: b.series_id || null,
        payment: b.amount ? { amount: b.amount, currency: b.currency, status: b.payment_status } : null,
        hosts: hosts.map((h) => ({ name: h.name, email: h.email })),
        guest: { name: b.guest_name, email: b.guest_email, timezone: b.guest_timezone },
      },
    });
    const { lastInsertRowid } = run("INSERT INTO deliveries (webhook_id, body, next_at) VALUES (?, ?, ?)", hook.id, body, Date.now());
    return get<Delivery>("SELECT * FROM deliveries WHERE id = ?", lastInsertRowid)!;
  }));
  await Promise.all(queued.map(deliver));
}

// ---------- Everything that follows a change ----------

/**
 * Updates calendars, then tells everyone. The order matters: writing the calendar event is what creates a Meet or Teams link.
 * Never throws, because the booking is already saved.
 */
export async function notify(change: Change, changed: Booking[], alsoSync: string[] = []) {
  try {
    const hosts = bookingHosts(changed[0]!.id);
    if (!hosts.length) return;
    const ids = hosts.map((h) => h.id);
    if (change !== "reminder" && change !== "link") {
      await Promise.all([...new Set([...changed.map((b) => b.slot_key), ...alsoSync])].map((key) => syncAll(key, ids)));
    }
    const bookings = changed.map((b) => findBooking(b.token)!);
    const results = await Promise.allSettled([
      sendMail(change, bookings, hosts),
      ...(change === "reminder" || change === "link" ? [] : [queueWebhooks(change, bookings, hosts)]),
    ]);
    for (const r of results) if (r.status === "rejected") console.error("A notification failed:", r.reason);
  } catch (error) {
    console.error("Following up on a booking failed:", error);
  }
}
