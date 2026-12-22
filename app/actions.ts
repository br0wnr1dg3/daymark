"use server";

import { randomBytes } from "node:crypto";
import { IANAZone } from "luxon";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { canSignUp, currentUser, endSession, hash as hashToken, requireUser, startSession } from "@/lib/auth";
import { answerRequest, BookingError, bookingHosts, cancelBooking, findBooking, newToken } from "@/lib/bookings";
import { fetchCalendar } from "@/lib/calendars";
import { all, get, run, tx } from "@/lib/db";
import { env } from "@/lib/env";
import { errorText, translator } from "@/lib/i18n";
import { allow } from "@/lib/limit";
import { guestLocale } from "@/lib/locale";
import { notify } from "@/lib/notify";
import { toMinor } from "@/lib/money";
import { hashPassword, verifyPassword } from "@/lib/password";
import { abandonCheckout, checkKey, refund, takesPayments } from "@/lib/payments";
import { encrypt } from "@/lib/secrets";
import { findInvite, isOwner, manageableEvent, slugTaken } from "@/lib/teams";
import { ASSIGNMENTS, COLORS, CURRENCIES, type EventType, LOCATIONS, REPEATS, type Repeat, SHAPES, type User } from "@/lib/types";

export type Result = { error?: string; ok?: string };

const RESERVED = new Set(["api", "login", "setup", "bookings", "booking", "events", "availability", "settings", "feed", "embed", "admin", "teams", "invite", "icon", "favicon"]);
const text = (max: number) => z.string().trim().max(max);
const timezone = z.string().refine((zone) => IANAZone.isValidZone(zone), "Choose a time zone from the list.");
const username = text(40).toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]+$/, "Use at least two letters, numbers or hyphens for your link name.")
  .refine((name) => !RESERVED.has(name), "That link name is reserved. Pick another one.");
const email = text(200).toLowerCase().pipe(z.email("Enter a valid email address."));
const password = z.string().min(10, "Use at least 10 characters for the password.").max(200);
const whole = (min: number, max: number, label: string) =>
  z.coerce.number({ error: `${label} must be a number.` }).int(`${label} must be a whole number.`)
    .min(min, `${label} must be at least ${min}.`).max(max, `${label} can't be more than ${max}.`);

const problem = (error: z.ZodError): Result => ({ error: error.issues[0]?.message ?? "Check the form and try again." });
const isDuplicate = (error: unknown) => error instanceof Error && error.message.includes("UNIQUE constraint failed");

// ---------- Account ----------

