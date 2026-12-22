import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Booker } from "@/components/Booker";
import { BookingScreen } from "@/components/BookingScreen";
import { findEvent } from "@/lib/bookings";
import { translator } from "@/lib/i18n";
import { guestLocale } from "@/lib/locale";
import { formatMoney } from "@/lib/money";
import type { Question } from "@/lib/types";

type Props = { params: Promise<{ username: string; slug: string }>; searchParams: Promise<{ embed?: string; lang?: string }> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { username, slug } = await params;
  const found = findEvent(username, slug);
  if (!found) return {};
  const t = translator(await guestLocale((await searchParams).lang));
  return { title: t("withHost", { title: found.event.title, name: found.page.name }), description: found.event.description || undefined };
}

export default async function BookPage({ params, searchParams }: Props) {
  const { username, slug } = await params;
  const { embed, lang } = await searchParams;
  const target = findEvent(username, slug);
  if (!target) notFound();
  const { page, event } = target;
  const locale = await guestLocale(lang);
  return (
    <BookingScreen target={target} locale={locale} embed={embed === "1"}>
      <Booker
        user={username} event={slug} hostName={page.name} maxDays={event.max_days} questions={JSON.parse(event.questions) as Question[]}
        needsPhone={event.location_kind === "phone"} embed={embed === "1"} locale={locale} approval={Boolean(event.approval)}
        price={event.price ? formatMoney(event.price, event.currency, locale) : undefined}
        repeat={event.repeat_every ? { every: event.repeat_every, max: event.repeat_max } : undefined}
      />
    </BookingScreen>
  );
}
