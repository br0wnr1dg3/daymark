import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { env } from "./env";

let cached: Buffer | undefined;

/** SECRET_KEY if set, otherwise a key made on first use and kept beside the database. */
function key(): Buffer {
  if (cached) return cached;
  if (env.secretKey) return (cached = createHash("sha256").update(env.secretKey).digest());
  if (env.databasePath === ":memory:") return (cached = randomBytes(32));
  const path = join(dirname(env.databasePath), "secret.key");
  if (!existsSync(path)) writeFileSync(path, randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" });
  return (cached = Buffer.from(readFileSync(path, "utf8").trim(), "hex"));
}

export function encrypt(text: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

export function decrypt(sealed: string): string {
  const data = Buffer.from(sealed, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
}
