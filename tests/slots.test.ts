import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { computeSlots, type SlotInput } from "@/lib/slots";

const zone = "America/New_York";
const at = (iso: string, z = zone) => DateTime.fromISO(iso, { zone: z }).toMillis();
const event = { id: 1, duration: 60, slot_step: 60, buffer_before: 0, buffer_after: 0, min_notice: 0, max_days: 365, daily_limit: 0, seats: 1 };
const nineToNoon = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start_min: 540, end_min: 720 }));

function slots(over: Partial<Omit<SlotInput, "event">> & { event?: Partial<SlotInput["event"]> } = {}) {
  const input: SlotInput = {
    schedule: { timezone: zone, weekly: nineToNoon, overrides: [] }, bookings: [], busy: [],
    from: at("2026-06-01"), to: at("2026-06-02"), now: at("2026-05-20"), ...over, event: { ...event, ...over.event },
  };
  return computeSlots(input).map((s) => DateTime.fromMillis(s, { zone }).toFormat("dd HH:mm"));
}
const booking = (start: string, end: string, before = 0, after = 0) => ({
  event_type_id: 1, start_at: at(start), end_at: at(end), block_start: at(start) - before * 60_000, block_end: at(end) + after * 60_000,
});

describe("computeSlots", () => {
  it("fills open hours and stops when the meeting no longer fits", () => {
    expect(slots()).toEqual(["01 09:00", "01 10:00", "01 11:00"]);
    expect(slots({ event: { duration: 90, slot_step: 30 } })).toEqual(["01 09:00", "01 09:30", "01 10:00", "01 10:30"]);
  });
  it("allows back-to-back meetings but not overlaps", () => {
    expect(slots({ bookings: [booking("2026-06-01T10:00", "2026-06-01T11:00")] })).toEqual(["01 09:00", "01 11:00"]);
  });
  it("respects buffers on either meeting", () => {
    expect(slots({ bookings: [booking("2026-06-01T10:00", "2026-06-01T11:00", 0, 15)] })).toEqual(["01 09:00"]);
    expect(slots({ event: { buffer_after: 15 }, bookings: [booking("2026-06-01T10:00", "2026-06-01T11:00")] })).toEqual(["01 11:00"]);
  });
  it("keeps buffers clear of busy calendar time", () => {
    expect(slots({ event: { buffer_before: 10 }, busy: [{ start: at("2026-06-01T08:00"), end: at("2026-06-01T09:00") }] })).toEqual(["01 10:00", "01 11:00"]);
  });
  it("applies minimum notice and the booking horizon", () => {
    expect(slots({ now: at("2026-06-01T09:30"), event: { min_notice: 60 } })).toEqual(["01 11:00"]);
    expect(slots({ event: { max_days: 5 } })).toEqual([]);
    expect(slots({ event: { max_days: 12 } })).toHaveLength(3);
  });
  it("applies the daily limit per host day", () => {
    expect(slots({ event: { daily_limit: 1 }, bookings: [booking("2026-06-01T09:00", "2026-06-01T10:00")] })).toEqual([]);
  });
  it("lets overrides replace weekly hours", () => {
    const schedule = { timezone: zone, weekly: nineToNoon, overrides: [{ date: "2026-06-01", start_min: 840, end_min: 900 }] };
    expect(slots({ schedule })).toEqual(["01 14:00"]);
    expect(slots({ schedule: { ...schedule, overrides: [{ date: "2026-06-01", start_min: null, end_min: null }] } })).toEqual([]);
  });
  it("keeps wall-clock hours across a clock change", () => {
    // US clocks go forward on 8 March 2026.
    expect(slots({ from: at("2026-03-07"), to: at("2026-03-10"), now: at("2026-03-01"), event: { duration: 180 } })).toEqual(["07 09:00", "08 09:00", "09 09:00"]);
  });
  it("supports open hours that run to midnight, and merges overlapping ones", () => {
    const weekly = [{ weekday: 1, start_min: 1320, end_min: 1440 }, { weekday: 1, start_min: 1350, end_min: 1400 }];
    expect(slots({ schedule: { timezone: zone, weekly, overrides: [] } })).toEqual(["01 22:00", "01 23:00"]);
  });
  it("offers only times when everyone is free, whatever their zones", () => {
    // London is five hours ahead, so 14:30 to 16:00 there is 9:30 to 11:00 in New York.
    const london = { timezone: "Europe/London", weekly: [{ weekday: 1, start_min: 870, end_min: 960 }], overrides: [] };
    expect(slots({ others: [london], event: { duration: 30, slot_step: 30 } })).toEqual(["01 09:30", "01 10:00", "01 10:30"]);
  });
  it("keeps a group time open until its seats are gone", () => {
    const guest = booking("2026-06-01T10:00", "2026-06-01T11:00");
    expect(slots({ event: { seats: 2 }, bookings: [guest] })).toContain("01 10:00");
    expect(slots({ event: { seats: 2 }, bookings: [guest, guest] })).not.toContain("01 10:00");
    expect(slots({ event: { seats: 2, id: 9 }, bookings: [guest] })).not.toContain("01 10:00");
    // Two guests in one meeting count once towards the daily limit, and a full day can still fill its open seats.
    expect(slots({ event: { seats: 3, daily_limit: 1 }, bookings: [guest, guest] })).toEqual(["01 10:00"]);
  });
  it("finds host slots when the guest's day straddles two host days", () => {
    expect(slots({ from: at("2026-06-02", "Asia/Tokyo"), to: at("2026-06-03", "Asia/Tokyo") })).toEqual(["01 11:00", "02 09:00", "02 10:00"]);
  });
});
