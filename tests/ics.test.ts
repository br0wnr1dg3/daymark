import { expect, it } from "vitest";
import { busyTimes, parseCalendar, writeCalendar } from "@/lib/ics";
import type { Booking } from "@/lib/types";

const wrap = (...events: string[]) => parseCalendar(["BEGIN:VCALENDAR", "VERSION:2.0", ...events, "END:VCALENDAR"].join("\r\n"));
const ev = (...lines: string[]) => ["BEGIN:VEVENT", "UID:a", ...lines, "END:VEVENT"].join("\r\n");
const busy = (root: ReturnType<typeof wrap>, from = "2026-06-01T00:00Z", to = "2026-06-30T00:00Z", userId = 1) =>
  busyTimes(root, Date.parse(from), Date.parse(to), "Europe/London", userId).map((b) => new Date(b.start).toISOString().slice(0, 16));

it("reads UTC, named-zone, floating and all-day times", () => {
  expect(busy(wrap(ev("DTSTART:20260601T090000Z", "DTEND:20260601T100000Z")))).toEqual(["2026-06-01T09:00"]);
  expect(busy(wrap(ev("DTSTART;TZID=America/New_York:20260601T090000", "DTEND;TZID=America/New_York:20260601T100000")))).toEqual(["2026-06-01T13:00"]);
  expect(busy(wrap(ev("DTSTART:20260602T090000", "DTEND:20260602T100000")))).toEqual(["2026-06-02T08:00"]);
  expect(busy(wrap(ev("DTSTART;VALUE=DATE:20260603", "DTEND;VALUE=DATE:20260604")))).toEqual(["2026-06-02T23:00"]);
});
it("uses zone rules from the file when the name isn't a standard one", () => {
  const tz = ["BEGIN:VTIMEZONE", "TZID:Office Time", "BEGIN:STANDARD", "DTSTART:19700101T000000", "TZOFFSETFROM:+0500", "TZOFFSETTO:+0500", "END:STANDARD", "END:VTIMEZONE"].join("\r\n");
  expect(busy(wrap(tz, ev("DTSTART;TZID=Office Time:20260601T090000", "DTEND;TZID=Office Time:20260601T100000")))).toEqual(["2026-06-01T04:00"]);
});
it("ignores free and cancelled events", () => {
  const time = ["DTSTART:20260601T090000Z", "DTEND:20260601T100000Z"];
  expect(busy(wrap(ev(...time, "TRANSP:TRANSPARENT"), ev(...time, "STATUS:CANCELLED")))).toEqual([]);
});
it("expands recurring events with exclusions and moved occurrences", () => {
  const master = ev("DTSTART;TZID=America/New_York:20250602T090000", "DTEND;TZID=America/New_York:20250602T100000", "RRULE:FREQ=WEEKLY;BYDAY=MO", "EXDATE;TZID=America/New_York:20260608T090000");
  const moved = ev("RECURRENCE-ID;TZID=America/New_York:20260615T090000", "DTSTART;TZID=America/New_York:20260616T110000", "DTEND;TZID=America/New_York:20260616T120000");
  expect([...new Set(busy(wrap(master, moved)))].sort()).toEqual(["2026-06-01T13:00", "2026-06-16T15:00", "2026-06-22T13:00", "2026-06-29T13:00"]);
});
it("escapes guest input and folds long lines", () => {
  const b = { id: 1, user_id: 7, created_at: 1, sequence: 0, start_at: Date.parse("2026-06-01T09:00Z"), end_at: Date.parse("2026-06-01T10:00Z"), title: "Call", location: "x", status: "confirmed",
    guest_name: 'Eve"\r\nATTENDEE:evil', guest_email: "eve@example.com", answers: JSON.stringify([{ label: "Topic", value: "é".repeat(100) + "\nEND:VEVENT" }]) } as Booking;
  const out = writeCalendar([b], { name: "Ada", email: "ada@example.com" }, "REQUEST");
  expect(out).not.toMatch(/^ATTENDEE:evil/m);
  expect(out.match(/^END:VEVENT/gm)).toHaveLength(1);
  for (const line of out.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  // Another host sees the meeting as busy. The host who owns it doesn't, because it is already in the database.
  expect(busy(parseCalendar(out))).toEqual(["2026-06-01T09:00"]);
  expect(busy(parseCalendar(out), undefined, undefined, 7)).toEqual([]);
});
