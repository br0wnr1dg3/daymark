"use client";

import { useState } from "react";
import { saveEvent } from "@/app/actions";
import {
  ASSIGNMENTS, COLORS, type Color, CURRENCIES, type EventType, LOCATIONS, type LocationKind, type Question, REMINDERS, REPEATS, type ScheduleRow, SHAPES, type Shape,
} from "@/lib/types";
import { ActionForm, Field } from "./forms";
import { Mark } from "./Mark";

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

type Props = {
  event?: EventType; base: string; schedules: ScheduleRow[]; canCharge: boolean; price: number;
  /** Set for a team's event type. */
  team?: { id: number; members: { id: number; name: string }[]; hosts: number[] };
};

export function EventForm({ event, base, schedules, canCharge, price, team }: Props) {
  const [repeat, setRepeat] = useState(event?.repeat_every ?? "");
  const [seats, setSeats] = useState(event?.seats ?? 1);
  const reminders = event ? (JSON.parse(event.reminders) as number[]) : [1440];
  const [slug, setSlug] = useState(event?.slug ?? "");
  const [ownSlug, setOwnSlug] = useState(Boolean(event));
  const [shape, setShape] = useState<Shape>(event?.shape ?? "ball");
  const [color, setColor] = useState<Color>(event?.color ?? "navy");
  const [kind, setKind] = useState<LocationKind>(event?.location_kind ?? "video");
  const [questions, setQuestions] = useState<Question[]>(event ? (JSON.parse(event.questions) as Question[]) : []);
  const edit = (i: number, change: Partial<Question>) => setQuestions(questions.map((q, n) => (n === i ? { ...q, ...change } : q)));
  const number = (name: string, value: number, min: number, max: number) => <input name={name} type="number" defaultValue={value} min={min} max={max} required />;

  return (
    <ActionForm action={saveEvent} className="sections">
      {event && <input type="hidden" name="id" value={event.id} />}
      {team && <input type="hidden" name="team_id" value={team.id} />}
      <input type="hidden" name="questions" value={JSON.stringify(questions)} />

      <section>
        <h2>Basics</h2>
        <Field label="Title"><input name="title" defaultValue={event?.title} required maxLength={100} onChange={(e) => { if (!ownSlug) setSlug(slugify(e.target.value)); }} /></Field>
        <Field label="Link" hint={base + (slug || "…")}><input name="slug" value={slug} required maxLength={60} autoCapitalize="none" onChange={(e) => { setOwnSlug(true); setSlug(e.target.value); }} /></Field>
        <Field label="Description" hint="Guests see this before they pick a time."><textarea name="description" rows={3} maxLength={1000} defaultValue={event?.description} /></Field>
        <Field label="Length in minutes">{number("duration", event?.duration ?? 30, 5, 720)}</Field>
        <label className="check"><input type="checkbox" name="active" defaultChecked={event ? Boolean(event.active) : true} /> People can book this</label>
      </section>

      {team && (
        <section>
          <h2>Hosts</h2>
          <fieldset className="choices"><legend className="field-label">Who takes these bookings</legend>
            {team.members.map((m) => <label className="check" key={m.id}><input type="checkbox" name="hosts" value={m.id} defaultChecked={event ? team.hosts.includes(m.id) : true} /> {m.name}</label>)}
          </fieldset>
          <Field label="Each booking goes to" hint="Times come from each host's default schedule.">
            <select name="assignment" defaultValue={event?.assignment ?? "round_robin"}>{Object.entries(ASSIGNMENTS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select>
          </Field>
        </section>
      )}

      <section>
        <h2>Sign</h2>
        <p className="soft">Guests see this on the booking page, so they know they have the right link.</p>
        <div className="sign-picker">
          <Mark shape={shape} color={color} />
          <div>
            <fieldset className="swatches"><legend className="field-label">Shape</legend>
              {SHAPES.map((s) => <label key={s} title={s}><input type="radio" name="shape" value={s} checked={s === shape} onChange={() => setShape(s)} aria-label={s} /><Mark shape={s} color={color} /></label>)}
            </fieldset>
            <fieldset className="swatches"><legend className="field-label">Color</legend>
              {COLORS.map((c) => <label key={c} title={c}><input type="radio" name="color" value={c} checked={c === color} onChange={() => setColor(c)} aria-label={c} /><Mark shape={shape} color={c} /></label>)}
            </fieldset>
          </div>
        </div>
      </section>

      <section>
        <h2>Where</h2>
        <Field label="Meeting place">
          <select name="location_kind" value={kind} onChange={(e) => setKind(e.target.value as LocationKind)}>{Object.entries(LOCATIONS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select>
        </Field>
        {(kind === "google_meet" || kind === "teams") && <p className="hint">This needs a {kind === "teams" ? "Microsoft" : "Google"} calendar in Settings that bookings are added to. Without one, guests get a video room instead.</p>}
        {(kind === "link" || kind === "place") && (
          <Field key={kind} label={kind === "link" ? "Meeting link" : "Address"}><input name="location_value" type={kind === "link" ? "url" : "text"} required maxLength={500} defaultValue={event?.location_kind === kind ? event.location_value : ""} /></Field>
        )}
      </section>

      <section>
        <h2>Availability</h2>
        {!team && schedules.length > 1 && (
          <Field label="Schedule"><select name="schedule_id" defaultValue={event?.schedule_id ?? 0}><option value={0}>Default ({schedules[0]!.name})</option>{schedules.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        )}
        <div className="grid">
          <Field label="Start a new slot every" hint="Minutes">{number("slot_step", event?.slot_step ?? 30, 5, 720)}</Field>
          <Field label="Most bookings per day" hint="0 means no limit">{number("daily_limit", event?.daily_limit ?? 0, 0, 100)}</Field>
          <Field label="Keep free before" hint="Minutes">{number("buffer_before", event?.buffer_before ?? 0, 0, 240)}</Field>
          <Field label="Keep free after" hint="Minutes">{number("buffer_after", event?.buffer_after ?? 0, 0, 240)}</Field>
          <Field label="Shortest notice" hint="Hours"><input name="notice_hours" type="number" step="any" min={0} max={720} required defaultValue={(event?.min_notice ?? 240) / 60} /></Field>
          <Field label="How far ahead" hint="Days">{number("max_days", event?.max_days ?? 60, 1, 365)}</Field>
        </div>
      </section>

      <section>
        <h2>Booking rules</h2>
        <label className="check"><input type="checkbox" name="approval" defaultChecked={Boolean(event?.approval)} /> I accept or decline each request</label>
        <div className="grid">
          <Field label="Guests per time" hint={seats > 1 ? "Several guests can join the same meeting." : "1 means private meetings."}><input name="seats" type="number" min={1} max={1000} required value={seats} onChange={(e) => setSeats(Number(e.target.value))} /></Field>
          <Field label="Guests can repeat it"><select name="repeat_every" value={repeat} onChange={(e) => setRepeat(e.target.value as typeof repeat)}><option value="">No</option>{Object.entries(REPEATS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></Field>
          {repeat ? <Field label="Most times in a row">{number("repeat_max", Math.max(2, event?.repeat_max ?? 4), 2, 52)}</Field> : <input type="hidden" name="repeat_max" value={1} />}
        </div>
      </section>

      <section>
        <h2>Price</h2>
        {canCharge ? (
          <>
            <div className="grid">
              <Field label="Price" hint="0 means free"><input name="price" type="number" step="any" min={0} required defaultValue={price} /></Field>
              <Field label="Currency"><select name="currency" defaultValue={event?.currency ?? "usd"}>{CURRENCIES.map((c) => <option key={c} value={c}>{c.toUpperCase()}</option>)}</select></Field>
            </div>
            <label className="check"><input type="checkbox" name="refund_on_cancel" defaultChecked={event ? Boolean(event.refund_on_cancel) : true} /> Refund guests who cancel</label>
            <p className="hint">Guests always get their money back when you cancel.</p>
          </>
        ) : (
          <><p className="soft">Connect Stripe in <a href="/settings#payments">Settings</a> to charge for bookings.</p><input type="hidden" name="price" value={0} /><input type="hidden" name="currency" value="usd" /><input type="hidden" name="refund_on_cancel" value="on" /></>
        )}
      </section>

      <section>
        <h2>Email reminders</h2>
        <fieldset className="choices"><legend className="field-label">Remind you and your guest</legend>
          {REMINDERS.map(([m, label]) => <label className="check" key={m}><input type="checkbox" name="reminders" value={m} defaultChecked={reminders.includes(m)} /> {label}</label>)}
        </fieldset>
      </section>

      <section>
        <h2>Questions for guests</h2>
        <p className="soft">Name and email are always asked.</p>
        {questions.map((q, i) => (
          <div className="question" key={i}>
            <input aria-label={`Question ${i + 1}`} value={q.label} maxLength={200} onChange={(e) => edit(i, { label: e.target.value })} />
            <label className="check"><input type="checkbox" checked={q.required} onChange={(e) => edit(i, { required: e.target.checked })} /> Required</label>
            <button type="button" className="link" onClick={() => setQuestions(questions.filter((_, n) => n !== i))}>Remove</button>
          </div>
        ))}
        {questions.length < 10 && <button type="button" className="button quiet" onClick={() => setQuestions([...questions, { label: "", required: false }])}>Add a question</button>}
      </section>

      <div><button className="button">{event ? "Save changes" : "Create event type"}</button></div>
    </ActionForm>
  );
}
