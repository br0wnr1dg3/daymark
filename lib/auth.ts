import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { get, run } from "./db";
import { env } from "./env";
import type { User } from "./types";

const COOKIE = "daymark_session";
const LIFETIME = 30 * 86_400_000;
export const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export async function startSession(userId: number) {
  const token = randomBytes(32).toString("base64url");
  run("DELETE FROM sessions WHERE expires_at < ?", Date.now());
  run("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)", hash(token), userId, Date.now() + LIFETIME);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: env.appUrl.startsWith("https://"), path: "/", maxAge: LIFETIME / 1000,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) run("DELETE FROM sessions WHERE token_hash = ?", hash(token));
  jar.delete(COOKIE);
}

export const currentUser = cache(async (): Promise<User | undefined> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return;
  return get<User>("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?", hash(token), Date.now());
});

export async function requireUser(): Promise<User> {
  return (await currentUser()) ?? redirect("/login");
}

export const hasUsers = () => Boolean(get("SELECT 1 FROM users LIMIT 1"));
export const canSignUp = () => !hasUsers() || env.allowSignup;
