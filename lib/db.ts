import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { env } from "./env";

/**
 * Append-only list of migrations. PRAGMA user_version records how many have run.
 * Never edit an entry that has shipped; add a new one.
 */
export const migrations = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    bio TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    timezone TEXT NOT NULL,
    feed_token TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE weekly_hours (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    weekday INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 7),
    start_min INTEGER NOT NULL,
    end_min INTEGER NOT NULL,
    CHECK (start_min >= 0 AND end_min <= 1440 AND start_min < end_min)
  ) STRICT;
  CREATE INDEX weekly_hours_user ON weekly_hours(user_id);
  -- start_min and end_min are both NULL when the whole day is off.
  CREATE TABLE date_overrides (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    start_min INTEGER,
    end_min INTEGER
  ) STRICT;
  CREATE INDEX date_overrides_user ON date_overrides(user_id, date);
  CREATE TABLE event_types (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    shape TEXT NOT NULL,
    color TEXT NOT NULL,
    duration INTEGER NOT NULL,
    slot_step INTEGER NOT NULL,
    buffer_before INTEGER NOT NULL DEFAULT 0,
    buffer_after INTEGER NOT NULL DEFAULT 0,
    min_notice INTEGER NOT NULL DEFAULT 240,
    max_days INTEGER NOT NULL DEFAULT 60,
    daily_limit INTEGER NOT NULL DEFAULT 0,
    location_kind TEXT NOT NULL,
    location_value TEXT NOT NULL DEFAULT '',
    questions TEXT NOT NULL DEFAULT '[]',
    active INTEGER NOT NULL DEFAULT 1,
    UNIQUE (user_id, slug)
  ) STRICT;
  -- block_start/block_end are the booking's times including its buffers.
  CREATE TABLE bookings (
    id INTEGER PRIMARY KEY,
    token TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event_type_id INTEGER REFERENCES event_types(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    start_at INTEGER NOT NULL,
    end_at INTEGER NOT NULL,
    block_start INTEGER NOT NULL,
    block_end INTEGER NOT NULL,
    guest_name TEXT NOT NULL,
    guest_email TEXT NOT NULL,
    guest_timezone TEXT NOT NULL,
    location TEXT NOT NULL,
    answers TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
    cancel_reason TEXT NOT NULL DEFAULT '',
    sequence INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX bookings_user_time ON bookings(user_id, status, start_at);
  CREATE TABLE calendars (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    body TEXT NOT NULL,
    fetched_at INTEGER NOT NULL,
    error TEXT NOT NULL DEFAULT ''
  ) STRICT;
  CREATE INDEX calendars_user ON calendars(user_id);
  CREATE TABLE webhooks (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    secret TEXT NOT NULL,
    last_result TEXT NOT NULL DEFAULT ''
  ) STRICT;
  CREATE INDEX webhooks_user ON webhooks(user_id);
  `,
  `
  CREATE TABLE teams (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    bio TEXT NOT NULL DEFAULT ''
  ) STRICT;
  CREATE TABLE team_members (
    team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
    PRIMARY KEY (team_id, user_id)
  ) STRICT;
  CREATE TABLE team_invites (
    token_hash TEXT PRIMARY KEY,
    team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE schedules (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE INDEX schedules_user ON schedules(user_id);
  INSERT INTO schedules (user_id, name, is_default) SELECT id, 'Working hours', 1 FROM users;
  CREATE TABLE schedule_hours (
    schedule_id INTEGER NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    weekday INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 7),
    start_min INTEGER NOT NULL,
    end_min INTEGER NOT NULL,
    CHECK (start_min >= 0 AND end_min <= 1440 AND start_min < end_min)
  ) STRICT;
  CREATE INDEX schedule_hours_schedule ON schedule_hours(schedule_id);
  INSERT INTO schedule_hours SELECT s.id, w.weekday, w.start_min, w.end_min FROM weekly_hours w JOIN schedules s ON s.user_id = w.user_id;
  CREATE TABLE schedule_overrides (
    schedule_id INTEGER NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    start_min INTEGER,
    end_min INTEGER
  ) STRICT;
  CREATE INDEX schedule_overrides_schedule ON schedule_overrides(schedule_id, date);
  INSERT INTO schedule_overrides SELECT s.id, o.date, o.start_min, o.end_min FROM date_overrides o JOIN schedules s ON s.user_id = o.user_id;
  DROP TABLE weekly_hours;
  DROP TABLE date_overrides;

  -- An event type belongs to a person or to a team, never both.
  CREATE TABLE new_event_types (
    id INTEGER PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    team_id INTEGER REFERENCES teams(id) ON DELETE CASCADE,
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    shape TEXT NOT NULL,
    color TEXT NOT NULL,
    duration INTEGER NOT NULL,
    slot_step INTEGER NOT NULL,
    buffer_before INTEGER NOT NULL DEFAULT 0,
    buffer_after INTEGER NOT NULL DEFAULT 0,
    min_notice INTEGER NOT NULL DEFAULT 240,
    max_days INTEGER NOT NULL DEFAULT 60,
    daily_limit INTEGER NOT NULL DEFAULT 0,
    location_kind TEXT NOT NULL,
    location_value TEXT NOT NULL DEFAULT '',
    questions TEXT NOT NULL DEFAULT '[]',
    active INTEGER NOT NULL DEFAULT 1,
    schedule_id INTEGER REFERENCES schedules(id) ON DELETE SET NULL,
    assignment TEXT NOT NULL DEFAULT 'solo' CHECK (assignment IN ('solo', 'round_robin', 'collective')),
    approval INTEGER NOT NULL DEFAULT 0,
    seats INTEGER NOT NULL DEFAULT 1,
    price INTEGER NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'usd',
    payee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    refund_on_cancel INTEGER NOT NULL DEFAULT 1,
    repeat_every TEXT NOT NULL DEFAULT '',
    repeat_max INTEGER NOT NULL DEFAULT 1,
    reminders TEXT NOT NULL DEFAULT '[1440]',
    CHECK ((user_id IS NULL) != (team_id IS NULL)),
    UNIQUE (user_id, slug),
    UNIQUE (team_id, slug)
  ) STRICT;
  INSERT INTO new_event_types (id, user_id, slug, title, description, shape, color, duration, slot_step, buffer_before, buffer_after,
    min_notice, max_days, daily_limit, location_kind, location_value, questions, active)
    SELECT id, user_id, slug, title, description, shape, color, duration, slot_step, buffer_before, buffer_after,
    min_notice, max_days, daily_limit, location_kind, location_value, questions, active FROM event_types;
  DROP TABLE event_types;
  ALTER TABLE new_event_types RENAME TO event_types;
  CREATE TABLE event_hosts (
    event_type_id INTEGER NOT NULL REFERENCES event_types(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (event_type_id, user_id)
  ) STRICT;

  -- user_id is the organiser. booking_hosts lists every host whose time the booking takes, organiser included.
  -- Bookings that share a slot_key are one meeting: that is how group events hold several guests.
  CREATE TABLE new_bookings (
    id INTEGER PRIMARY KEY,
    token TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event_type_id INTEGER REFERENCES event_types(id) ON DELETE SET NULL,
    slot_key TEXT NOT NULL,
    series_id TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    start_at INTEGER NOT NULL,
    end_at INTEGER NOT NULL,
    block_start INTEGER NOT NULL,
    block_end INTEGER NOT NULL,
    guest_name TEXT NOT NULL,
    guest_email TEXT NOT NULL,
    guest_timezone TEXT NOT NULL,
    guest_locale TEXT NOT NULL DEFAULT 'en',
    location TEXT NOT NULL,
    conference TEXT NOT NULL DEFAULT '',
    answers TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL CHECK (status IN ('pending', 'awaiting_payment', 'confirmed', 'cancelled')),
    cancel_reason TEXT NOT NULL DEFAULT '',
    sequence INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    placed_at INTEGER NOT NULL,
    amount INTEGER NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT '',
    payee_id INTEGER,
    payment_status TEXT NOT NULL DEFAULT 'none' CHECK (payment_status IN ('none', 'paid', 'refund_due', 'refunded')),
    checkout_session TEXT NOT NULL DEFAULT '',
    checkout_url TEXT NOT NULL DEFAULT ''
  ) STRICT;
  INSERT INTO new_bookings (id, token, user_id, event_type_id, slot_key, title, start_at, end_at, block_start, block_end, guest_name,
    guest_email, guest_timezone, location, answers, status, cancel_reason, sequence, created_at, placed_at)
    SELECT id, token, user_id, event_type_id, 'b' || id, title, start_at, end_at, block_start, block_end, guest_name,
    guest_email, guest_timezone, location, answers, status, cancel_reason, sequence, created_at, created_at FROM bookings;
  DROP TABLE bookings;
  ALTER TABLE new_bookings RENAME TO bookings;
  CREATE INDEX bookings_time ON bookings(status, start_at);
  CREATE INDEX bookings_slot ON bookings(slot_key);
  CREATE INDEX bookings_series ON bookings(series_id) WHERE series_id != '';
  CREATE TABLE booking_hosts (
    booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, booking_id)
  ) STRICT;
  CREATE INDEX booking_hosts_booking ON booking_hosts(booking_id);
  INSERT INTO booking_hosts (booking_id, user_id) SELECT id, user_id FROM bookings;
  CREATE TABLE reminders_sent (
    booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    minutes INTEGER NOT NULL,
    PRIMARY KEY (booking_id, minutes)
  ) STRICT;

  -- Tokens and keys in the tables below are encrypted. See lib/secrets.ts.
  CREATE TABLE accounts (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('google', 'microsoft')),
    email TEXT NOT NULL,
    access_token TEXT NOT NULL,
    refresh_token TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    error TEXT NOT NULL DEFAULT '',
    UNIQUE (user_id, provider, email)
  ) STRICT;
  CREATE TABLE account_calendars (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    external_id TEXT NOT NULL,
    name TEXT NOT NULL,
    writable INTEGER NOT NULL,
    checks INTEGER NOT NULL DEFAULT 0,
    target INTEGER NOT NULL DEFAULT 0,
    UNIQUE (account_id, external_id)
  ) STRICT;
  -- What Daymark has written to a host's calendar, one row per meeting.
  CREATE TABLE calendar_events (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    slot_key TEXT NOT NULL,
    calendar_id INTEGER NOT NULL REFERENCES account_calendars(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL,
    external_id TEXT NOT NULL DEFAULT '',
    attempts INTEGER NOT NULL DEFAULT 0,
    next_at INTEGER,
    UNIQUE (user_id, slot_key)
  ) STRICT;
  CREATE TABLE stripe_accounts (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    api_key TEXT NOT NULL,
    webhook_secret TEXT NOT NULL
  ) STRICT;
  CREATE TABLE deliveries (
    id INTEGER PRIMARY KEY,
    webhook_id INTEGER NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_at INTEGER NOT NULL
  ) STRICT;
  `,
];

function open() {
  const path = env.databasePath;
  if (path !== ":memory:") mkdirSync(dirname(resolve(path)), { recursive: true });
  const db = new DatabaseSync(path);
  // Migrations rebuild tables, and dropping a table with foreign keys on would delete the rows that point at it.
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = OFF;");
  db.exec("BEGIN IMMEDIATE");
  try {
    const { user_version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
    for (const sql of migrations.slice(user_version)) db.exec(sql);
    if (db.prepare("PRAGMA foreign_key_check").all().length) throw new Error("The database upgrade would break links between records, so it was undone.");
    db.exec(`PRAGMA user_version = ${migrations.length}`);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    db.close();
    throw error;
  }
  db.exec("PRAGMA foreign_keys = ON");
  return db;
}

// Survives hot reloads in development.
const store = globalThis as unknown as { __daymarkDb?: DatabaseSync };
export const db = () => (store.__daymarkDb ??= open());

export const all = <T>(sql: string, ...args: SQLInputValue[]) =>
  // node:sqlite rows have a null prototype, which React refuses to pass to client components.
  db().prepare(sql).all(...args).map((row) => ({ ...row })) as T[];
export const get = <T>(sql: string, ...args: SQLInputValue[]) => {
  const row = db().prepare(sql).get(...args);
  return row ? ({ ...row } as T) : undefined;
};
export const run = (sql: string, ...args: SQLInputValue[]) => db().prepare(sql).run(...args);

/** Runs fn while holding SQLite's write lock. fn must be synchronous. */
export function tx<T>(fn: () => T): T {
  db().exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db().exec("COMMIT");
    return result;
  } catch (error) {
    db().exec("ROLLBACK");
    throw error;
  }
}
