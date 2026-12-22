import { DateTime } from "luxon";
import type { Booking, DateOverride, EventType, WeeklyHours } from "./types";

const MIN = 60_000;

export type Interval = { start: number; end: number };
export type Schedule = { timezone: string; weekly: WeeklyHours[]; overrides: DateOverride[] };

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && bStart < aEnd;

export function mergeIntervals(intervals: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const next of [...intervals].sort((a, b) => a.start - b.start)) {
    const last = out.at(-1);
    if (last && next.start <= last.end) last.end = Math.max(last.end, next.end);
    else out.push({ ...next });
  }
  return out;
}

/** Open hours for one calendar day in the host's zone, as UTC intervals. An override replaces the weekly hours. */
export function openHours(schedule: Schedule, day: DateTime): Interval[] {
  const overrides = schedule.overrides.filter((o) => o.date === day.toISODate());
  const hours = overrides.length ? overrides : schedule.weekly.filter((w) => w.weekday === day.weekday);
  // Build from wall-clock time, not by adding minutes, so 9:00 is still 9:00 on days when clocks change.
  const at = (minutes: number) =>
    (minutes === 1440 ? day.plus({ days: 1 }).startOf("day") : day.set({ hour: Math.floor(minutes / 60), minute: minutes % 60 })).toMillis();
  return mergeIntervals(
    hours.flatMap((h) => (h.start_min === null || h.end_min === null ? [] : [{ start: at(h.start_min), end: at(h.end_min) }])),
  );
}

/** The parts of time covered by both lists. */
export function intersect(a: Interval[], b: Interval[]): Interval[] {
  return a.flatMap((x) => b.flatMap((y) => {
    const start = Math.max(x.start, y.start);
    const end = Math.min(x.end, y.end);
    return start < end ? [{ start, end }] : [];
  }));
}

function hoursBetween(schedule: Schedule, from: number, to: number): Interval[] {
  const out: Interval[] = [];
  let day = DateTime.fromMillis(from, { zone: schedule.timezone }).startOf("day").minus({ days: 1 });
  for (; day.toMillis() < to + 86_400_000; day = day.plus({ days: 1 })) out.push(...openHours(schedule, day));
  return mergeIntervals(out);
}

export type SlotInput = {
  schedule: Schedule;
  /** Everyone else who has to be there. Times are open only when all of them are. */
  others?: Schedule[];
  event: Pick<EventType, "id" | "duration" | "slot_step" | "buffer_before" | "buffer_after" | "min_notice" | "max_days" | "daily_limit" | "seats">;
  /** The hosts' bookings across all event types, except cancelled ones. */
  bookings: Pick<Booking, "event_type_id" | "start_at" | "end_at" | "block_start" | "block_end">[];
  /** Busy time from connected calendars. */
  busy: Interval[];
  from: number;
  to: number;
  now: number;
};

/** Every bookable start time in [from, to), in ascending order. Pure: no clock, database or network. */
export function computeSlots({ schedule, others = [], event, bookings, busy, from, to, now }: SlotInput): number[] {
  const zone = schedule.timezone;
  const earliest = Math.max(from, now + event.min_notice * MIN);
  const latest = Math.min(to, DateTime.fromMillis(now, { zone }).plus({ days: event.max_days }).endOf("day").toMillis() + 1);
  if (earliest >= latest) return [];

  // Guests who share a start time of this event type are in the same meeting.
  const meetings = new Map<number, number>();
  for (const b of bookings) if (b.event_type_id === event.id) meetings.set(b.start_at, (meetings.get(b.start_at) ?? 0) + 1);
  const perDay = new Map<string, number>();
  for (const start of meetings.keys()) {
    const key = DateTime.fromMillis(start, { zone }).toISODate()!;
    perDay.set(key, (perDay.get(key) ?? 0) + 1);
  }
  const shared = others.map((other) => hoursBetween(other, earliest, latest));

  const slots: number[] = [];
  const length = event.duration * MIN;
  for (let day = DateTime.fromMillis(earliest, { zone }).startOf("day"); day.toMillis() < latest; day = day.plus({ days: 1 })) {
    const full = event.daily_limit > 0 && (perDay.get(day.toISODate()!) ?? 0) >= event.daily_limit;
    for (const open of shared.reduce(intersect, openHours(schedule, day))) {
      for (let start = open.start; start + length <= open.end; start += event.slot_step * MIN) {
        if (start < earliest || start >= latest) continue;
        const end = start + length;
        const blockStart = start - event.buffer_before * MIN;
        const blockEnd = end + event.buffer_after * MIN;
        // Each meeting must stay clear of the other's buffer, but two buffers may share the same gap.
        const guests = meetings.get(start) ?? 0;
        const joinable = guests > 0 && guests < event.seats;
        if (full && !joinable) continue;
        const booked = bookings.some(
          (b) =>
            !(joinable && b.event_type_id === event.id && b.start_at === start) &&
            (overlaps(start, end, b.block_start, b.block_end) || overlaps(blockStart, blockEnd, b.start_at, b.end_at)),
        );
        if (booked || busy.some((b) => overlaps(blockStart, blockEnd, b.start, b.end))) continue;
        slots.push(start);
      }
    }
  }
  return slots;
}
