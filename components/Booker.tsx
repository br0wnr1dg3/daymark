"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { errorText, type Locale, translator } from "@/lib/i18n";
import type { Question, Repeat } from "@/lib/types";
import { zones as allZones } from "@/lib/zones";

type Props = {
  user: string; event: string; hostName: string; maxDays: number; questions: Question[]; needsPhone: boolean; locale: Locale;
  approval?: boolean; price?: string; repeat?: { every: Repeat; max: number };
  embed?: boolean;
  /** Set when moving an existing booking instead of making a new one. */
  move?: { token: string; current: string };
};
type Done = { token: string; start: string; location: string; status: string; dates?: string[]; checkoutUrl?: string };

const pad = (n: number) => String(n).padStart(2, "0");
const DAY = 86_400_000;
// Calendar dates are handled as UTC midnights so the visitor's own zone can't shift them.
const asDate = (key: string) => new Date(`${key}T00:00:00Z`);

export function Booker(props: Props) {
  const { user, event, embed, move, questions, locale, repeat } = props;
  const t = useMemo(() => translator(locale), [locale]);
  const longDate = (key: string) => asDate(key).toLocaleDateString(locale, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
  // 1 January 2024 was a Monday.
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(locale, { timeZone: "UTC", weekday: "short" }));
  const [zone, setZone] = useState<string>();
  const [month, setMonth] = useState(0);
  const [slots, setSlots] = useState<string[]>();
  const [seats, setSeats] = useState<Record<string, number>>({});
  const [loadError, setLoadError] = useState(false);
  const [day, setDay] = useState<string>();
  const [slot, setSlot] = useState<string>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done>();
  const root = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const skippedEmpty = useRef(false);
  const request = useRef(0);

  useEffect(() => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"), []);

  const dayKey = useCallback(
    (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms), [zone],
  );
  const timeOf = useCallback((iso: string) => new Date(iso).toLocaleTimeString(undefined, { timeZone: zone, hour: "numeric", minute: "2-digit" }), [zone]);

  const today = zone ? dayKey(Date.now()) : "2026-01-01";
  const [y, m] = today.split("-").map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1 + month, 1));
  const firstMs = first.getTime();
  const nextMs = Date.UTC(y, m + month, 1);
  const monthKey = `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}`;
  const isLastMonth = nextMs > Date.now() + (props.maxDays + 1) * DAY;

  const load = useCallback(async () => {
    if (!zone) return;
    const id = ++request.current;
    setSlots(undefined);
    setLoadError(false);
    const query = new URLSearchParams({
      user, event, from: new Date(firstMs - DAY).toISOString(), to: new Date(nextMs + DAY).toISOString(), ...(move ? { reschedule: move.token } : {}),
    });
    try {
      const response = await fetch(`/api/slots?${query}`);
      if (!response.ok) throw new Error();
      const result = (await response.json()) as { slots: string[]; seats: Record<string, number> };
      const found = result.slots.filter((s) => dayKey(Date.parse(s)).startsWith(monthKey));
      if (id !== request.current) return;
      // Late in a month there may be nothing left, so open on the next month instead of an empty one.
      if (!found.length && !skippedEmpty.current && month === 0 && !isLastMonth) { skippedEmpty.current = true; setMonth(1); return; }
      skippedEmpty.current = true;
      setSlots(found);
      setSeats(result.seats);
      setDay((previous) => {
        const days = found.map((s) => dayKey(Date.parse(s)));
        return previous && days.includes(previous) ? previous : days[0];
      });
    } catch {
      if (id === request.current) setLoadError(true);
    }
  }, [zone, user, event, firstMs, nextMs, monthKey, month, isLastMonth, move?.token, dayKey]);
  useEffect(() => { void load(); }, [load]);

  const byDay = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const s of slots ?? []) {
      const key = dayKey(Date.parse(s));
      map.set(key, [...(map.get(key) ?? []), s]);
    }
    return map;
  }, [slots, dayKey]);
  const fullest = Math.max(1, ...[...byDay.values()].map((s) => s.length));

  // Tell the embedding page how tall to make the frame.
  useEffect(() => {
    if (!embed || !root.current) return;
    const observer = new ResizeObserver(() => window.parent.postMessage({ type: "daymark:height", height: document.documentElement.offsetHeight }, "*"));
    observer.observe(root.current);
    return () => observer.disconnect();
  }, [embed]);

  // Move focus when the step changes, so keyboard and screen reader users follow along.
  const step = done ? "done" : slot ? "details" : "pick";
  const lastStep = useRef(step);
  useEffect(() => {
    if (lastStep.current !== step) heading.current?.focus();
    lastStep.current = step;
  }, [step]);

  async function send(form?: FormData) {
    setBusy(true);
    setError("");
    try {
      const body = move
        ? { token: move.token, start: slot }
        : { user, event, start: slot, timezone: zone, name: form!.get("name"), email: form!.get("email"), phone: form!.get("phone") ?? "", locale, times: Number(form!.get("times") ?? 1), answers: questions.map((_, i) => form!.get(`q${i}`) ?? "") };
      const response = await fetch("/api/bookings", { method: move ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = (await response.json()) as Done & { error?: string; code?: string };
      if (response.ok && result.checkoutUrl) {
        // Stripe refuses to load in a frame, so an embedded page hands over the whole window.
        window.open(result.checkoutUrl, "_top");
        return;
      }
      if (response.ok) {
        setDone(result);
        if (embed) window.parent.postMessage({ type: "daymark:booked", start: result.start }, "*");
      } else {
        setError(locale === "en" && result.error ? result.error : errorText(t, result));
        if (result.code === "slot_taken") { setSlot(undefined); void load(); }
      }
    } catch {
      setError(t("offline"));
    } finally {
      setBusy(false);
    }
  }

  if (!zone) return <div ref={root} className="booker" aria-busy="true" />;

  const when = (iso: string) => `${longDate(dayKey(Date.parse(iso)))}, ${timeOf(iso)}`;
  const zoneTime = t("zoneTime", { zone: zone.replaceAll("_", " ") });
  const pending = done?.status === "pending";

  if (done) {
    return (
      <div ref={root} className="booker">
        <h2 ref={heading} tabIndex={-1}>{t(pending ? "requested" : move ? "moved" : "booked")}</h2>
        <p className="lead">{when(done.start)}<br /><span className="soft">{zoneTime}, {props.hostName}</span></p>
        {pending && <p>{t("requestedNote", { host: props.hostName })}</p>}
        {done.dates && done.dates.length > 1 && <div><strong>{t("allDates")}</strong><ul>{done.dates.map((d) => <li key={d}>{when(d)}</li>)}</ul></div>}
        {!pending && <p>{!done.location ? t("linkSoon") : /^https?:/.test(done.location) ? <a href={done.location} target="_blank" rel="noreferrer">{done.location}</a> : done.location}</p>}
        <div className="row">
          <a className="button" href={`/booking/${done.token}/calendar.ics`}>{t("addToCalendar")}</a>
          <a className="button quiet" href={`/booking/${done.token}`} target={embed ? "_blank" : undefined}>{t("view")}</a>
        </div>
      </div>
    );
  }

  if (slot) {
    return (
      <div ref={root} className="booker">
        <h2 ref={heading} tabIndex={-1}>{when(slot)}</h2>
        <p className="soft">{zoneTime}. <button type="button" className="link" onClick={() => { setSlot(undefined); setError(""); }}>{t("pickAnother")}</button></p>
        <form className="stack narrow" onSubmit={(e) => { e.preventDefault(); void send(new FormData(e.currentTarget)); }}>
          {move ? (
            <p>{t("replaces", { when: when(move.current) })}</p>
          ) : (
            <>
              <label className="field"><span className="field-label">{t("yourName")}</span><input name="name" autoComplete="name" required maxLength={100} /></label>
              <label className="field"><span className="field-label">{t("email")}</span><input name="email" type="email" autoComplete="email" required maxLength={200} /></label>
              {props.needsPhone && <label className="field"><span className="field-label">{t("phone")}</span><input name="phone" type="tel" autoComplete="tel" required maxLength={40} /></label>}
              {repeat && (
                <label className="field"><span className="field-label">{t("repeats")}</span>
                  <select name="times">{Array.from({ length: repeat.max }, (_, i) => <option key={i} value={i + 1}>{i ? t(repeat.every, { n: i + 1 }) : t("once")}</option>)}</select>
                </label>
              )}
              {questions.map((q, i) => (
                <label className="field" key={i}>
                  <span className="field-label">{q.label}{!q.required && <span className="soft"> {t("optional")}</span>}</span>
                  <textarea name={`q${i}`} rows={2} required={q.required} maxLength={2000} />
                </label>
              ))}
            </>
          )}
          {error && <p className="notice bad" role="alert">{error}</p>}
          <div><button className="button" disabled={busy}>{busy ? t(move ? "moving" : "booking") : move ? t("move") : props.price ? t("pay", { price: props.price }) : t(props.approval ? "request" : "book")}</button></div>
        </form>
      </div>
    );
  }

  const blanks = (first.getUTCDay() + 6) % 7;
  const days = Math.round((nextMs - firstMs) / DAY);
  const times = (day && byDay.get(day)) || [];

  return (
    <div ref={root} className="booker">
      <h2 ref={heading} tabIndex={-1}>{t(move ? "pickNewTime" : "pickTime")}</h2>
      {error && <p className="notice bad" role="alert">{error}</p>}
      <div className="picker">
        <div className="month">
          <div className="month-head">
            <strong aria-live="polite">{first.toLocaleDateString(locale, { timeZone: "UTC", month: "long", year: "numeric" })}</strong>
            <span>
              <button type="button" className="step" aria-label={t("previousMonth")} disabled={month === 0} onClick={() => setMonth(month - 1)}><Chevron flip /></button>
              <button type="button" className="step" aria-label={t("nextMonth")} disabled={isLastMonth} onClick={() => setMonth(month + 1)}><Chevron /></button>
            </span>
          </div>
          <div className="days" aria-busy={!slots}>
            {weekdays.map((w) => <span key={w} className="weekday" aria-hidden="true">{w}</span>)}
            {Array.from({ length: days }, (_, i) => {
              const key = `${monthKey}-${pad(i + 1)}`;
              const count = byDay.get(key)?.length ?? 0;
              return (
                <button
                  key={key} type="button" className="day" disabled={!count} aria-pressed={key === day}
                  aria-label={`${longDate(key)}. ${t("openTimes", { n: count })}`}
                  style={i === 0 ? { gridColumnStart: blanks + 1 } : undefined} onClick={() => setDay(key)}
                >
                  {i + 1}
                  {count > 0 && <span className="gauge"><span style={{ width: `${(count / fullest) * 100}%` }} /></span>}
                </button>
              );
            })}
          </div>
          <p className="hint">{t("gauge")}</p>
        </div>
        <div className="times">
          {loadError ? (
            <p>{t("loadFailed")} <button type="button" className="link" onClick={() => void load()}>{t("tryAgain")}</button></p>
          ) : !slots ? (
            <p className="soft">{t("loading")}</p>
          ) : !times.length ? (
            <p className="soft">{t("noTimes")}{!isLastMonth && <> <button type="button" className="link" onClick={() => setMonth(month + 1)}>{t("seeNext")}</button></>}</p>
          ) : (
            <>
              <strong>{longDate(day!)}</strong>
              <ul>{times.map((s) => <li key={s}><button type="button" className="time" onClick={() => { setSlot(s); setError(""); }}>{timeOf(s)}{seats[s] !== undefined && <small>{t("seats", { n: seats[s] })}</small>}</button></li>)}</ul>
            </>
          )}
        </div>
      </div>
      <label className="zone">
        <span>{t("timesIn")}</span>
        <select name="zone" value={zone} onChange={(e) => setZone(e.target.value)}>
          {(allZones().includes(zone) ? allZones() : [zone, ...allZones()]).map((z) => <option key={z} value={z}>{z.replaceAll("_", " ")}</option>)}
        </select>
      </label>
    </div>
  );
}

const Chevron = ({ flip }: { flip?: boolean }) => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" style={flip ? { transform: "scaleX(-1)" } : undefined}>
    <path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="2.2" />
  </svg>
);
