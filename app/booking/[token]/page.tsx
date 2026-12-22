import Link from "next/link";
import { notFound } from "next/navigation";
import { cancelByToken, giveUpHold } from "@/app/actions";
import { ActionForm, Field } from "@/components/forms";
import { LocalTime } from "@/components/LocalTime";
import { bookingHosts, findBooking, reschedulable } from "@/lib/bookings";
import { all, get } from "@/lib/db";
import { formatWhen, translator } from "@/lib/i18n";
import { guestLocale } from "@/lib/locale";
import { formatMoney } from "@/lib/money";
import { settle } from "@/lib/payments";
import type { Answer, Booking } from "@/lib/types";

export const metadata = { title: "Your booking", robots: { index: false } };
export default async function BookingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // Guests land here straight from Stripe, sometimes before its webhook does.
  await settle(token).catch((error) => console.error("Checking a payment failed:", error instanceof Error ? error.message : error));
  const booking = findBooking(token);
  if (!booking) notFound();
  const hosts = bookingHosts(booking.id);
  const locale = await guestLocale();
  const t = translator(locale);
  const names = hosts.map((h) => h.name).join(", ");
  const cancelled = booking.status === "cancelled";
  const unpaid = booking.status === "awaiting_payment";
  const open = !cancelled && !unpaid && booking.start_at > Date.now();
  const later = booking.series_id ? all<Booking>("SELECT * FROM bookings WHERE series_id = ? AND status != 'cancelled' ORDER BY start_at", booking.series_id) : [];
  const page = booking.event_type_id && get<{ slug: string }>(
    "SELECT COALESCE(u.username, t.slug) AS slug FROM event_types e LEFT JOIN users u ON u.id = e.user_id LEFT JOIN teams t ON t.id = e.team_id WHERE e.id = ?", booking.event_type_id);
  return (
    <main className="center wide" lang={locale}>
      <h1>{booking.title}</h1>
      {cancelled && <p className="notice bad">{t("cancelled")}{booking.cancel_reason && ` ${t("reasonIs", { reason: booking.cancel_reason })}`}{booking.payment_status === "refund_due" && ` ${t("refundDue")}`}{booking.payment_status === "refunded" && ` ${t("refunded")}`}</p>}
      {booking.status === "pending" && <p className="notice">{t("pending", { host: names })}</p>}
      {unpaid && <p className="notice">{t(booking.checkout_url ? "unpaid" : "processing")}</p>}
      <dl>
        <div><dt>{t("when")}</dt><dd className={cancelled ? "struck" : ""}><LocalTime ms={booking.start_at} locale={locale} fallback={formatWhen(booking.start_at, booking.guest_timezone, locale)} /></dd></div>
        <div><dt>{t("who")}</dt><dd>{t("and", { a: names, b: booking.guest_name })}</dd></div>
        {booking.status === "confirmed" && <div><dt>{t("where")}</dt><dd className="break">{!booking.location ? t("linkSoon") : /^https?:/.test(booking.location) ? <a href={booking.location} target="_blank" rel="noreferrer">{booking.location}</a> : booking.location}</dd></div>}
        {booking.amount > 0 && <div><dt>{t("price")}</dt><dd>{formatMoney(booking.amount, booking.currency, locale)}</dd></div>}
        {(JSON.parse(booking.answers) as Answer[]).map((a) => <div key={a.label}><dt>{a.label}</dt><dd>{a.value}</dd></div>)}
        {later.length > 1 && <div><dt>{t("allDates")}</dt><dd><ul>{later.map((b) => <li key={b.id}><Link href={`/booking/${b.token}`} aria-current={b.id === booking.id ? "page" : undefined}><LocalTime ms={b.start_at} locale={locale} fallback={formatWhen(b.start_at, b.guest_timezone, locale)} /></Link></li>)}</ul></dd></div>}
      </dl>
      {unpaid && booking.checkout_url && (
        <div className="row">
          <a className="button" href={booking.checkout_url}>{t("finishPaying")}</a>
          <ActionForm action={giveUpHold}><input type="hidden" name="token" value={token} /><button className="button quiet">{t("giveUp")}</button></ActionForm>
        </div>
      )}
      {open && (
        <>
          <div className="row">
            {reschedulable(booking) && <Link className="button" href={`/booking/${token}/reschedule`}>{t("moveTo")}</Link>}
            <a className="button quiet" href={`/booking/${token}/calendar.ics`}>{t("addToCalendar")}</a>
          </div>
          <details>
            <summary>{t("cancelThis")}</summary>
            <ActionForm action={cancelByToken}>
              <input type="hidden" name="token" value={token} />
              <Field label={t("reason")} hint={t("reasonHint")}><textarea name="reason" rows={2} maxLength={500} /></Field>
              {later.some((b) => b.start_at > booking.start_at) && <label className="check"><input type="checkbox" name="series" /> {t("cancelSeries")}</label>}
              <button className="button danger-button">{t("cancelButton")}</button>
            </ActionForm>
          </details>
        </>
      )}
      {cancelled && page && <p><Link href={`/${page.slug}`}>{t("bookAgain", { host: names })}</Link></p>}
    </main>
  );
}
