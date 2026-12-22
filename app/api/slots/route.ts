import { availableSlots, BookingError, findBooking, findEvent, reschedulable, seatsLeft } from "@/lib/bookings";

const MAX_RANGE = 62 * 86_400_000;

/** GET /api/slots?user=ada&event=30min&from=<ISO>&to=<ISO>[&reschedule=<token>]. user is a person's or a team's link name. */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const from = Date.parse(q.get("from") ?? "");
  const to = Date.parse(q.get("to") ?? "");
  if (!(from < to) || to - from > MAX_RANGE) {
    return Response.json({ error: "from and to must be ISO dates at most 62 days apart." }, { status: 400 });
  }
  const token = q.get("reschedule");
  const booking = token ? findBooking(token) : undefined;
  const target = token ? booking && reschedulable(booking) : findEvent(q.get("user") ?? "", q.get("event") ?? "");
  if (!target) return Response.json({ error: "Event type not found." }, { status: 404 });
  try {
    const slots = await availableSlots(target, from, to, booking?.id);
    const seats = Object.fromEntries([...seatsLeft(target.event, from, to)].map(([start, left]) => [new Date(start).toISOString(), left]));
    return Response.json({ slots: slots.map((s) => new Date(s).toISOString()), seats }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof BookingError) return Response.json({ error: error.message, code: error.code }, { status: 503 });
    throw error;
  }
}
