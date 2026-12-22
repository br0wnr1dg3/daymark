import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { connectAccount, syncAll } from "@/lib/accounts";
import { availableSlots, cancelBooking, createBooking, findBooking, findEvent, rescheduleBooking } from "@/lib/bookings";
import { all, get, run } from "@/lib/db";
import { sendReminders } from "@/lib/jobs";
import { addEvent, addUser, type Call, fakeFetch, reset } from "./helpers";

const DAY = 86_400_000;
const guest = { name: "Grace", email: "grace@example.com", timezone: "UTC", phone: "", answers: [], locale: "en", times: 1 };
const iso = (ms: number) => new Date(ms).toISOString();
type Event = { id: string; summary?: string; start: { dateTime: string }; end: { dateTime: string }; hangoutLink?: string; transparency?: string };

/** A small working Google Calendar. */
function google(over: (call: Call, events: Map<string, Event>) => { status?: number; json?: unknown } | undefined = () => undefined) {
  const events = new Map<string, Event>();
  const calls = fakeFetch((call) => {
    const special = over(call, events);
    if (special) return special;
    const { method, url, body } = call;
    if (url.host === "oauth2.googleapis.com") return { json: { access_token: "fresh", expires_in: 3600 } };
    if (url.pathname.endsWith("/userinfo")) return { json: { email: "ada@gmail.com" } };
    if (url.pathname.endsWith("/calendarList")) return { json: { items: [{ id: "ada@gmail.com", summary: "Ada", accessRole: "owner", primary: true }, { id: "hols", summary: "Holidays", accessRole: "reader" }] } };
    const id = url.pathname.split("/events/")[1];
    if (method === "GET") return { json: { items: [...events.values()] } };
    if (method === "POST") {
      const data = JSON.parse(body);
      if (events.has(data.id)) return { status: 409, json: { error: { message: "duplicate" } } };
      events.set(data.id, { ...data, hangoutLink: data.conferenceData ? "https://meet.google.com/abc" : undefined });
      return { json: events.get(data.id) };
    }
    if (!id || !events.has(id)) return { status: 410, json: { error: { message: "gone" } } };
    if (method === "DELETE") { events.delete(id); return { status: 204 }; }
    events.set(id, { ...events.get(id)!, ...JSON.parse(body) });
    return { json: events.get(id) };
  });
  return { events, calls };
}
const connect = (provider: "google" | "microsoft" = "google") => connectAccount(1, provider, { access: "a", refresh: "r", expiresAt: Date.now() + 3_600_000 });
const target = (slug = "chat") => findEvent("ada", slug)!;
const slots = () => availableSlots(target(), Date.now(), Date.now() + 3 * DAY);

