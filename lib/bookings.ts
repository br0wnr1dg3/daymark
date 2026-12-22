import { randomBytes } from "node:crypto";
import { DateTime } from "luxon";
import { accountBusy, videoRoom } from "./accounts";
import { feedBusy } from "./calendars";
import { all, get, run, tx } from "./db";
import { computeSlots, type Interval, type Schedule } from "./slots";
import type { Answer, Booking, DateOverride, EventType, Repeat, ScheduleRow, Team, User, WeeklyHours } from "./types";

const DAY = 86_400_000;

/** An error whose message is safe and useful to show to the person booking. */
export class BookingError extends Error {
  constructor(message: string, readonly code: "slot_taken" | "invalid" | "not_found" | "unavailable" = "invalid", readonly date?: string) { super(message); }
}
const slotTaken = () => new BookingError("That time was just taken. Pick another one.", "slot_taken");
const cantMove = () => new BookingError("This booking can no longer be moved.", "not_found");

export const newToken = () => randomBytes(24).toString("base64url");
export const findUser = (id: number) => get<User>("SELECT * FROM users WHERE id = ?", id);
export const findBooking = (token: string) => get<Booking>("SELECT * FROM bookings WHERE token = ?", token);
export const bookingHosts = (bookingId: number) =>
  all<User>("SELECT u.* FROM users u JOIN booking_hosts h ON h.user_id = u.id WHERE h.booking_id = ? ORDER BY u.name", bookingId);

// ---------- Pages and event types ----------

/** A public page, which belongs to a person or a team. */
export type Page = { kind: "user" | "team"; id: number; slug: string; name: string; bio: string };

export function findPage(slug: string): Page | undefined {
  const user = get<User>("SELECT * FROM users WHERE username = ?", slug);
  if (user) return { kind: "user", id: user.id, slug, name: user.name, bio: user.bio };
  const team = get<Team>("SELECT * FROM teams WHERE slug = ?", slug);
  return team && { kind: "team", id: team.id, slug, name: team.name, bio: team.bio };
}

export type Target = { page: Page; event: EventType; hosts: User[] };

function targetFor(event: EventType): Target | undefined {
  const slug = event.user_id
    ? get<{ slug: string }>("SELECT username AS slug FROM users WHERE id = ?", event.user_id)?.slug
    : get<{ slug: string }>("SELECT slug FROM teams WHERE id = ?", event.team_id)?.slug;
  const page = slug && findPage(slug);
  if (!page) return;
  const hosts = event.user_id
    ? [findUser(event.user_id)!]
    : all<User>("SELECT u.* FROM users u JOIN event_hosts h ON h.user_id = u.id WHERE h.event_type_id = ? ORDER BY u.id", event.id);
  return { page, event, hosts };
}

export function findEvent(pageSlug: string, slug: string): Target | undefined {
  const page = findPage(pageSlug);
  const event = page && get<EventType>(`SELECT * FROM event_types WHERE ${page.kind}_id = ? AND slug = ? AND active = 1`, page.id, slug);
  return event && targetFor(event);
}

// ---------- Availability ----------

export const listSchedules = (userId: number) => all<ScheduleRow>("SELECT * FROM schedules WHERE user_id = ? ORDER BY is_default DESC, name", userId);

/** The chosen schedule if it belongs to the host, otherwise their default one. */
export function getSchedule(host: User, scheduleId: number | null = null): Schedule {
  const row = get<ScheduleRow>("SELECT * FROM schedules WHERE user_id = ? ORDER BY id = ? DESC, is_default DESC LIMIT 1", host.id, scheduleId ?? 0);
  const id = row?.id ?? 0;
  return {
    timezone: host.timezone,
    weekly: all<WeeklyHours>("SELECT weekday, start_min, end_min FROM schedule_hours WHERE schedule_id = ? ORDER BY weekday, start_min", id),
    overrides: all<DateOverride>("SELECT date, start_min, end_min FROM schedule_overrides WHERE schedule_id = ? ORDER BY date, start_min", id),
  };
}

type Busy = Map<number, Interval[]>;

