"use client";

import { useState } from "react";
import { saveAvailability } from "@/app/actions";
import type { DateOverride, WeeklyHours } from "@/lib/types";
import { ActionForm, Field } from "./forms";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
type Range = { start: string; end: string };
type Exception = { date: string; off: boolean; range: Range };

const toText = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const toMinutes = (t: string) => { const [h = 0, m = 0] = t.split(":").map(Number); return h * 60 + m; };
// An end time of 00:00 means the end of the day.
const pack = (r: Range) => ({ start: toMinutes(r.start), end: toMinutes(r.end) || 1440 });
const NINE_TO_FIVE: Range = { start: "09:00", end: "17:00" };

function RangeInputs({ range, label, onChange }: { range: Range; label: string; onChange: (r: Range) => void }) {
  return (
    <span className="range">
      <input type="time" required aria-label={`${label} start`} value={range.start} onChange={(e) => onChange({ ...range, start: e.target.value })} />
      <span>to</span>
      <input type="time" required aria-label={`${label} end`} value={range.end} onChange={(e) => onChange({ ...range, end: e.target.value })} />
    </span>
  );
}

export function AvailabilityForm(props: { id: number; name: string; weekly: WeeklyHours[]; overrides: DateOverride[] }) {
  const [weekly, setWeekly] = useState<Range[][]>(() => DAYS.map((_, i) => props.weekly.filter((w) => w.weekday === i + 1).map((w) => ({ start: toText(w.start_min), end: toText(w.end_min) }))));
  const [exceptions, setExceptions] = useState<Exception[]>(() => props.overrides.map((o) => ({
    date: o.date, off: o.start_min === null, range: o.start_min === null ? NINE_TO_FIVE : { start: toText(o.start_min), end: toText(o.end_min!) },
  })));
  const setDay = (i: number, ranges: Range[]) => setWeekly(weekly.map((d, n) => (n === i ? ranges : d)));
  const setException = (i: number, change: Partial<Exception>) => setExceptions(exceptions.map((x, n) => (n === i ? { ...x, ...change } : x)));
  const data = JSON.stringify({ weekly: weekly.map((d) => d.map(pack)), overrides: exceptions.map((x) => ({ date: x.date, range: x.off ? null : pack(x.range) })) });

  return (
    <ActionForm action={saveAvailability} className="sections">
      <input type="hidden" name="data" value={data} />
      <input type="hidden" name="schedule_id" value={props.id} />
      <Field label="Schedule name"><input name="name" defaultValue={props.name} required maxLength={60} /></Field>
      <section>
        <h2>Weekly hours</h2>
        <ul className="week">
          {DAYS.map((name, i) => {
            const ranges = weekly[i]!;
            return (
              <li key={name}>
                <strong>{name}</strong>
                <div>
                  {!ranges.length && <span className="soft">Not available</span>}
                  {ranges.map((r, n) => (
                    <div key={n} className="range-row">
                      <RangeInputs label={name} range={r} onChange={(next) => setDay(i, ranges.map((x, k) => (k === n ? next : x)))} />
                      <button type="button" className="link" aria-label={`Remove ${name} ${r.start} to ${r.end}`} onClick={() => setDay(i, ranges.filter((_, k) => k !== n))}>Remove</button>
                    </div>
                  ))}
                </div>
                <div className="week-actions">
                  <button type="button" className="link" aria-label={`Add hours on ${name}`} onClick={() => setDay(i, [...ranges, ranges.length ? { start: "18:00", end: "20:00" } : NINE_TO_FIVE])}>Add hours</button>
                  {i === 0 && <button type="button" className="link" onClick={() => setWeekly(weekly.map((d, n) => (n < 5 ? ranges.map((r) => ({ ...r })) : d)))}>Copy to weekdays</button>}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      <section>
        <h2>Exceptions</h2>
        <p className="soft">Use these for holidays or one-off hours. They replace your weekly hours on that date.</p>
        {exceptions.map((x, i) => (
          <div className="exception" key={i}>
            <input type="date" required aria-label="Date" value={x.date} onChange={(e) => setException(i, { date: e.target.value })} />
            <select aria-label="Availability on this date" value={x.off ? "off" : "hours"} onChange={(e) => setException(i, { off: e.target.value === "off" })}><option value="off">Not available</option><option value="hours">Different hours</option></select>
            {!x.off && <RangeInputs label="Exception" range={x.range} onChange={(range) => setException(i, { range })} />}
            <button type="button" className="link" onClick={() => setExceptions(exceptions.filter((_, n) => n !== i))}>Remove</button>
          </div>
        ))}
        <button type="button" className="button quiet" onClick={() => setExceptions([...exceptions, { date: "", off: true, range: NINE_TO_FIVE }])}>Add an exception</button>
      </section>
      <div><button className="button">Save availability</button></div>
    </ActionForm>
  );
}
