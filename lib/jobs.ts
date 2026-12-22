import { dueSyncs, syncAll } from "./accounts";
import { bookingHosts, findBooking } from "./bookings";
import { all, run } from "./db";
import { deliverDue, notify } from "./notify";
import { refund, settle } from "./payments";
import type { Booking } from "./types";

const MIN = 60_000;

/** Handles each item even if an earlier one fails. */
async function each<T>(items: T[], action: (item: T) => Promise<unknown>) {
  for (const item of items) {
    try { await action(item); } catch (error) { console.error("A background task failed:", error instanceof Error ? error.message : error); }
  }
}

/** Sends reminders that have come due. After downtime only the most urgent one goes out. */
export async function sendReminders(now = Date.now()) {
  const upcoming = all<Booking & { reminders: string }>(
    "SELECT b.*, e.reminders FROM bookings b JOIN event_types e ON e.id = b.event_type_id WHERE b.status = 'confirmed' AND b.start_at > ? AND b.start_at < ?",
    now, now + 8 * 1440 * MIN);
  const sent = new Set(all<{ booking_id: number; minutes: number }>("SELECT * FROM reminders_sent").map((r) => `${r.booking_id}:${r.minutes}`));
  for (const b of upcoming) {
    const due = (JSON.parse(b.reminders) as number[]).filter((m) => {
      const at = b.start_at - m * MIN;
      // Skip reminders whose moment had already passed when the guest booked.
      return at <= now && b.placed_at < at && !sent.has(`${b.id}:${m}`);
    });
    if (!due.length) continue;
    // Recorded before sending: a missed reminder is better than the same one every minute.
    for (const m of due) run("INSERT OR IGNORE INTO reminders_sent VALUES (?, ?)", b.id, m);
    await notify("reminder", [b]);
  }
}

/** Unanswered requests lapse once their time comes, so they stop holding it. */
const lapseRequests = async () => {
  for (const b of all<Booking>("SELECT * FROM bookings WHERE status = 'pending' AND start_at <= ?", Date.now())) {
    if (run("UPDATE bookings SET status = 'cancelled' WHERE id = ? AND status = 'pending'", b.id).changes) await notify("declined", [b]);
  }
};

const settlePayments = async () => {
  await each(all<Booking>("SELECT * FROM bookings WHERE status = 'awaiting_payment' AND checkout_session != '' AND created_at < ?", Date.now() - 5 * MIN), (b) => settle(b.token));
  // A crash between holding the time and opening the checkout leaves a hold nobody can pay for.
  run("UPDATE bookings SET status = 'cancelled' WHERE status = 'awaiting_payment' AND checkout_session = '' AND created_at < ?", Date.now() - 5 * MIN);
};
const refundDue = () => each(all<Booking>("SELECT * FROM bookings WHERE payment_status = 'refund_due'"), (b) => refund(b.token));

export async function retrySyncs() {
  for (const { slot_key, user_id } of dueSyncs()) {
    const waiting = all<Booking>("SELECT * FROM bookings WHERE slot_key = ? AND status = 'confirmed' AND conference != '' AND location = ''", slot_key);
    await syncAll(slot_key, waiting[0] ? bookingHosts(waiting[0].id).map((h) => h.id) : [user_id]);
    for (const b of waiting) if (findBooking(b.token)?.location) await notify("link", [b]);
  }
}

const jobs = { settlePayments, refundDue, retrySyncs, deliverDue, lapseRequests, sendReminders: () => sendReminders() };
const active = new Set<string>();

/** Runs everything that is due. One failing or slow job doesn't hold up the others. */
export const runJobs = () => Promise.all(Object.entries(jobs).map(async ([name, job]) => {
  if (active.has(name)) return;
  active.add(name);
  try { await job(); } catch (error) { console.error(`Background job ${name} failed:`, error instanceof Error ? error.message : error); } finally { active.delete(name); }
}));

export function startJobs() {
  const store = globalThis as unknown as { __daymarkJobs?: NodeJS.Timeout };
  clearInterval(store.__daymarkJobs);
  store.__daymarkJobs = setInterval(() => void runJobs(), MIN);
  store.__daymarkJobs.unref();
}
