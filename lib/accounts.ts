import { randomBytes } from "node:crypto";
import { all, get, run, tx } from "./db";
import { env } from "./env";
import { ownUid } from "./ics";
import { ProviderError, providers, requestTokens, type Tokens } from "./providers";
import { decrypt, encrypt } from "./secrets";
import type { Interval } from "./slots";
import type { Account, AccountCalendar, Answer, Booking, Provider, User } from "./types";

const cache = new Map<string, { at: number; busy: Promise<Interval[]> }>();

// ---------- Tokens ----------

const refreshing = new Map<number, Promise<string>>();

async function refresh(account: Account): Promise<string> {
  try {
    const tokens = await requestTokens(account.provider, { grant_type: "refresh_token", refresh_token: decrypt(account.refresh_token) });
    // Microsoft hands out a new refresh token each time. Google keeps the old one.
    run("UPDATE accounts SET access_token = ?, refresh_token = ?, expires_at = ?, error = '' WHERE id = ?",
      encrypt(tokens.access), tokens.refresh ? encrypt(tokens.refresh) : account.refresh_token, tokens.expiresAt, account.id);
    return tokens.access;
  } catch (error) {
    if (error instanceof ProviderError && error.message === "invalid_grant") {
      run("UPDATE accounts SET error = 'Access was revoked or has expired. Connect it again.' WHERE id = ?", account.id);
    }
    throw error;
  }
}

/** Runs fn with a valid access token, refreshing it first, or once more if the provider rejects it. */
async function withToken<T>(accountId: number, fn: (token: string, account: Account) => Promise<T>): Promise<T> {
  const load = () => {
    const account = get<Account>("SELECT * FROM accounts WHERE id = ?", accountId);
    if (!account) throw new Error("That account is no longer connected.");
    return account;
  };
  const renew = () => {
    const pending = refreshing.get(accountId) ?? refresh(load()).finally(() => refreshing.delete(accountId));
    refreshing.set(accountId, pending);
    return pending;
  };
  const account = load();
  const token = account.expires_at < Date.now() + 60_000 ? await renew() : decrypt(account.access_token);
  try {
    return await fn(token, account);
  } catch (error) {
    if (error instanceof ProviderError && error.status === 401) return fn(await renew(), account);
    throw error;
  }
}

export async function connectAccount(userId: number, provider: Provider, tokens: Tokens): Promise<void> {
  // SQLite reuses ids, so a new calendar could otherwise inherit a removed one's cached times.
  cache.clear();
  const client = providers[provider];
  const [email, calendars] = await Promise.all([client.email(tokens.access), client.calendars(tokens.access)]);
  tx(() => {
    const existing = get<Account>("SELECT * FROM accounts WHERE user_id = ? AND provider = ? AND email = ?", userId, provider, email);
    if (!tokens.refresh && !existing) throw new Error("No refresh token returned");
    const refreshToken = tokens.refresh ? encrypt(tokens.refresh) : existing!.refresh_token;
    run(`INSERT INTO accounts (user_id, provider, email, access_token, refresh_token, expires_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, provider, email) DO UPDATE SET access_token = excluded.access_token, refresh_token = excluded.refresh_token,
         expires_at = excluded.expires_at, error = ''`, userId, provider, email, encrypt(tokens.access), refreshToken, tokens.expiresAt);
    const { id } = get<Account>("SELECT * FROM accounts WHERE user_id = ? AND provider = ? AND email = ?", userId, provider, email)!;
    const hasTarget = Boolean(targetCalendar(userId));
    for (const c of calendars) {
      const primary = c.primary ? 1 : 0;
      run(`INSERT INTO account_calendars (account_id, external_id, name, writable, checks, target) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (account_id, external_id) DO UPDATE SET name = excluded.name, writable = excluded.writable`,
        id, c.id, c.name, c.writable ? 1 : 0, primary, primary && c.writable && !hasTarget ? 1 : 0);
    }
  });
}

