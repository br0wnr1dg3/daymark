import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Mark } from "@/components/Mark";
import { findPage } from "@/lib/bookings";
import { all } from "@/lib/db";
import { lengthText, translator } from "@/lib/i18n";
import { guestLocale } from "@/lib/locale";
import { formatMoney } from "@/lib/money";
import type { EventType } from "@/lib/types";

type Props = { params: Promise<{ username: string }>; searchParams: Promise<{ lang?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = findPage((await params).username);
  return page ? { title: page.name } : {};
}

export default async function PublicPage({ params, searchParams }: Props) {
  const page = findPage((await params).username);
  if (!page) notFound();
  const locale = await guestLocale((await searchParams).lang);
  const t = translator(locale);
  const events = all<EventType>(`SELECT * FROM event_types WHERE ${page.kind}_id = ? AND active = 1 ORDER BY duration, title`, page.id);
  return (
    <main className="host" lang={locale}>
      <h1>{page.name}</h1>
      {page.bio && <p className="lead prose">{page.bio}</p>}
      {!events.length && <p>{t("notBooking", { host: page.name })}</p>}
      <ul className="boards large">
        {events.map((e) => (
          <li key={e.id}>
            <Link href={`/${page.slug}/${e.slug}`}>
              <Mark shape={e.shape} color={e.color} />
              <span><span className="board-title">{e.title}</span><span className="soft">{lengthText(e.duration, t)}{e.price > 0 && `, ${formatMoney(e.price, e.currency, locale)}`}</span></span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
