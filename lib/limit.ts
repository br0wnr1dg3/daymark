const hits = new Map<string, number[]>();

/** Sliding-window limiter held in memory. That is enough because Daymark runs as a single process. */
export function allow(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  if (hits.size > 10_000) for (const [k, t] of hits) if (now - t.at(-1)! > 3_600_000) hits.delete(k);
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) return false;
  recent.push(now);
  hits.set(key, recent);
  return true;
}

/** The last entry is the one added by the nearest proxy. Earlier ones can be forged by the client. */
export const clientIp = (headers: Headers) => headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
