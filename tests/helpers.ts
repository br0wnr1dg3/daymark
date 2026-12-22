import { vi } from "vitest";
import { run } from "@/lib/db";

export function reset() {
  for (const table of ["bookings", "event_types", "teams", "users"]) run(`DELETE FROM ${table}`);
}
/** A host in UTC who is open all day, every day. */
export function addUser(id: number, username: string) {
  run("INSERT INTO users (id, username, email, name, password_hash, timezone, feed_token, created_at) VALUES (?, ?, ?, ?, '', 'UTC', ?, 0)", id, username, `${username}@example.com`, username, `feed${id}`);
  run("INSERT INTO schedules (id, user_id, name, is_default) VALUES (?, ?, 'All day', 1)", id, id);
  for (let day = 1; day <= 7; day++) run("INSERT INTO schedule_hours VALUES (?, ?, 0, 1440)", id, day);
}
export function addEvent(over: Record<string, string | number>, hosts: number[] = []) {
  const event = { title: "Chat", shape: "ball", color: "red", duration: 30, slot_step: 30, min_notice: 0, location_kind: "video", ...over };
  const { lastInsertRowid } = run(`INSERT INTO event_types (${Object.keys(event).join(", ")}) VALUES (${Object.keys(event).map(() => "?").join(", ")})`, ...Object.values(event));
  for (const host of hosts) run("INSERT INTO event_hosts VALUES (?, ?)", lastInsertRowid, host);
}

export type Call = { method: string; url: URL; body: string; headers: Headers };
/** Replaces fetch with a handler, so tests never touch the network. */
export function fakeFetch(handler: (call: Call) => { status?: number; json?: unknown } | undefined) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}) => {
    const call = { method: init.method ?? "GET", url: new URL(input), body: String(init.body ?? ""), headers: new Headers(init.headers) };
    calls.push(call);
    const { status = 200, json } = handler(call) ?? { status: 404, json: { error: { message: "Not found" } } };
    return new Response(status === 204 ? null : JSON.stringify(json ?? {}), { status, headers: { "Content-Type": "application/json" } });
  });
  return calls;
}