export async function signUp(form: FormData): Promise<Result> {
  const inviteToken = String(form.get("invite") ?? "");
  const allowed = () => canSignUp() || Boolean(inviteToken && findInvite(inviteToken));
  if (!allowed()) return { error: "Sign-ups are closed on this server." };
  const parsed = z.object({ name: text(80).min(1, "Enter your name."), username, email, password, timezone }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return problem(parsed.error);
  const input = parsed.data;
  const hash = await hashPassword(input.password);
  let id: number;
  try {
    id = tx(() => {
      // Checked again inside the lock, so two people can't both claim a new server.
      if (!allowed()) throw new BookingError("Sign-ups are closed on this server.");
      if (slugTaken(input.username)) throw new BookingError("That email or link name is already in use.");
      const { lastInsertRowid } = run(
        "INSERT INTO users (username, email, name, password_hash, timezone, feed_token, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        input.username, input.email, input.name, hash, input.timezone, newToken(), Date.now(),
      );
      const userId = Number(lastInsertRowid);
      const { lastInsertRowid: schedule } = run("INSERT INTO schedules (user_id, name, is_default) VALUES (?, 'Working hours', 1)", userId);
      for (let day = 1; day <= 5; day++) run("INSERT INTO schedule_hours VALUES (?, ?, 540, 1020)", schedule, day);
      if (inviteToken) joinTeam(inviteToken, userId);
      const addEvent = (slug: string, title: string, shape: string, color: string, duration: number) =>
        run(
          "INSERT INTO event_types (user_id, slug, title, shape, color, duration, slot_step, location_kind) VALUES (?, ?, ?, ?, ?, ?, ?, 'video')",
          userId, slug, title, shape, color, duration, duration,
        );
      addEvent("15min", "Quick call", "triangle", "red", 15);
      addEvent("30min", "30 minute meeting", "diamond", "green", 30);
      return userId;
    });
  } catch (error) {
    if (error instanceof BookingError) return { error: error.message };
    if (isDuplicate(error)) return { error: "That email or link name is already in use." };
    throw error;
  }
  await startSession(id);
  redirect(inviteToken ? "/teams" : "/events");
}

const DUMMY_HASH = `${"0".repeat(32)}:${"0".repeat(64)}`;

export async function logIn(form: FormData): Promise<Result> {
  const address = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 200);
  if (!allow(`login:${address}`, 10, 15 * 60_000)) return { error: "Too many attempts. Try again in 15 minutes." };
  const user = get<User>("SELECT * FROM users WHERE email = ?", address);
  // Hash even when there is no such user, so timing doesn't reveal which emails exist.
  const valid = await verifyPassword(String(form.get("password") ?? "").slice(0, 200), user?.password_hash ?? DUMMY_HASH);
  if (!user || !valid) return { error: "That email and password don't match." };
  await startSession(user.id);
  const next = String(form.get("next") ?? "");
  redirect(/^\/invite\/[\w-]+$/.test(next) ? next : "/bookings");
}

export async function logOut() {
  await endSession();
  redirect("/login");
}

