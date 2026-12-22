import ICAL from "ical.js";
import { DateTime, IANAZone } from "luxon";
import { env } from "./env";
import type { Interval } from "./slots";
import type { Answer, Booking, User } from "./types";

// ---------- Writing ----------

const escape = (text: string) => text.replace(/\\/g, "\\\\").replace(/\r?\n|\r/g, "\\n").replace(/([,;])/g, "\\$1");
const param = (text: string) => `"${text.replace(/["\r\n]/g, " ")}"`;
const stamp = (ms: number) => DateTime.fromMillis(ms, { zone: "utc" }).toFormat("yyyyMMdd'T'HHmmss'Z'");

/** Lines may be at most 75 bytes, without splitting a character. */
function fold(line: string) {
  let out = "";
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (bytes + size > 75) { out += "\r\n "; bytes = 1; }
    out += char;
    bytes += size;
  }
  return out;
}

type Host = Pick<User, "name" | "email">;

/** UIDs name the server and the host, so a host's own bookings can be recognised when they come back in a connected calendar. */
const uidParts = (userId: number) => ({ prefix: `daymark-${userId}-`, suffix: `@${new URL(env.appUrl).host}` });
export const ownUid = (uid: string, userId: number) => uid.startsWith(uidParts(userId).prefix) && uid.endsWith(uidParts(userId).suffix);
const uidFor = (b: Booking) => `${uidParts(b.user_id).prefix}${b.id}${uidParts(b.user_id).suffix}`;

function vevent(b: Booking, host: Host, withAttendee: boolean) {
  const answers = JSON.parse(b.answers) as Answer[];
  const description = answers.map((a) => `${a.label}: ${a.value}`).join("\n");
  return [
    "BEGIN:VEVENT",
    `UID:${uidFor(b)}`,
    `SEQUENCE:${b.sequence}`,
    `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(b.start_at)}`,
    `DTEND:${stamp(b.end_at)}`,
    `SUMMARY:${escape(`${b.title}: ${host.name} and ${b.guest_name}`)}`,
    `LOCATION:${escape(b.location)}`,
    ...(description ? [`DESCRIPTION:${escape(description)}`] : []),
    `STATUS:${b.status === "cancelled" ? "CANCELLED" : b.status === "confirmed" ? "CONFIRMED" : "TENTATIVE"}`,
    ...(withAttendee
      ? [
          `ORGANIZER;CN=${param(host.name)}:mailto:${host.email}`,
          `ATTENDEE;CN=${param(b.guest_name)};ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED:mailto:${b.guest_email}`,
        ]
      : []),
    "END:VEVENT",
  ];
}

export function writeCalendar(bookings: Booking[], host: Host, method: "REQUEST" | "CANCEL" | "PUBLISH") {
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Daymark//EN", "CALSCALE:GREGORIAN", `METHOD:${method}`,
    ...(method === "PUBLISH" ? ["X-WR-CALNAME:Daymark bookings"] : []),
    ...bookings.flatMap((b) => vevent(b, host, method !== "PUBLISH")),
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

// ---------- Reading ----------

/**
 * Converts an iCal time to UTC. Prefers the named IANA zone, then the zone rules shipped in the file,
 * and treats times with no zone as the host's local time.
 */
function toMillis(time: ICAL.Time, tzid: string | undefined, hostZone: string): number {
  if (time.zone === ICAL.Timezone.utcTimezone) return time.toUnixTime() * 1000;
  const named = tzid ?? time.zone?.tzid;
  if (!time.isDate && !(named && IANAZone.isValidZone(named)) && time.zone && time.zone !== ICAL.Timezone.localTimezone) {
    return time.toUnixTime() * 1000;
  }
  const zone = !time.isDate && named && IANAZone.isValidZone(named) ? named : hostZone;
  const { year, month, day, hour, minute, second } = time;
  return DateTime.fromObject(time.isDate ? { year, month, day } : { year, month, day, hour, minute, second }, { zone }).toMillis();
}

export function parseCalendar(text: string): ICAL.Component {
  const root = new ICAL.Component(ICAL.parse(text) as unknown as any[]);
  if (root.name !== "vcalendar") throw new Error("Not a calendar file.");
  return root;
}

const isFree = (component: ICAL.Component) =>
  String(component.getFirstPropertyValue("transp") ?? "").toUpperCase() === "TRANSPARENT" ||
  String(component.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED";

/**
 * Busy time between from and to, with recurring events expanded.
 * Skips the host's own Daymark bookings: the database already covers those, and a stale copy would block moving them.
 */
export function busyTimes(root: ICAL.Component, from: number, to: number, hostZone: string, userId: number): Interval[] {
  const zones = new Map(
    root.getAllSubcomponents("vtimezone").map((c) => [String(c.getFirstPropertyValue("tzid")), new ICAL.Timezone(c)]),
  );
  const masters = new Map<string, ICAL.Event>();
  const exceptions: ICAL.Component[] = [];
  const single: ICAL.Event[] = [];

  for (const component of root.getAllSubcomponents("vevent")) {
    if (!component.hasProperty("dtstart")) continue;
    const uid = String(component.getFirstPropertyValue("uid") ?? "");
    if (ownUid(uid, userId)) continue;
    if (component.hasProperty("recurrence-id")) { exceptions.push(component); continue; }
    const event = new ICAL.Event(component, { strictExceptions: true });
    if (event.isRecurring()) masters.set(event.uid, event);
    else single.push(event);
  }
  const orphans: ICAL.Event[] = [];
  for (const component of exceptions) {
    const master = masters.get(String(component.getFirstPropertyValue("uid")));
    if (master) master.relateException(component);
    else orphans.push(new ICAL.Event(component));
  }

  const out: Interval[] = [];
  const add = (event: ICAL.Event, startTime: ICAL.Time, endTime: ICAL.Time) => {
    if (isFree(event.component)) return;
    const tz = (name: string) => event.component.getFirstProperty(name)?.getFirstParameter("tzid") || undefined;
    const resolve = (time: ICAL.Time, tzid: string | undefined) => {
      const shipped = tzid && zones.get(tzid);
      if (shipped && time.zone !== ICAL.Timezone.utcTimezone) time.zone = shipped;
      return toMillis(time, tzid, hostZone);
    };
    const start = resolve(startTime, tz("dtstart"));
    const end = resolve(endTime, tz("dtend") ?? tz("dtstart"));
    if (start < to && end > from && end > start) out.push({ start, end });
  };

  for (const event of [...single, ...orphans]) add(event, event.startDate, event.endDate);

  for (const event of masters.values()) {
    const iterator = event.iterator();
    // Two days of slack covers zone differences between the raw time and UTC.
    const stop = to + 2 * 86_400_000;
    for (let i = 0; i < 20_000; i++) {
      const next = iterator.next();
      if (!next || Date.UTC(next.year, next.month - 1, next.day) > stop) break;
      const occurrence = event.getOccurrenceDetails(next);
      add(occurrence.item, occurrence.startDate, occurrence.endDate);
    }
    // An occurrence can be moved into this range from a date beyond it, so check moved ones directly as well.
    for (const moved of Object.values(event.exceptions)) add(moved, moved.startDate, moved.endDate);
  }
  return out;
}
