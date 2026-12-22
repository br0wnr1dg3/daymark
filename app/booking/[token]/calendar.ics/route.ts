import { all } from "@/lib/db";
import type { Booking } from "@/lib/types";
import { findBooking, findUser } from "@/lib/bookings";
import { writeCalendar } from "@/lib/ics";

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const booking = findBooking((await params).token);
  const host = booking && findUser(booking.user_id);
  if (!host) return new Response("Not found", { status: 404 });
  const dates = booking.series_id ? all<Booking>("SELECT * FROM bookings WHERE series_id = ? AND status != 'cancelled' ORDER BY start_at", booking.series_id) : [booking];
  return new Response(writeCalendar(dates, host, "PUBLISH"), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="booking.ics"' },
  });
}
