import type ICAL from "ical.js";
import { all, run } from "./db";
import { busyTimes, parseCalendar } from "./ics";
import { safeRequest } from "./net";
import type { Interval } from "./slots";
import type { Calendar } from "./types";

const FRESH_MS = 5 * 60_000;
const parsed = new Map<number, { at: number; root: ICAL.Component }>();
const inFlight = new Map<number, Promise<Calendar>>();

export async function fetchCalendar(url: string): Promise<string> {
  const { status, body } = await safeRequest(url.trim().replace(/^webcal:\/\//i, "https://"));
  if (status !== 200) throw new Error(`The calendar server answered with status ${status}.`);
  parseCalendar(body);
  return body;
}

/** On failure the last good copy stays in use, so an outage never makes a busy host look free. */
async function refresh(calendar: Calendar): Promise<Calendar> {
  try {
    const body = await fetchCalendar(calendar.url);
    const fetched_at = Date.now();
    run("UPDATE calendars SET body = ?, fetched_at = ?, error = '' WHERE id = ?", body, fetched_at, calendar.id);
    return { ...calendar, body, fetched_at, error: "" };
  } catch (error) {
    run("UPDATE calendars SET error = ? WHERE id = ?", error instanceof Error ? error.message : "Could not refresh.", calendar.id);
    return calendar;
  }
}

/** Busy time from calendars connected by iCal link. */
export async function feedBusy(userId: number, from: number, to: number, hostZone: string): Promise<Interval[]> {
  const calendars = all<Calendar>("SELECT * FROM calendars WHERE user_id = ?", userId);
  const lists = await Promise.all(
    calendars.map(async (stored) => {
      let calendar = stored;
      if (Date.now() - stored.fetched_at > FRESH_MS) {
        const pending = inFlight.get(stored.id) ?? refresh(stored).finally(() => inFlight.delete(stored.id));
        inFlight.set(stored.id, pending);
        calendar = await pending;
      }
      let entry = parsed.get(calendar.id);
      if (entry?.at !== calendar.fetched_at) {
        entry = { at: calendar.fetched_at, root: parseCalendar(calendar.body) };
        parsed.set(calendar.id, entry);
      }
      return busyTimes(entry.root, from, to, hostZone, userId);
    }),
  );
  return lists.flat();
}
