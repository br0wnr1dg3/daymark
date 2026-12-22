import { DateTime } from "luxon";
import { env } from "./env";
import type { Interval } from "./slots";
import type { Provider } from "./types";

/** An error answer from Google or Microsoft. */
export class ProviderError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export type Tokens = { access: string; refresh?: string; expiresAt: number };
export type RemoteCalendar = { id: string; name: string; writable: boolean; primary: boolean };
export type RemoteEvent = {
  title: string; description: string; location: string; start: number; end: number;
  /** Ask the provider for a Meet or Teams link. */
  conference: boolean;
};
export type Written = { id: string; link: string };
/** Tells the caller's own bookings apart from other events, by the provider's id or by iCal UID. */
export type IsOwn = (id: string, uid: string) => boolean;

type Client = {
  name: string;
  scopes: string;
  authorizeUrl: string;
  authorizeParams: Record<string, string>;
  tokenUrl: string;
  email(token: string): Promise<string>;
  calendars(token: string): Promise<RemoteCalendar[]>;
  busy(token: string, calendar: string, from: number, to: number, zone: string, isOwn: IsOwn): Promise<Interval[]>;
  /** requestId stays the same across retries, so a create that timed out but worked isn't repeated. */
  create(token: string, calendar: string, requestId: string, event: RemoteEvent): Promise<Written>;
  update(token: string, calendar: string, id: string, event: RemoteEvent): Promise<Written>;
  remove(token: string, calendar: string, id: string): Promise<void>;
};

