import { all, get } from "@/lib/db";
import { writeCalendar } from "@/lib/ics";
import type { Booking, User } from "@/lib/types";

/** Private iCal feed of a host's bookings, for subscribing from any calendar app. */
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token.replace(/\.ics$/, "");
  const host = get<User>("SELECT * FROM users WHERE feed_token = ?", token);
  if (!host) return new Response("Not found", { status: 404 });
  const bookings = all<Booking>(
    "SELECT b.* FROM bookings b JOIN booking_hosts h ON h.booking_id = b.id WHERE h.user_id = ? AND b.status = 'confirmed' AND b.end_at > ? ORDER BY b.start_at", host.id, Date.now() - 90 * 86_400_000,
  );
  return new Response(writeCalendar(bookings, host, "PUBLISH"), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}