/** Reads every host's calendars. In a round robin, a host whose calendar can't be read is left out. */
async function loadBusy({ event, hosts }: Target, from: number, to: number, fresh: boolean): Promise<Busy> {
  const busy: Busy = new Map();
  const results = await Promise.allSettled(hosts.map(async (host) => {
    const lists = await Promise.all([feedBusy(host.id, from - DAY, to + DAY, host.timezone), accountBusy(host, from - DAY, to + DAY, fresh)]);
    busy.set(host.id, lists.flat());
  }));
  const failed = results.filter((r) => r.status === "rejected");
  for (const f of failed) console.error("Reading a calendar failed:", f.reason instanceof Error ? f.reason.message : f.reason);
  if (failed.length && (event.assignment !== "round_robin" || !busy.size)) {
    throw new BookingError("Couldn't check the calendar. Try again in a few minutes.", "unavailable");
  }
  return busy;
}

/** Maps each open start time to the hosts who could take it. */
function openTimes({ event, hosts }: Target, busy: Busy, from: number, to: number, ignoreId = 0): Map<number, User[]> {
  const ready = hosts.filter((h) => busy.has(h.id));
  const groups = event.assignment === "round_robin" ? ready.map((h) => [h]) : ready.length ? [ready] : [];
  const out = new Map<number, User[]>();
  for (const group of groups) {
    const bookings = all<Booking>(
      `SELECT * FROM bookings WHERE status != 'cancelled' AND id != ? AND start_at < ? AND end_at > ?
       AND id IN (SELECT booking_id FROM booking_hosts WHERE user_id IN (${group.map(() => "?").join(", ")}))`,
      ignoreId, to + 2 * DAY, from - 2 * DAY, ...group.map((h) => h.id));
    const [schedule, ...others] = group.map((h) => getSchedule(h, event.schedule_id));
    const slots = computeSlots({ schedule: schedule!, others, event, bookings, busy: group.flatMap((h) => busy.get(h.id)!), from, to, now: Date.now() });
    for (const slot of slots) out.set(slot, [...(out.get(slot) ?? []), ...group]);
  }
  return out;
}

export async function availableSlots(target: Target, from: number, to: number, ignoreId?: number): Promise<number[]> {
  return [...openTimes(target, await loadBusy(target, from, to, false), from, to, ignoreId).keys()].sort((a, b) => a - b);
}

/** How many places are left at start times where someone has already booked a group event. */
export function seatsLeft(event: EventType, from: number, to: number): Map<number, number> {
  if (event.seats < 2) return new Map();
  const rows = all<{ start_at: number; taken: number }>(
    "SELECT start_at, COUNT(*) AS taken FROM bookings WHERE event_type_id = ? AND status != 'cancelled' AND start_at >= ? AND start_at < ? GROUP BY start_at", event.id, from, to);
  return new Map(rows.map((r) => [r.start_at, event.seats - r.taken]));
}

// ---------- Booking ----------

export type NewBooking = { start: number; name: string; email: string; timezone: string; phone: string; answers: Answer[]; locale: string; times: number };

const STEP: Record<Repeat, (n: number) => object> = { week: (n) => ({ weeks: n }), fortnight: (n) => ({ weeks: 2 * n }), month: (n) => ({ months: n }) };

/** Start times of a series. They keep the same time of day for the host when clocks change. */
export function occurrences(start: number, event: Pick<EventType, "repeat_every" | "repeat_max">, times: number, zone: string): number[] {
  const { repeat_every: every } = event;
  if (!every) return [start];
  const count = Math.min(Math.max(1, times), event.repeat_max);
  return Array.from({ length: count }, (_, n) => DateTime.fromMillis(start, { zone }).plus(STEP[every](n)).toMillis());
}

/** The round-robin host with the fewest recent and upcoming bookings. Ties go to whoever has waited longest. */
function pickHost(event: EventType, candidates: User[]): User {
  const load = (id: number) => get<{ count: number; last: number }>(
    `SELECT COUNT(*) AS count, COALESCE(MAX(b.created_at), 0) AS last FROM bookings b JOIN booking_hosts h ON h.booking_id = b.id
     WHERE h.user_id = ? AND b.event_type_id = ? AND b.status != 'cancelled' AND b.start_at > ?`, id, event.id, Date.now() - 30 * DAY)!;
  return candidates.map((host) => ({ host, ...load(host.id) })).sort((a, b) => a.count - b.count || a.last - b.last || a.host.id - b.host.id)[0]!.host;
}