export const targetCalendar = (userId: number) =>
  get<AccountCalendar & { provider: Provider }>(
    "SELECT c.*, a.provider FROM account_calendars c JOIN accounts a ON a.id = c.account_id WHERE a.user_id = ? AND c.target = 1", userId);

// ---------- Busy time ----------

/**
 * Busy time from the host's connected accounts. Throws if any calendar can't be read,
 * because treating an unreadable calendar as free would double-book the host.
 */
export async function accountBusy(host: User, from: number, to: number, fresh: boolean): Promise<Interval[]> {
  const calendars = all<AccountCalendar>(
    "SELECT c.* FROM account_calendars c JOIN accounts a ON a.id = c.account_id WHERE a.user_id = ? AND c.checks = 1", host.id);
  if (!calendars.length) return [];
  const own = new Set(all<{ external_id: string }>("SELECT external_id FROM calendar_events WHERE user_id = ? AND external_id != ''", host.id).map((e) => e.external_id));
  for (const [key, entry] of cache) if (Date.now() - entry.at > 60_000) cache.delete(key);
  const lists = await Promise.all(calendars.map((calendar) => {
    // Rounded so that requests for the same month share an entry.
    const hour = 3_600_000;
    const start = Math.floor(from / hour) * hour, end = Math.ceil(to / hour) * hour;
    const key = `${calendar.id}:${start}:${end}:${host.timezone}`;
    const hit = cache.get(key);
    if (hit && !fresh) return hit.busy;
    const busy = withToken(calendar.account_id, (token, account) =>
      providers[account.provider].busy(token, calendar.external_id, start, end, host.timezone, (id, uid) => own.has(id) || ownUid(uid, host.id)));
    cache.set(key, { at: Date.now(), busy });
    busy.catch(() => cache.delete(key));
    return busy;
  }));
  return lists.flat();
}

// ---------- Writing bookings to calendars ----------

type Written = { id: number; user_id: number; slot_key: string; calendar_id: number; request_id: string; external_id: string; attempts: number; next_at: number | null };
const RETRY = [1, 5, 30, 120, 720, 1440].map((m) => m * 60_000);
const running = new Map<string, Promise<void>>();

/**
 * Makes one host's calendar match the database for one meeting: creates, updates or deletes the event as needed.
 * Safe to call at any time and as often as you like. Failures are retried by the background jobs.
 */
export function syncMeeting(userId: number, slotKey: string): Promise<void> {
  const key = `${userId}:${slotKey}`;
  // One at a time per meeting. A call that arrives during another runs after it, so the newest state always wins.
  const next = (running.get(key) ?? Promise.resolve()).then(() => syncOnce(userId, slotKey));
  running.set(key, next);
  return next.finally(() => { if (running.get(key) === next) running.delete(key); });
}

