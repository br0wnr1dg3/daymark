import { beforeEach, expect, it } from "vitest";
import { answerRequest, availableSlots, bookingHosts, cancelBooking, createBooking, findEvent, occurrences, rescheduleBooking } from "@/lib/bookings";
import { get, run } from "@/lib/db";
import { addEvent, addUser, reset } from "./helpers";

const DAY = 86_400_000;
const guest = { name: "Grace", email: "grace@example.com", timezone: "UTC", phone: "", answers: [], locale: "en", times: 1 };
const load = (slug = "chat", page = "ada") => findEvent(page, slug)!;
const upcoming = async (slug?: string, page?: string) => availableSlots(load(slug, page), Date.now(), Date.now() + 3 * DAY);

beforeEach(() => {
  reset();
  addUser(1, "ada");
  addEvent({ user_id: 1, slug: "chat" });
  addEvent({ user_id: 1, slug: "call" });
});

it("gives a contested slot to exactly one guest, across event types", async () => {
  const start = (await upcoming())[4]!;
  const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => createBooking(load(i % 2 ? "chat" : "call"), { ...guest, start })));
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(await upcoming()).not.toContain(start);
});
it("rejects times that were never offered", async () => {
  await expect(createBooking(load(), { ...guest, start: (await upcoming())[4]! + 60_000 })).rejects.toThrow(/just taken/);
});
it("frees the old time on reschedule and on cancel", async () => {
  const [first, second] = (await upcoming()).slice(4) as [number, number];
  const [b] = await createBooking(load(), { ...guest, start: first });
  const { after: moved } = await rescheduleBooking(b!.token, second);
  expect(moved).toMatchObject({ id: b!.id, start_at: second, sequence: 1 });
  expect(await upcoming()).toContain(first);
  cancelBooking(b!.token, "");
  expect(await upcoming()).toContain(second);
  await expect(rescheduleBooking(b!.token, first)).rejects.toThrow(/no longer/);
  expect(() => cancelBooking(b!.token, "")).toThrow(/no longer/);
});

it("keeps a repeating booking at the same time of day, and books all dates or none", async () => {
  // London's clocks go back on 25 October 2026.
  const start = Date.parse("2026-10-20T08:00Z");
  expect(occurrences(start, { repeat_every: "week", repeat_max: 3 }, 9, "Europe/London").map((s) => new Date(s).toISOString().slice(0, 16)))
    .toEqual(["2026-10-20T08:00", "2026-10-27T09:00", "2026-11-03T09:00"]);

  addEvent({ user_id: 1, slug: "weekly", repeat_every: "week", repeat_max: 4 });
  const first = (await upcoming("weekly"))[4]!;
  const series = await createBooking(load("weekly"), { ...guest, start: first, times: 3 });
  expect(series.map((b) => b.start_at)).toEqual([0, 1, 2].map((n) => first + n * 7 * DAY));
  await expect(createBooking(load("weekly"), { ...guest, start: first - 7 * DAY + 14 * DAY, times: 1 })).rejects.toThrow(/taken/);
  const before = get<{ n: number }>("SELECT COUNT(*) AS n FROM bookings")!.n;
  run("UPDATE bookings SET status = 'cancelled' WHERE id = ?", series[0]!.id);
  await expect(createBooking(load("weekly"), { ...guest, start: first, times: 2 })).rejects.toThrow(/isn't free/);
  expect(get<{ n: number }>("SELECT COUNT(*) AS n FROM bookings")!.n).toBe(before);
  expect(cancelBooking(series[1]!.token, "", { wholeSeries: true })).toHaveLength(2);
});

it("fills group times up to their seats, and all guests share one room", async () => {
  addEvent({ user_id: 1, slug: "class", seats: 2 });
  const start = (await upcoming("class"))[4]!;
  const results = await Promise.allSettled([1, 2, 3].map(() => createBooking(load("class"), { ...guest, start })));
  const made = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  expect(made).toHaveLength(2);
  expect(new Set(made.map((b) => b.location)).size).toBe(1);
  expect(new Set(made.map((b) => b.slot_key)).size).toBe(1);
  // The meeting still blocks the host's other event types.
  expect(await upcoming("chat")).not.toContain(start);
});

it("holds the time of a request until the host answers", async () => {
  addEvent({ user_id: 1, slug: "ask", approval: 1 });
  addUser(2, "bob");
  const start = (await upcoming("ask"))[4]!;
  const [b] = await createBooking(load("ask"), { ...guest, start });
  expect(b!.status).toBe("pending");
  expect(await upcoming("chat")).not.toContain(start);
  expect(() => answerRequest(2, b!.id, true)).toThrow(/already/);
  expect(answerRequest(1, b!.id, false, "Away")[0]).toMatchObject({ status: "cancelled", cancel_reason: "Away" });
  expect(await upcoming("chat")).toContain(start);
});

it("shares round-robin bookings out evenly, and needs everyone for a collective event", async () => {
  addUser(2, "bob");
  run("INSERT INTO teams (id, slug, name) VALUES (1, 'crew', 'Crew')");
  addEvent({ team_id: 1, slug: "any", assignment: "round_robin" }, [1, 2]);
  addEvent({ team_id: 1, slug: "all", assignment: "collective" }, [1, 2]);
  const [a, b, c] = (await upcoming("any", "crew")).slice(4) as [number, number, number];
  // Two guests can have the same time, one with each host. A third can't.
  const pair = await Promise.all([a, a].map((start) => createBooking(load("any", "crew"), { ...guest, start })));
  expect(pair.map(([x]) => x!.user_id).sort()).toEqual([1, 2]);
  await expect(createBooking(load("any", "crew"), { ...guest, start: a })).rejects.toThrow(/taken/);
  const more = [await createBooking(load("any", "crew"), { ...guest, start: b }), await createBooking(load("any", "crew"), { ...guest, start: c })];
  expect(more.map(([x]) => x!.user_id).sort()).toEqual([1, 2]);

  expect(await upcoming("all", "crew")).not.toContain(b);
  const [together] = await createBooking(load("all", "crew"), { ...guest, start: (await upcoming("all", "crew"))[8]! });
  expect(bookingHosts(together!.id).map((h) => h.id)).toEqual([1, 2]);
  expect(await upcoming("chat")).not.toContain(together!.start_at);
});