const span = (event: EventType, start: number) => {
  const end = start + event.duration * 60_000;
  return { end, blockStart: start - event.buffer_before * 60_000, blockEnd: end + event.buffer_after * 60_000 };
};
const slotKey = (event: EventType, start: number, unique: string) => (event.seats > 1 ? `g${event.id}-${start}` : unique);

export async function createBooking(target: Target, input: NewBooking): Promise<Booking[]> {
  const { event, hosts } = target;
  if (!hosts.length) throw new BookingError("This event type has no hosts yet.", "unavailable");
  if (event.location_kind === "phone" && !input.phone) throw new BookingError("Enter the phone number to call.");
  const starts = occurrences(input.start, event, input.times, hosts[0]!.timezone);
  // The network calls happen first. The check and the insert then share one write lock, so two guests can't both win.
  const busy = await loadBusy(target, input.start, starts.at(-1)! + DAY, true);
  return tx(() => {
    let free: User[] | undefined;
    for (const [n, start] of starts.entries()) {
      // Later dates in a series may fall beyond the usual booking window.
      const rules = n ? { ...event, max_days: 3650 } : event;
      const open = openTimes({ ...target, event: rules }, busy, start, start + 1).get(start) ?? [];
      free = free ? free.filter((h) => open.some((o) => o.id === h.id)) : open;
      if (!free.length) {
        if (!n) throw slotTaken();
        const date = DateTime.fromMillis(start, { zone: input.timezone, locale: input.locale }).toLocaleString(DateTime.DATE_FULL);
        throw new BookingError(`${date} isn't free. Pick another time or fewer dates.`, "slot_taken", date);
      }
    }
    const taking = event.assignment === "round_robin" ? [pickHost(event, free!)] : free!;
    const series = starts.length > 1 ? newToken() : "";
    const conference = event.location_kind === "google_meet" || event.location_kind === "teams" ? event.location_kind : "";
    const status = event.price > 0 ? "awaiting_payment" : event.approval ? "pending" : "confirmed";
    const now = Date.now();
    return starts.map((start) => {
      const { end, blockStart, blockEnd } = span(event, start);
      const key = slotKey(event, start, `b${newToken()}`);
      const meeting = get<Booking>("SELECT * FROM bookings WHERE slot_key = ? AND status != 'cancelled' LIMIT 1", key);
      const location = meeting && event.location_kind !== "phone" ? meeting.location
        : { video: videoRoom, google_meet: () => "", teams: () => "", phone: () => `Phone: ${input.phone}`, link: () => event.location_value, place: () => event.location_value }[event.location_kind]();
      const { lastInsertRowid } = run(
        `INSERT INTO bookings (token, user_id, event_type_id, slot_key, series_id, title, start_at, end_at, block_start, block_end,
          guest_name, guest_email, guest_timezone, guest_locale, location, conference, answers, status, created_at, placed_at, amount, currency, payee_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        newToken(), taking[0]!.id, event.id, key, series, event.title, start, end, blockStart, blockEnd,
        input.name, input.email, input.timezone, input.locale, location, conference, JSON.stringify(input.answers), status, now, now,
        event.price, event.price ? event.currency : "", event.price ? event.payee_id : null);
      for (const host of taking) run("INSERT INTO booking_hosts (booking_id, user_id) VALUES (?, ?)", lastInsertRowid, host.id);
      return get<Booking>("SELECT * FROM bookings WHERE id = ?", lastInsertRowid)!;
    });
  });
}

/** The event type and hosts to use when moving a booking, or undefined if it can no longer be moved. */
export function reschedulable(booking: Booking): Target | undefined {
  if ((booking.status !== "confirmed" && booking.status !== "pending") || booking.start_at <= Date.now() || !booking.event_type_id) return;
  const event = get<EventType>("SELECT * FROM event_types WHERE id = ? AND active = 1", booking.event_type_id);
  const target = event && targetFor(event);
  const hosts = bookingHosts(booking.id);
  return target && hosts.length ? { ...target, hosts } : undefined;
}

export type Moved = { before: Booking; after: Booking };

export async function rescheduleBooking(token: string, start: number, byHost = false): Promise<Moved> {
  const before = findBooking(token);
  const target = before && reschedulable(before);
  if (!before || !target) throw cantMove();
  const { event } = target;
  const { end, blockStart, blockEnd } = span(event, start);
  const busy = await loadBusy(target, start, end, true);
  return tx(() => {
    if (!openTimes(target, busy, start, start + 1, before.id).has(start)) throw slotTaken();
    const key = slotKey(event, start, before.slot_key.startsWith("g") ? `b${newToken()}` : before.slot_key);
    const meeting = event.seats > 1 && get<Booking>("SELECT * FROM bookings WHERE slot_key = ? AND id != ? AND status != 'cancelled' LIMIT 1", key, before.id);
    // A guest leaving a group for another time needs that time's link, not the old one.
    const location = meeting && event.location_kind !== "phone" ? meeting.location
      : event.seats > 1 && before.conference ? "" : event.seats > 1 && event.location_kind === "video" ? videoRoom() : before.location;
    const status = event.approval && !byHost ? "pending" : before.status;
    const { changes } = run(
      `UPDATE bookings SET start_at = ?, end_at = ?, block_start = ?, block_end = ?, slot_key = ?, location = ?, status = ?, placed_at = ?, sequence = sequence + 1
       WHERE id = ? AND sequence = ? AND status = ?`,
      start, end, blockStart, blockEnd, key, location, status, Date.now(), before.id, before.sequence, before.status);
    if (!changes) throw cantMove();
    run("DELETE FROM reminders_sent WHERE booking_id = ?", before.id);
    return { before, after: findBooking(token)! };
  });
}

/** Cancels a booking, or with wholeSeries every later date in its series too. A paid one becomes due a refund if the rules say so. */
export function cancelBooking(token: string, reason: string, { wholeSeries = false, byHost = false } = {}): Booking[] {
  return tx(() => {
    const booking = findBooking(token);
    if (!booking) throw new BookingError("Booking not found.", "not_found");
    const list = wholeSeries && booking.series_id
      ? all<Booking>("SELECT * FROM bookings WHERE series_id = ? AND start_at >= ? AND status != 'cancelled' ORDER BY start_at", booking.series_id, booking.start_at)
      : [booking];
    const cancelled = list.filter((b) => {
      const refund = b.payment_status === "paid" &&
        (byHost || (get<EventType>("SELECT * FROM event_types WHERE id = ?", b.event_type_id)?.refund_on_cancel ?? 1) === 1);
      return run(
        `UPDATE bookings SET status = 'cancelled', cancel_reason = ?, sequence = sequence + 1, payment_status = ?
         WHERE id = ? AND status IN ('confirmed', 'pending') AND start_at > ?`,
        reason, refund ? "refund_due" : b.payment_status, b.id, Date.now()).changes;
    });
    if (!cancelled.length) throw new BookingError("This booking can no longer be cancelled.", "not_found");
    return cancelled.map((b) => findBooking(b.token)!);
  });
}

/** Pending requests with the same series are answered together. */
export function answerRequest(userId: number, bookingId: number, approve: boolean, reason = ""): Booking[] {
  return tx(() => {
    const booking = get<Booking>(
      "SELECT b.* FROM bookings b JOIN booking_hosts h ON h.booking_id = b.id WHERE b.id = ? AND h.user_id = ? AND b.status = 'pending'", bookingId, userId);
    if (!booking) throw new BookingError("This request has already been answered.", "not_found");
    const list = booking.series_id ? all<Booking>("SELECT * FROM bookings WHERE series_id = ? AND status = 'pending' ORDER BY start_at", booking.series_id) : [booking];
    for (const b of list) {
      run("UPDATE bookings SET status = ?, cancel_reason = ?, sequence = sequence + 1 WHERE id = ?", approve ? "confirmed" : "cancelled", reason, b.id);
    }
    return list.map((b) => findBooking(b.token)!);
  });
}
