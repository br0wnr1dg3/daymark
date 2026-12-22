import type { Target } from "@/lib/bookings";
import { lengthText, type Locale, translator } from "@/lib/i18n";
import { formatMoney } from "@/lib/money";
import type { LocationKind } from "@/lib/types";
import { Mark } from "./Mark";

/** The sign on the left, the task on the right. */
export function BookingScreen({ target: { page, event, hosts }, locale, embed, children }: { target: Target; locale: Locale; embed?: boolean; children: React.ReactNode }) {
  const t = translator(locale);
  const place: Record<LocationKind, string> = {
    video: t("videoCall"), google_meet: "Google Meet", teams: "Microsoft Teams", link: t("onlineMeeting"), phone: t("phoneCall"), place: event.location_value,
  };
  return (
    <main className={embed ? "screen embed" : "screen"} lang={locale}>
      <header className="sign" data-color={event.color}>
        <div className="sign-text">
          <p>{embed ? page.name : <a href={`/${page.slug}`}>{page.name}</a>}</p>
          <h1>{event.title}</h1>
          <p>
            {lengthText(event.duration, t)}<br />{place[event.location_kind]}
            {event.price > 0 && <><br />{formatMoney(event.price, event.currency, locale)}</>}
            {event.assignment === "collective" && <><br />{hosts.map((h) => h.name).join(", ")}</>}
          </p>
          {event.description && <p className="prose">{event.description}</p>}
        </div>
        <Mark shape={event.shape} color={event.color} bare />
      </header>
      <section className="task">{children}</section>
    </main>
  );
}
