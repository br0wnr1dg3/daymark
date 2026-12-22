import { DateTime } from "luxon";
import Link from "next/link";
import { answerBooking } from "@/app/actions";
import { ActionForm, CopyButton } from "@/components/forms";
import { requireUser } from "@/lib/auth";
import { all, get } from "@/lib/db";
import { env } from "@/lib/env";
import { formatMoney } from "@/lib/money";
import type { Answer as Reply, Booking } from "@/lib/types";

export const metadata = { title: "Bookings" };
const views = {
  upcoming: { label: "Upcoming", where: "status IN ('confirmed', 'awaiting_payment') AND end_at > ?", order: "start_at", empty: "No upcoming bookings. Share your page to get the first one." },
  requests: { label: "Requests", where: "status = 'pending' AND start_at > ?", order: "start_at", empty: "No requests are waiting for you." },
  past: { label: "Past", where: "status = 'confirmed' AND end_at <= ?", order: "start_at DESC", empty: "Bookings move here once they finish." },
  cancelled: { label: "Cancelled", where: "status = 'cancelled' AND created_at <= ?", order: "start_at DESC", empty: "Nothing has been cancelled." },
};

const Answer = ({ id, answer, label }: { id: number; answer: "accept" | "decline"; label: string }) => (
  <ActionForm action={answerBooking} confirm={answer === "decline" ? "Decline this request? The guest will be told." : undefined}>
    <input type="hidden" name="id" value={id} /><input type="hidden" name="answer" value={answer} />
    <button className={answer === "accept" ? "button" : "button quiet"}>{label}</button>
  </ActionForm>
);

export default async function Bookings({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const user = await requireUser();
  const requested = (await searchParams).view ?? "";
  const key = (Object.hasOwn(views, requested) ? requested : "upcoming") as keyof typeof views;
  const view = views[key];
  const bookings = all<Booking>(`SELECT * FROM bookings WHERE id IN (SELECT booking_id FROM booking_hosts WHERE user_id = ?) AND ${view.where} ORDER BY ${view.order} LIMIT 200`, user.id, Date.now());
  const waiting = get<{ n: number }>("SELECT COUNT(DISTINCT COALESCE(b.series_id, b.id)) AS n FROM bookings b JOIN booking_hosts h ON h.booking_id = b.id WHERE h.user_id = ? AND b.status = 'pending' AND b.start_at > ?", user.id, Date.now())!.n;
  // A repeating request is answered as a whole, so list it once, under its first date.
  const datesIn = (b: Booking) => bookings.filter((o) => b.series_id && o.series_id === b.series_id);
  const listed = key === "requests" ? bookings.filter((b) => !b.series_id || datesIn(b)[0] === b) : bookings;
  const days = Map.groupBy(listed, (b) => DateTime.fromMillis(b.start_at, { zone: user.timezone, locale: "en" }).toFormat("cccc d LLLL yyyy"));
  const time = (ms: number) => DateTime.fromMillis(ms, { zone: user.timezone }).toFormat("HH:mm");

  return (
    <>
      <h1>Bookings</h1>
      <div className="tabs">{Object.entries(views).map(([k, v]) => <Link key={k} href={`/bookings?view=${k}`} aria-current={k === key ? "page" : undefined}>{v.label}{k === "requests" && waiting > 0 && ` (${waiting})`}</Link>)}</div>
      {!bookings.length && (
        <div className="empty"><p>{view.empty}</p>{key === "upcoming" && <CopyButton value={`${env.appUrl}/${user.username}`} label="Copy my page link" />}</div>
      )}
      {[...days].map(([day, list]) => (
        <section key={day} className="agenda">
          <h2>{day}</h2>
          <ul>
            {list.map((b) => (
              <li key={b.id}>
                <span className="agenda-time">{time(b.start_at)} to {time(b.end_at)}</span>
                <div>
                  <strong>{b.guest_name}</strong>, {b.title}
                  <div className="soft"><a href={`mailto:${b.guest_email}`}>{b.guest_email}</a></div>
                  {key !== "requests" && <div className="soft">{/^https?:/.test(b.location) ? <a href={b.location} target="_blank" rel="noreferrer">Join meeting</a> : b.location || "Meeting link on its way"}</div>}
                  {b.amount > 0 && <div className="soft">{formatMoney(b.amount, b.currency)}, {{ none: b.status === "cancelled" ? "not paid" : "waiting for payment", paid: "paid", refund_due: "refund in progress", refunded: "refunded" }[b.payment_status]}</div>}
                  {b.series_id && (key === "requests" ? <div>{datesIn(b).length} dates: {datesIn(b).map((o) => DateTime.fromMillis(o.start_at, { zone: user.timezone, locale: "en" }).toFormat("d LLL")).join(", ")}</div> : <div className="soft">Part of a series</div>)}
                  {(JSON.parse(b.answers) as Reply[]).map((a) => <p className="answer" key={a.label}><span className="soft">{a.label}</span><br />{a.value}</p>)}
                  {b.cancel_reason && <p className="answer"><span className="soft">Reason for cancelling</span><br />{b.cancel_reason}</p>}
                </div>
                {key === "requests" && <div className="row"><Answer id={b.id} answer="accept" label="Accept" /><Answer id={b.id} answer="decline" label="Decline" /></div>}
                {key === "upcoming" && b.status === "confirmed" && <Link className="button quiet" href={`/booking/${b.token}`}>Move or cancel</Link>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
