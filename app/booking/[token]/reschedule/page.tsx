import { notFound, redirect } from "next/navigation";
import { Booker } from "@/components/Booker";
import { BookingScreen } from "@/components/BookingScreen";
import { findBooking, reschedulable } from "@/lib/bookings";
import { guestLocale } from "@/lib/locale";

export const metadata = { title: "Move your booking", robots: { index: false } };
export default async function Reschedule({ params }: { params: Promise<{ token: string }> }) {
  const booking = findBooking((await params).token);
  if (!booking) notFound();
  const target = reschedulable(booking);
  if (!target) redirect(`/booking/${booking.token}`);
  const { page, event } = target;
  const locale = await guestLocale();
  return (
    <BookingScreen target={target} locale={locale}>
      <Booker user={page.slug} event={event.slug} hostName={page.name} maxDays={event.max_days} questions={[]} needsPhone={false} locale={locale} move={{ token: booking.token, current: new Date(booking.start_at).toISOString() }} />
    </BookingScreen>
  );
}
