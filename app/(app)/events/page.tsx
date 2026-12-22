import Link from "next/link";
import { CopyButton } from "@/components/forms";
import { Mark } from "@/components/Mark";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { env } from "@/lib/env";
import { lengthText, translator } from "@/lib/i18n";
import { formatMoney } from "@/lib/money";
import { teamsOf } from "@/lib/teams";
import type { EventType } from "@/lib/types";

export const metadata = { title: "Event types" };
export default async function Events() {
  const user = await requireUser();
  const teams = teamsOf(user.id);
  const groups = [
    { key: "me", name: teams.length ? "Yours" : "", slug: user.username, canEdit: true, create: "/events/new", events: all<EventType>("SELECT * FROM event_types WHERE user_id = ? ORDER BY active DESC, duration, title", user.id) },
    ...teams.map((t) => ({ key: String(t.id), name: t.name, slug: t.slug, canEdit: t.role === "owner", create: `/events/new?team=${t.id}`, events: all<EventType>("SELECT * FROM event_types WHERE team_id = ? ORDER BY active DESC, duration, title", t.id) })),
  ];
  const text = translator("en");
  return (
    <>
      <h1>Event types</h1>
      {groups.map((g) => (
        <section key={g.key} className="event-group">
          <div className="title-row"><h2>{g.name}</h2>{g.canEdit && <Link className="button" href={g.create}>New event type</Link>}</div>
          {!g.events.length && <div className="empty"><p>An event type is something people can book, like a 30 minute call. Create one to get a link you can share.</p></div>}
          <ul className="boards">
            {g.events.map((e) => (
              <li key={e.id} className={e.active ? "" : "off"}>
                <Mark shape={e.shape} color={e.color} />
                <div>
                  {g.canEdit ? <Link href={`/events/${e.id}`} className="board-title">{e.title}</Link> : <span className="board-title">{e.title}</span>}
                  <p className="soft">{lengthText(e.duration, text)}{e.price > 0 && `, ${formatMoney(e.price, e.currency)}`}{!e.active && ", turned off"}</p>
                </div>
                {Boolean(e.active) && <div className="row"><CopyButton value={`${env.appUrl}/${g.slug}/${e.slug}`} /><Link className="button quiet" href={`/${g.slug}/${e.slug}`}>Open</Link></div>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