export async function saveProfile(form: FormData): Promise<Result> {
  const user = await requireUser();
  const parsed = z.object({ name: text(80).min(1, "Enter your name."), username, email, timezone, bio: text(500) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return problem(parsed.error);
  const p = parsed.data;
  if (slugTaken(p.username, { userId: user.id })) return { error: "That email or link name is already in use." };
  try {
    run("UPDATE users SET name = ?, username = ?, email = ?, timezone = ?, bio = ? WHERE id = ?", p.name, p.username, p.email, p.timezone, p.bio, user.id);
  } catch (error) {
    if (isDuplicate(error)) return { error: "That email or link name is already in use." };
    throw error;
  }
  revalidatePath("/", "layout");
  return { ok: "Profile saved" };
}

export async function changePassword(form: FormData): Promise<Result> {
  const user = await requireUser();
  if (!allow(`password:${user.id}`, 10, 15 * 60_000)) return { error: "Too many attempts. Try again in 15 minutes." };
  const next = password.safeParse(form.get("next"));
  if (!next.success) return problem(next.error);
  if (!(await verifyPassword(String(form.get("current") ?? "").slice(0, 200), user.password_hash))) return { error: "The current password is wrong." };
  run("UPDATE users SET password_hash = ? WHERE id = ?", await hashPassword(next.data), user.id);
  run("DELETE FROM sessions WHERE user_id = ?", user.id);
  await startSession(user.id);
  return { ok: "Password changed. Other devices are logged out." };
}

// ---------- Event types ----------

const eventSchema = z.object({
  title: text(100).min(1, "Give the event type a title."),
  slug: text(60).toLowerCase().regex(/^[a-z0-9][a-z0-9-]*$/, "Use letters, numbers and hyphens for the link."),
  description: text(1000),
  shape: z.enum(SHAPES),
  color: z.enum(COLORS),
  duration: whole(5, 720, "Length"),
  slot_step: whole(5, 720, "The gap between start times"),
  buffer_before: whole(0, 240, "Time before"),
  buffer_after: whole(0, 240, "Time after"),
  notice_hours: z.coerce.number({ error: "Notice must be a number." }).min(0, "Notice can't be negative.").max(720, "Notice can't be more than 720 hours."),
  max_days: whole(1, 365, "Days ahead"),
  daily_limit: whole(0, 100, "The daily limit"),
  location_kind: z.enum(Object.keys(LOCATIONS) as [keyof typeof LOCATIONS]),
  location_value: text(500).default(""),
  schedule_id: z.coerce.number().int().default(0),
  assignment: z.enum(Object.keys(ASSIGNMENTS) as [keyof typeof ASSIGNMENTS]).optional(),
  seats: whole(1, 1000, "Guests per time"),
  price: z.coerce.number({ error: "Price must be a number." }).min(0, "Price can't be negative.").max(100_000, "That price is too high."),
  currency: z.enum(CURRENCIES),
  repeat_every: z.enum(["", ...(Object.keys(REPEATS) as Repeat[])]),
  repeat_max: whole(1, 52, "The number of repeats"),
  questions: z.string().max(10_000)
    .transform((value, ctx) => {
      try { return JSON.parse(value) as unknown; } catch { ctx.addIssue({ code: "custom", message: "Check the questions." }); return z.NEVER; }
    })
    .pipe(z.array(z.object({ label: text(200).min(1, "Write the question, or remove it."), required: z.boolean() })).max(10, "Ask 10 questions at most.")),
});

export async function saveEvent(form: FormData): Promise<Result> {
  const user = await requireUser();
  const parsed = eventSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return problem(parsed.error);
  const e = parsed.data;
  if (e.location_kind === "link" && !/^https?:\/\/\S+$/i.test(e.location_value)) return { error: "Enter a meeting link that starts with https://." };
  if (e.location_kind === "place" && !e.location_value) return { error: "Enter the address." };

  const id = Number(form.get("id") || 0);
  const existing = id ? manageableEvent(user.id, id) : undefined;
  if (id && !existing) return { error: "You can't edit this event type." };
  const teamId = existing ? existing.team_id : Number(form.get("team_id") || 0) || null;
  if (teamId && !isOwner(user.id, teamId)) return { error: "Only team owners can change its event types." };

  const members = new Set(all<{ user_id: number }>("SELECT user_id FROM team_members WHERE team_id = ?", teamId ?? 0).map((m) => m.user_id));
  const hosts = [...new Set(form.getAll("hosts").map(Number))].filter((h) => members.has(h));
  if (teamId && !hosts.length) return { error: "Choose at least one host." };
  const assignment = teamId ? (e.assignment ?? "round_robin") : "solo";
  const approval = form.get("approval") === "on";
  const price = toMinor(e.price, e.currency);
  // Changing someone else's price keeps the money going to them.
  const payee = existing?.price && existing.payee_id ? existing.payee_id : user.id;
  if (price && !takesPayments(payee)) return { error: "Connect Stripe in Settings before you set a price." };
  if (price && approval) return { error: "A paid event type can't also need approval." };
  if (price && e.repeat_every) return { error: "A paid event type can't repeat." };
  if (e.seats > 1 && assignment === "round_robin") return { error: "Group events need every host together, not a round robin." };
  if (!teamId && e.schedule_id && !get("SELECT 1 FROM schedules WHERE id = ? AND user_id = ?", e.schedule_id, user.id)) return { error: "Choose one of your schedules." };
  const reminders = [...new Set(form.getAll("reminders").map(Number))].filter((m) => Number.isInteger(m) && m >= 5 && m <= 10080);

  const values: Partial<EventType> = {
    title: e.title, slug: e.slug, description: e.description, shape: e.shape, color: e.color, duration: e.duration, slot_step: e.slot_step,
    buffer_before: e.buffer_before, buffer_after: e.buffer_after, min_notice: Math.round(e.notice_hours * 60), max_days: e.max_days,
    daily_limit: e.daily_limit, location_kind: e.location_kind, location_value: e.location_value, questions: JSON.stringify(e.questions),
    active: form.get("active") === "on" ? 1 : 0, schedule_id: teamId ? null : e.schedule_id || null, assignment, approval: approval ? 1 : 0,
    seats: e.seats, price, currency: e.currency, payee_id: price ? payee : null, refund_on_cancel: form.get("refund_on_cancel") === "on" ? 1 : 0,
    repeat_every: e.repeat_every, repeat_max: e.repeat_every ? Math.max(2, e.repeat_max) : 1, reminders: JSON.stringify(reminders),
    ...(existing ? {} : { user_id: teamId ? null : user.id, team_id: teamId }),
  };
  const columns = Object.keys(values);
  try {
    tx(() => {
      const eventId = existing
        ? (run(`UPDATE event_types SET ${columns.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`, ...(Object.values(values) as (string | number | null)[]), id), id)
        : run(`INSERT INTO event_types (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`, ...(Object.values(values) as (string | number | null)[])).lastInsertRowid;
      run("DELETE FROM event_hosts WHERE event_type_id = ?", eventId);
      if (teamId) for (const host of hosts) run("INSERT INTO event_hosts VALUES (?, ?)", eventId, host);
    });
  } catch (error) {
    if (isDuplicate(error)) return { error: "There is already an event type with that link." };
    throw error;
  }
  revalidatePath("/events");
  redirect("/events");
}

export async function deleteEvent(form: FormData): Promise<Result> {
  const user = await requireUser();
  const event = manageableEvent(user.id, Number(form.get("id")));
  if (!event) return { error: "You can't delete this event type." };
  run("DELETE FROM event_types WHERE id = ?", event.id);
  redirect("/events");
}

// ---------- Availability ----------

const minutes = z.number().int().min(0).max(1440);
const range = z.object({ start: minutes, end: minutes }).refine((r) => r.start < r.end, "Each end time must be later than its start time.");
const availabilitySchema = z.object({
  weekly: z.array(z.array(range).max(10)).length(7),
  overrides: z.array(z.object({ date: z.iso.date("Choose a date for each exception."), range: range.nullable() })).max(400),
});

export async function saveAvailability(form: FormData): Promise<Result> {
  const user = await requireUser();
  let json: unknown;
  try { json = JSON.parse(String(form.get("data"))); } catch { return { error: "Check the form and try again." }; }
  const parsed = availabilitySchema.safeParse(json);
  if (!parsed.success) return problem(parsed.error);
  const id = Number(form.get("schedule_id"));
  const name = text(60).min(1, "Name this schedule.").safeParse(form.get("name"));
  if (!name.success) return problem(name.error);
  if (!get("SELECT 1 FROM schedules WHERE id = ? AND user_id = ?", id, user.id)) return { error: "That schedule no longer exists." };
  tx(() => {
    run("UPDATE schedules SET name = ? WHERE id = ?", name.data, id);
    run("DELETE FROM schedule_hours WHERE schedule_id = ?", id);
    parsed.data.weekly.forEach((ranges, i) => {
      for (const r of ranges) run("INSERT INTO schedule_hours VALUES (?, ?, ?, ?)", id, i + 1, r.start, r.end);
    });
    run("DELETE FROM schedule_overrides WHERE schedule_id = ?", id);
    for (const o of parsed.data.overrides) {
      run("INSERT INTO schedule_overrides VALUES (?, ?, ?, ?)", id, o.date, o.range?.start ?? null, o.range?.end ?? null);
    }
  });
  revalidatePath("/availability");
  return { ok: "Availability saved" };
}

export async function addSchedule(): Promise<Result> {
  const user = await requireUser();
  const count = all("SELECT 1 FROM schedules WHERE user_id = ?", user.id).length;
  if (count >= 20) return { error: "You can have up to 20 schedules." };
  const id = tx(() => {
    const { lastInsertRowid } = run("INSERT INTO schedules (user_id, name) VALUES (?, ?)", user.id, `Schedule ${count + 1}`);
    for (let day = 1; day <= 5; day++) run("INSERT INTO schedule_hours VALUES (?, ?, 540, 1020)", lastInsertRowid, day);
    return lastInsertRowid;
  });
  redirect(`/availability?schedule=${id}`);
}

export async function makeDefaultSchedule(form: FormData): Promise<Result> {
  const user = await requireUser();
  const id = Number(form.get("id"));
  if (!get("SELECT 1 FROM schedules WHERE id = ? AND user_id = ?", id, user.id)) return { error: "That schedule no longer exists." };
  run("UPDATE schedules SET is_default = (id = ?) WHERE user_id = ?", id, user.id);
  revalidatePath("/availability");
  return { ok: "This is now your default schedule" };
}

export async function deleteSchedule(form: FormData): Promise<Result> {
  const user = await requireUser();
  run("DELETE FROM schedules WHERE id = ? AND user_id = ? AND is_default = 0", Number(form.get("id")), user.id);
  redirect("/availability");
}

// ---------- Teams ----------

const teamSchema = z.object({ name: text(80).min(1, "Name the team."), slug: username, bio: text(500).default("") });

export async function saveTeam(form: FormData): Promise<Result> {
  const user = await requireUser();
  const parsed = teamSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return problem(parsed.error);
  const { name, slug, bio } = parsed.data;
  const id = Number(form.get("id") || 0);
  if (id && !isOwner(user.id, id)) return { error: "Only team owners can change this." };
  const saved = tx(() => {
    if (slugTaken(slug, { teamId: id })) return;
    if (id) { run("UPDATE teams SET name = ?, slug = ?, bio = ? WHERE id = ?", name, slug, bio, id); return id; }
    const { lastInsertRowid } = run("INSERT INTO teams (name, slug, bio) VALUES (?, ?, ?)", name, slug, bio);
    run("INSERT INTO team_members VALUES (?, ?, 'owner')", lastInsertRowid, user.id);
    return lastInsertRowid;
  });
  if (!saved) return { error: "That link name is already in use." };
  if (!id) redirect(`/teams/${saved}`);
  revalidatePath(`/teams/${id}`);
  return { ok: "Team saved" };
}

export async function deleteTeam(form: FormData): Promise<Result> {
  const user = await requireUser();
  const id = Number(form.get("id"));
  if (!isOwner(user.id, id)) return { error: "Only team owners can delete it." };
  run("DELETE FROM teams WHERE id = ?", id);
  redirect("/teams");
}

/** Returns a link that lets one person join within a week. */
export async function createInvite(teamId: number): Promise<{ url?: string; error?: string }> {
  const user = await requireUser();
  if (!isOwner(user.id, Number(teamId))) return { error: "Only team owners can invite people." };
  const token = newToken();
  run("DELETE FROM team_invites WHERE expires_at < ?", Date.now());
  run("INSERT INTO team_invites VALUES (?, ?, ?)", hashToken(token), Number(teamId), Date.now() + 7 * 86_400_000);
  return { url: `${env.appUrl}/invite/${token}` };
}

/** Uses up an invite. Call it inside a transaction. */
function joinTeam(token: string, userId: number | bigint) {
  const team = findInvite(token);
  if (!team) return;
  run("INSERT OR IGNORE INTO team_members VALUES (?, ?, 'member')", team.id, userId);
  run("DELETE FROM team_invites WHERE token_hash = ?", hashToken(token));
  return team;
}

export async function acceptInvite(form: FormData): Promise<Result> {
  const user = await requireUser();
  const token = String(form.get("token"));
  const team = tx(() => joinTeam(token, user.id));
  if (!team) return { error: "This invite has expired or was already used. Ask for a new one." };
  redirect(`/teams/${team.id}`);
}

const lastOwner = (teamId: number, userId: number) =>
  isOwner(userId, teamId) && all("SELECT 1 FROM team_members WHERE team_id = ? AND role = 'owner'", teamId).length === 1;

export async function removeMember(form: FormData): Promise<Result> {
  const user = await requireUser();
  const teamId = Number(form.get("team_id")), memberId = Number(form.get("user_id"));
  if (memberId !== user.id && !isOwner(user.id, teamId)) return { error: "Only team owners can remove people." };
  const error = tx(() => {
    if (lastOwner(teamId, memberId)) return "Make someone else an owner first.";
    run("DELETE FROM team_members WHERE team_id = ? AND user_id = ?", teamId, memberId);
    run("DELETE FROM event_hosts WHERE user_id = ? AND event_type_id IN (SELECT id FROM event_types WHERE team_id = ?)", memberId, teamId);
  });
  if (error) return { error };
  if (memberId === user.id) redirect("/teams");
  revalidatePath(`/teams/${teamId}`);
  return {};
}

export async function changeRole(form: FormData): Promise<Result> {
  const user = await requireUser();
  const teamId = Number(form.get("team_id")), memberId = Number(form.get("user_id"));
  const role = form.get("role") === "owner" ? "owner" : "member";
  if (!isOwner(user.id, teamId)) return { error: "Only team owners can change roles." };
  if (role === "member" && lastOwner(teamId, memberId)) return { error: "A team needs at least one owner." };
  run("UPDATE team_members SET role = ? WHERE team_id = ? AND user_id = ?", role, teamId, memberId);
  revalidatePath(`/teams/${teamId}`);
  return {};
}

// ---------- Connections ----------

export async function saveAccountCalendars(form: FormData): Promise<Result> {
  const user = await requireUser();
  const checks = new Set(form.getAll("checks").map(Number));
  const target = Number(form.get("target") || 0);
  tx(() => {
    for (const c of all<{ id: number; writable: number }>("SELECT c.id, c.writable FROM account_calendars c JOIN accounts a ON a.id = c.account_id WHERE a.user_id = ?", user.id)) {
      run("UPDATE account_calendars SET checks = ?, target = ? WHERE id = ?", checks.has(c.id) ? 1 : 0, c.id === target && c.writable ? 1 : 0, c.id);
    }
  });
  revalidatePath("/settings");
  return { ok: "Calendars saved" };
}

export async function disconnectAccount(form: FormData): Promise<Result> {
  const user = await requireUser();
  run("DELETE FROM accounts WHERE id = ? AND user_id = ?", Number(form.get("id")), user.id);
  revalidatePath("/settings");
  return {};
}

export async function connectStripe(form: FormData): Promise<Result> {
  const user = await requireUser();
  const key = String(form.get("api_key") ?? "").trim(), secret = String(form.get("webhook_secret") ?? "").trim();
  if (!/^(rk|sk)_(test|live)_\w+$/.test(key)) return { error: "Paste a Stripe key that starts with rk_." };
  if (!/^whsec_\S+$/.test(secret)) return { error: "Paste the webhook signing secret. It starts with whsec_." };
  try { await checkKey(key); } catch { return { error: "Stripe rejected that key. Check that it's active and can write Checkout Sessions." }; }
  run("INSERT INTO stripe_accounts VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET api_key = excluded.api_key, webhook_secret = excluded.webhook_secret", user.id, encrypt(key), encrypt(secret));
  revalidatePath("/settings");
  return { ok: "Stripe connected" };
}

export async function disconnectStripe(): Promise<Result> {
  const user = await requireUser();
  if (get("SELECT 1 FROM event_types WHERE payee_id = ? AND price > 0", user.id)) return { error: "Some event types still have a price. Make them free first." };
  if (get("SELECT 1 FROM bookings WHERE payee_id = ? AND (status = 'awaiting_payment' OR payment_status = 'refund_due')", user.id)) return { error: "A payment or refund is still in progress. Try again later." };
  run("DELETE FROM stripe_accounts WHERE user_id = ?", user.id);
  revalidatePath("/settings");
  return {};
}

export async function addCalendar(form: FormData): Promise<Result> {
  const user = await requireUser();
  const parsed = z.object({ name: text(80).min(1, "Name this calendar."), url: text(2000).min(1, "Paste the calendar's iCal link.") }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return problem(parsed.error);
  if (all("SELECT 1 FROM calendars WHERE user_id = ?", user.id).length >= 10) return { error: "You can connect up to 10 calendars." };
  let body: string;
  try {
    body = await fetchCalendar(parsed.data.url);
  } catch (error) {
    const reason = error instanceof Error && /status|private|https|large|redirects/.test(error.message) ? ` ${error.message}` : "";
    return { error: `Couldn't read a calendar from that link.${reason}` };
  }
  run("INSERT INTO calendars (user_id, name, url, body, fetched_at) VALUES (?, ?, ?, ?, ?)", user.id, parsed.data.name, parsed.data.url, body, Date.now());
  revalidatePath("/settings");
  return { ok: "Calendar connected" };
}

export async function removeCalendar(form: FormData): Promise<Result> {
  const user = await requireUser();
  run("DELETE FROM calendars WHERE id = ? AND user_id = ?", Number(form.get("id")), user.id);
  revalidatePath("/settings");
  return {};
}

export async function resetFeed(): Promise<Result> {
  const user = await requireUser();
  run("UPDATE users SET feed_token = ? WHERE id = ?", newToken(), user.id);
  revalidatePath("/settings");
  return { ok: "New link created. The old one no longer works." };
}

export async function addWebhook(form: FormData): Promise<Result> {
  const user = await requireUser();
  const url = String(form.get("url") ?? "").trim();
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url) || url.length > 2000) return { error: "Enter an address that starts with https://." };
  if (all("SELECT 1 FROM webhooks WHERE user_id = ?", user.id).length >= 10) return { error: "You can add up to 10 webhooks." };
  run("INSERT INTO webhooks (user_id, url, secret) VALUES (?, ?, ?)", user.id, url, `dm_${randomBytes(24).toString("hex")}`);
  revalidatePath("/settings");
  return { ok: "Webhook added" };
}

export async function removeWebhook(form: FormData): Promise<Result> {
  const user = await requireUser();
  run("DELETE FROM webhooks WHERE id = ? AND user_id = ?", Number(form.get("id")), user.id);
  revalidatePath("/settings");
  return {};
}

// ---------- Bookings ----------

const isHost = async (bookingId: number) => {
  const user = await currentUser();
  return Boolean(user && bookingHosts(bookingId).some((h) => h.id === user.id));
};

/** Holding the booking's secret link is what authorises this. Guests have no account. */
export async function cancelByToken(form: FormData): Promise<Result> {
  const token = String(form.get("token") ?? "");
  const booking = findBooking(token);
  if (!booking) return { error: "Booking not found." };
  try {
    const cancelled = cancelBooking(token, String(form.get("reason") ?? "").trim().slice(0, 500), {
      wholeSeries: form.get("series") === "on", byHost: await isHost(booking.id),
    });
    after(async () => {
      for (const b of cancelled) if (b.payment_status === "refund_due") await refund(b.token).catch((e) => console.error(`Refund for booking ${b.id} will be retried:`, e.message));
      await notify("cancelled", cancelled);
    });
  } catch (error) {
    if (error instanceof BookingError) return { error: errorText(translator(await guestLocale()), error) };
    throw error;
  }
  revalidatePath(`/booking/${token}`);
  revalidatePath("/bookings");
  return {};
}

export async function giveUpHold(form: FormData): Promise<Result> {
  const token = String(form.get("token") ?? "");
  const booking = findBooking(token);
  if (booking?.status === "awaiting_payment") {
    try { await abandonCheckout(booking); } catch { return { error: translator(await guestLocale())("unavailable") }; }
  }
  revalidatePath(`/booking/${token}`);
  return {};
}

export async function answerBooking(form: FormData): Promise<Result> {
  const user = await requireUser();
  const approve = form.get("answer") === "accept";
  try {
    const answered = answerRequest(user.id, Number(form.get("id")), approve, String(form.get("reason") ?? "").trim().slice(0, 500));
    after(() => notify(approve ? "created" : "declined", answered));
  } catch (error) {
    if (error instanceof BookingError) return { error: error.message };
    throw error;
  }
  revalidatePath("/bookings");
  return {};
}
