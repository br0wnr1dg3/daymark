import { beforeEach, expect, it, vi } from "vitest";
import { availableSlots, createBooking, findEvent } from "@/lib/bookings";
import { all, run } from "@/lib/db";
import { runJobs, sendReminders } from "@/lib/jobs";
import { addEvent, addUser, reset } from "./helpers";

const DAY = 86_400_000;
const guest = { name: "Guest", email: "g@example.com", timezone: "UTC", phone: "", answers: [], locale: "en", times: 1 };
const sent = () => all<{ minutes: number }>("SELECT minutes FROM reminders_sent ORDER BY minutes").map((r) => r.minutes);

beforeEach(() => { reset(); addUser(1, "ada"); vi.spyOn(console, "error").mockImplementation(() => {}); });

async function book() {
  const target = findEvent("ada", "chat")!;
  const start = (await availableSlots(target, Date.now() + 2 * DAY, Date.now() + 3 * DAY))[0]!;
  return (await createBooking(target, { ...guest, start }))[0]!;
}

it("sends each reminder once, and none that were already late when the guest booked", async () => {
  addEvent({ user_id: 1, slug: "chat", reminders: "[10080,1440,60]" });
  const b = await book();
  await sendReminders(b.start_at - 1441 * 60_000);
  expect(sent()).toEqual([]);
  await sendReminders(b.start_at - 1439 * 60_000);
  await sendReminders(b.start_at - 1438 * 60_000);
  expect(sent()).toEqual([1440]);
  await sendReminders(b.start_at - 59 * 60_000);
  expect(sent()).toEqual([60, 1440]);
});

it("lets unanswered requests lapse when their time comes", async () => {
  addEvent({ user_id: 1, slug: "chat", approval: 1 });
  const b = await book();
  expect(b.status).toBe("pending");
  run("UPDATE bookings SET start_at = ? WHERE id = ?", Date.now() - 1, b.id);
  await runJobs();
  expect(all("SELECT status FROM bookings")).toEqual([{ status: "cancelled" }]);
});