async function syncOnce(userId: number, slotKey: string) {
  const bookings = all<Booking>(
    `SELECT b.* FROM bookings b JOIN booking_hosts h ON h.booking_id = b.id
     WHERE h.user_id = ? AND b.slot_key = ? AND b.status = 'confirmed' ORDER BY b.id`, userId, slotKey);
  const load = () => get<Written>("SELECT * FROM calendar_events WHERE user_id = ? AND slot_key = ?", userId, slotKey);
  let row = load();
  const first = bookings[0];
  if (!first) {
    if (!row) return;
  } else if (!row) {
    const target = targetCalendar(userId);
    if (!target) return;
    // Google limits event ids to the characters 0-9 and a-v, which hexadecimal fits.
    run("INSERT INTO calendar_events (user_id, slot_key, calendar_id, request_id) VALUES (?, ?, ?, ?)", userId, slotKey, target.id, randomBytes(16).toString("hex"));
    row = load()!;
  }
  const { id, request_id, external_id, attempts, calendar_id } = row!;
  const calendar = get<AccountCalendar>("SELECT * FROM account_calendars WHERE id = ?", calendar_id)!;
  try {
    await withToken(calendar.account_id, async (token, account) => {
      const client = providers[account.provider];
      if (!first) {
        // After a create that failed midway, the event may exist under the id we asked for.
        const remote = external_id || (account.provider === "google" && attempts > 0 ? request_id : "");
        if (remote) await client.remove(token, calendar.external_id, remote);
        run("DELETE FROM calendar_events WHERE id = ?", id);
        return;
      }
      const conference = first.user_id === userId && first.conference === CONFERENCE[account.provider];
      const event = {
        title: bookings.length > 1 ? `${first.title} (${bookings.length} guests)` : `${first.title}: ${first.guest_name}`,
        description: describe(bookings), location: first.location, start: first.start_at, end: first.end_at, conference,
      };
      const written = external_id
        ? await client.update(token, calendar.external_id, external_id, event)
        : await client.create(token, calendar.external_id, request_id, event);
      const waiting = conference && !first.location && !written.link;
      run("UPDATE calendar_events SET external_id = ?, attempts = ?, next_at = ? WHERE id = ?",
        written.id, waiting ? attempts + 1 : 0, waiting ? Date.now() + RETRY[0]! : null, id);
      if (conference && written.link) run("UPDATE bookings SET location = ? WHERE slot_key = ? AND location = ''", written.link, slotKey);
    });
  } catch (error) {
    if (error instanceof ProviderError && (error.status === 404 || error.status === 410)) {
      // The host deleted the event themselves. Respect that instead of putting it back.
      if (first) run("UPDATE calendar_events SET next_at = NULL WHERE id = ?", id);
      else run("DELETE FROM calendar_events WHERE id = ?", id);
      return;
    }
    console.error(`Writing meeting ${slotKey} to a calendar failed:`, error instanceof Error ? error.message : error);
    run("UPDATE calendar_events SET attempts = attempts + 1, next_at = ? WHERE id = ?", attempts < RETRY.length ? Date.now() + RETRY[attempts]! : null, id);
  }
}

const CONFERENCE = { google: "google_meet", microsoft: "teams" } as const;

const describe = (bookings: Booking[]) =>
  bookings.map((b) => [
    `${b.guest_name} <${b.guest_email}>`,
    ...(JSON.parse(b.answers) as Answer[]).map((a) => `${a.label}: ${a.value}`),
    `Move or cancel: ${env.appUrl}/booking/${b.token}`,
  ].join("\n")).join("\n\n");

/** Brings every host's calendar in line for a meeting, then makes sure guests have somewhere to meet. */
export async function syncAll(slotKey: string, hostIds: number[]) {
  await Promise.all(hostIds.map((id) => syncMeeting(id, slotKey)));
  const stuck = get<Booking>("SELECT * FROM bookings WHERE slot_key = ? AND status = 'confirmed' AND conference != '' AND location = ''", slotKey);
  if (!stuck) return;
  const row = get<Written>("SELECT * FROM calendar_events WHERE user_id = ? AND slot_key = ?", stuck.user_id, slotKey);
  const provider = targetCalendar(stuck.user_id)?.provider;
  // Meet links can take a moment, so allow a few tries. If the host can't make one at all, use a video room.
  if (!provider || CONFERENCE[provider] !== stuck.conference || !row || row.next_at === null || row.attempts >= 3) {
    run("UPDATE bookings SET location = ?, conference = '' WHERE slot_key = ? AND location = ''", videoRoom(), slotKey);
    await Promise.all(hostIds.map((id) => syncMeeting(id, slotKey)));
  }
}

export const videoRoom = () => `${env.videoBaseUrl}/daymark-${randomBytes(12).toString("hex")}`;
export const dueSyncs = () => all<Written>("SELECT * FROM calendar_events WHERE next_at <= ? LIMIT 50", Date.now());