async function call<T>(token: string, url: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const response = await fetch(url, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const text = await response.text();
  if (!response.ok) {
    let message = `Status ${response.status}`;
    try { message = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? message; } catch { /* Not JSON. */ }
    throw new ProviderError(response.status, message);
  }
  return (text ? JSON.parse(text) : undefined) as T;
}

const iso = (ms: number) => new Date(ms).toISOString();
const midnight = (date: string, zone: string) => DateTime.fromISO(date.slice(0, 10), { zone }).toMillis();

// ---------- Google ----------

const G = "https://www.googleapis.com/calendar/v3";
type GTime = { dateTime?: string; date?: string };
type GEvent = {
  id: string; iCalUID?: string; status?: string; transparency?: string; start?: GTime; end?: GTime; hangoutLink?: string;
  attendees?: { self?: boolean; responseStatus?: string }[];
};
const gBody = (e: RemoteEvent) => ({
  summary: e.title, description: e.description, start: { dateTime: iso(e.start) }, end: { dateTime: iso(e.end) },
  ...(e.conference ? {} : { location: e.location }),
});
const gWritten = (e: GEvent): Written => ({ id: e.id, link: e.hangoutLink ?? "" });
const gEvents = (calendar: string) => `${G}/calendars/${encodeURIComponent(calendar)}/events`;

const google: Client = {
  name: "Google",
  scopes: "openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
  // Google only returns a refresh token the first time unless consent is asked for again.
  authorizeParams: { access_type: "offline", prompt: "consent" },
  tokenUrl: "https://oauth2.googleapis.com/token",
  email: async (token) => (await call<{ email: string }>(token, "https://openidconnect.googleapis.com/v1/userinfo")).email,
  async calendars(token) {
    const { items = [] } = await call<{ items?: { id: string; summary: string; accessRole: string; primary?: boolean }[] }>(token, `${G}/users/me/calendarList?maxResults=250`);
    return items.filter((c) => c.accessRole !== "freeBusyReader").map((c) => ({
      id: c.id, name: c.summary, primary: Boolean(c.primary), writable: c.accessRole === "owner" || c.accessRole === "writer",
    }));
  },
  async busy(token, calendar, from, to, zone, isOwn) {
    const out: Interval[] = [];
    const query = new URLSearchParams({
      singleEvents: "true", maxResults: "2500", timeMin: iso(from), timeMax: iso(to),
      fields: "nextPageToken,items(id,iCalUID,status,transparency,start,end,attendees(self,responseStatus))",
    });
    let page: string | undefined;
    do {
      if (page) query.set("pageToken", page);
      const result = await call<{ items?: GEvent[]; nextPageToken?: string }>(token, `${gEvents(calendar)}?${query}`);
      for (const e of result.items ?? []) {
        if (e.status === "cancelled" || e.transparency === "transparent" || isOwn(e.id, e.iCalUID ?? "")) continue;
        if (e.attendees?.some((a) => a.self && a.responseStatus === "declined")) continue;
        const at = (t?: GTime) => (t?.dateTime ? Date.parse(t.dateTime) : t?.date ? midnight(t.date, zone) : NaN);
        const start = at(e.start), end = at(e.end);
        if (start < end) out.push({ start, end });
      }
      page = result.nextPageToken;
    } while (page);
    return out;
  },
  async create(token, calendar, requestId, event) {
    const conferenceData = event.conference ? { createRequest: { requestId, conferenceSolutionKey: { type: "hangoutsMeet" } } } : undefined;
    try {
      return gWritten(await call<GEvent>(token, `${gEvents(calendar)}?conferenceDataVersion=1&sendUpdates=none`, { method: "POST", body: { id: requestId, ...gBody(event), conferenceData } }));
    } catch (error) {
      // The id is already taken, so an earlier attempt did get through.
      if (error instanceof ProviderError && error.status === 409) return this.update(token, calendar, requestId, event);
      throw error;
    }
  },
  update: async (token, calendar, id, event) =>
    gWritten(await call<GEvent>(token, `${gEvents(calendar)}/${id}?conferenceDataVersion=1&sendUpdates=none`, { method: "PATCH", body: gBody(event) })),
  remove: (token, calendar, id) => call(token, `${gEvents(calendar)}/${id}?sendUpdates=none`, { method: "DELETE" }),
};

// ---------- Microsoft ----------

const M = "https://graph.microsoft.com/v1.0/me";
// Without this, an event's id changes when it is moved between folders.
const immutable = { Prefer: 'IdType="ImmutableId"' };
type MEvent = {
  id: string; iCalUId?: string; showAs?: string; isCancelled?: boolean; isAllDay?: boolean; responseStatus?: { response?: string };
  start: { dateTime: string }; end: { dateTime: string }; onlineMeeting?: { joinUrl?: string } | null;
};
const mBody = (e: RemoteEvent) => ({
  subject: e.title, body: { contentType: "text", content: e.description },
  start: { dateTime: iso(e.start).slice(0, 19), timeZone: "UTC" }, end: { dateTime: iso(e.end).slice(0, 19), timeZone: "UTC" },
  ...(e.conference ? {} : { location: { displayName: e.location } }),
});
const mWritten = (e: MEvent): Written => ({ id: e.id, link: e.onlineMeeting?.joinUrl ?? "" });

const microsoft: Client = {
  name: "Microsoft",
  scopes: "offline_access User.Read Calendars.ReadWrite",
  authorizeUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
  authorizeParams: { prompt: "select_account" },
  tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
  async email(token) {
    const me = await call<{ mail?: string | null; userPrincipalName: string }>(token, M);
    return me.mail ?? me.userPrincipalName;
  },
  async calendars(token) {
    const { value } = await call<{ value: { id: string; name: string; canEdit?: boolean; isDefaultCalendar?: boolean }[] }>(token, `${M}/calendars?$top=100`);
    return value.map((c) => ({ id: c.id, name: c.name, writable: Boolean(c.canEdit), primary: Boolean(c.isDefaultCalendar) }));
  },
  async busy(token, calendar, from, to, zone, isOwn) {
    const out: Interval[] = [];
    const query = new URLSearchParams({
      startDateTime: iso(from), endDateTime: iso(to), $top: "1000", $select: "id,iCalUId,showAs,isCancelled,isAllDay,responseStatus,start,end",
    });
    let url: string | undefined = `${M}/calendars/${encodeURIComponent(calendar)}/calendarView?${query}`;
    while (url) {
      const result: { value: MEvent[]; "@odata.nextLink"?: string } = await call(token, url, { headers: { Prefer: `${immutable.Prefer}, outlook.timezone="UTC"` } });
      for (const e of result.value) {
        if (e.isCancelled || e.showAs === "free" || e.showAs === "workingElsewhere" || e.responseStatus?.response === "declined") continue;
        if (isOwn(e.id, e.iCalUId ?? "")) continue;
        // All-day events carry a date, not a moment, so read them in the host's zone.
        const at = (t: { dateTime: string }) => (e.isAllDay ? midnight(t.dateTime, zone) : Date.parse(`${t.dateTime.slice(0, 19)}Z`));
        out.push({ start: at(e.start), end: at(e.end) });
      }
      url = result["@odata.nextLink"];
    }
    return out;
  },
  create: async (token, calendar, requestId, event) =>
    mWritten(await call<MEvent>(token, `${M}/calendars/${encodeURIComponent(calendar)}/events`, {
      method: "POST", headers: immutable,
      body: { ...mBody(event), transactionId: requestId, ...(event.conference ? { isOnlineMeeting: true, onlineMeetingProvider: "teamsForBusiness" } : {}) },
    })),
  update: async (token, _calendar, id, event) =>
    // Replacing the body would delete the Teams join details that Outlook keeps in it.
    mWritten(await call<MEvent>(token, `${M}/events/${encodeURIComponent(id)}`, { method: "PATCH", headers: immutable, body: event.conference ? { ...mBody(event), body: undefined } : mBody(event) })),
  remove: (token, _calendar, id) => call(token, `${M}/events/${encodeURIComponent(id)}`, { method: "DELETE", headers: immutable }),
};

export const providers: Record<Provider, Client> = { google, microsoft };
export const isProvider = (value: string): value is Provider => value === "google" || value === "microsoft";
export const redirectUri = (provider: Provider) => `${env.appUrl}/api/connect/${provider}/callback`;

/** Trades an authorization code or a refresh token for an access token. */
export async function requestTokens(provider: Provider, grant: Record<string, string>): Promise<Tokens> {
  const app = env[provider];
  if (!app) throw new Error(`${providers[provider].name} isn't set up on this server.`);
  const response = await fetch(providers[provider].tokenUrl, {
    method: "POST", signal: AbortSignal.timeout(15_000), cache: "no-store",
    body: new URLSearchParams({ client_id: app.id, client_secret: app.secret, ...grant }),
  });
  const data = (await response.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string };
  if (!response.ok || !data.access_token) throw new ProviderError(response.status, data.error ?? "No token returned");
  return { access: data.access_token, refresh: data.refresh_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 };
}