beforeEach(() => {
  vi.stubEnv("GOOGLE_CLIENT_ID", "id"); vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
  vi.stubEnv("MICROSOFT_CLIENT_ID", "id"); vi.stubEnv("MICROSOFT_CLIENT_SECRET", "secret");
  vi.spyOn(console, "error").mockImplementation(() => {});
  reset();
  addUser(1, "ada");
  addEvent({ user_id: 1, slug: "chat" });
  addEvent({ user_id: 1, slug: "meet", location_kind: "google_meet" });
  addEvent({ user_id: 1, slug: "teams", location_kind: "teams" });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("stores tokens encrypted and picks the primary calendar", async () => {
  google();
  await connect();
  expect(get<{ refresh_token: string }>("SELECT refresh_token FROM accounts")!.refresh_token).not.toBe("r");
  expect(all("SELECT external_id, writable, checks, target FROM account_calendars ORDER BY id")).toEqual([
    { external_id: "ada@gmail.com", writable: 1, checks: 1, target: 1 }, { external_id: "hols", writable: 0, checks: 0, target: 0 }]);
});

it("follows a booking through create, move and cancel, without its own event blocking the move", async () => {
  const { events } = google();
  await connect();
  const start = (await slots())[6]!;
  const [b] = await createBooking(target("meet"), { ...guest, start });
  await syncAll(b!.slot_key, [1]);
  expect(findBooking(b!.token)!.location).toBe("https://meet.google.com/abc");
  expect([...events.values()][0]).toMatchObject({ summary: "Chat: Grace", start: { dateTime: iso(start) } });

  const { after } = await rescheduleBooking(b!.token, start + 30 * 60_000);
  await syncAll(after.slot_key, [1]);
  expect(events.size).toBe(1);
  expect([...events.values()][0]!.start.dateTime).toBe(iso(start + 30 * 60_000));

  cancelBooking(b!.token, "");
  await syncAll(after.slot_key, [1]);
  expect(events.size).toBe(0);
  expect(all("SELECT * FROM calendar_events")).toEqual([]);
});

it("blocks busy events, checks again at booking time, and ignores free ones", async () => {
  const { events } = google();
  await connect();
  const [, , , , a, b] = (await slots()) as number[];
  events.set("free", { id: "free", start: { dateTime: iso(a!) }, end: { dateTime: iso(a! + 60_000) }, transparency: "transparent" });
  events.set("busy", { id: "busy", start: { dateTime: iso(b!) }, end: { dateTime: iso(b! + 60_000) } });
  await expect(createBooking(target(), { ...guest, start: b! })).rejects.toThrow(/taken/);
  await expect(createBooking(target(), { ...guest, start: a! })).resolves.toHaveLength(1);
});

it("shows no times rather than wrong ones when the calendar can't be read", async () => {
  google(({ method, url }) => (method === "GET" && url.pathname.endsWith("/events") ? { status: 500, json: {} } : undefined));
  await connect();
  await expect(slots()).rejects.toMatchObject({ code: "unavailable" });
});

it("refreshes a rejected token once, and flags an account whose access was revoked", async () => {
  let revoked = false;
  google(({ url, headers }) => {
    if (url.host === "oauth2.googleapis.com" && revoked) return { status: 400, json: { error: "invalid_grant" } };
    if (url.pathname.endsWith("/events") && (revoked || headers.get("authorization") !== "Bearer fresh")) return { status: 401, json: {} };
  });
  await connect();
  expect((await slots()).length).toBeGreaterThan(0);
  revoked = true;
  await expect(availableSlots(target(), Date.now() + 10 * DAY, Date.now() + 11 * DAY)).rejects.toMatchObject({ code: "unavailable" });
  expect(get<{ error: string }>("SELECT error FROM accounts")!.error).toMatch(/Connect it again/);
});

it("doesn't duplicate an event when a create succeeds but its answer is lost", async () => {
  let lost = true;
  const { events } = google((call, stored) => {
    if (call.method === "POST" && call.url.pathname.endsWith("/events") && lost) {
      lost = false;
      const data = JSON.parse(call.body);
      stored.set(data.id, data);
      return { status: 503, json: {} };
    }
  });
  await connect();
  const [b] = await createBooking(target(), { ...guest, start: (await slots())[6]! });
  await syncAll(b!.slot_key, [1]);
  expect(get<{ next_at: number }>("SELECT next_at FROM calendar_events")!.next_at).toBeGreaterThan(Date.now());
  await syncAll(b!.slot_key, [1]);
  expect(events.size).toBe(1);
  expect(get("SELECT next_at, attempts FROM calendar_events")).toEqual({ next_at: null, attempts: 0 });
});

it("gives guests a video room when the host can't make a Meet link", async () => {
  google();
  const [b] = await createBooking(target("meet"), { ...guest, start: (await slots())[6]! });
  expect(b!.location).toBe("");
  await syncAll(b!.slot_key, [1]);
  expect(findBooking(b!.token)!.location).toMatch(/^https:\/\/meet\.jit\.si\//);
});

it("works with Microsoft, including Teams links and all-day events", async () => {
  const day = iso(Date.now() + 2 * DAY).slice(0, 10);
  const calls = fakeFetch(({ method, url, body }) => {
    if (url.pathname === "/v1.0/me") return { json: { mail: null, userPrincipalName: "ada@outlook.com" } };
    if (url.pathname.endsWith("/calendars")) return { json: { value: [{ id: "AA=", name: "Calendar", canEdit: true, isDefaultCalendar: true }] } };
    if (url.pathname.endsWith("/calendarView")) return url.searchParams.has("page")
      ? { json: { value: [] } }
      : { json: { value: [{ id: "x", showAs: "oof", isAllDay: true, start: { dateTime: `${day}T00:00:00.0000000` }, end: { dateTime: `${iso(Date.parse(day) + DAY).slice(0, 10)}T00:00:00.0000000` } }], "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/calendars/AA%3D/calendarView?page=2" } };
    if (method === "POST") return { json: { id: "new", onlineMeeting: { joinUrl: `https://teams.microsoft.com/${JSON.parse(body).onlineMeetingProvider}` } } };
  });
  await connect("microsoft");
  const open = await slots();
  expect(open.length).toBeGreaterThan(0);
  expect(open.filter((s) => iso(s).startsWith(day))).toEqual([]);
  const [b] = await createBooking(target("teams"), { ...guest, start: open[6]! });
  await syncAll(b!.slot_key, [1]);
  expect(findBooking(b!.token)!.location).toBe("https://teams.microsoft.com/teamsForBusiness");
  expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  expect(calls.at(-1)!.headers.get("prefer")).toBe('IdType="ImmutableId"');
});

it("sends each reminder once, and none that were already late when the guest booked", async () => {
  google();
  run("UPDATE event_types SET reminders = '[1440, 60]'");
  const start = (await slots()).find((s) => s > Date.now() + 30 * 3_600_000)!;
  const [b] = await createBooking(target(), { ...guest, start });
  const sent = () => all<{ minutes: number }>("SELECT minutes FROM reminders_sent WHERE booking_id = ?", b!.id).map((r) => r.minutes);
  await sendReminders(); expect(sent()).toEqual([]);
  await sendReminders(start - 23 * 3_600_000); expect(sent()).toEqual([1440]);
  await sendReminders(start - 30 * 60_000); expect(sent()).toEqual([60, 1440]);
  run("DELETE FROM reminders_sent"); run("UPDATE bookings SET placed_at = ?", start - 2 * 3_600_000);
  await sendReminders(start - 30 * 60_000); expect(sent()).toEqual([60]);
});
