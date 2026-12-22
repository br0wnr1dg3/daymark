// Usage: npm run reset-password -- you@example.com
// Sets a new random password and logs the account out everywhere.
import { randomBytes, scryptSync } from "node:crypto";
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const email = process.argv[2]?.trim().toLowerCase();
const path = process.env.DATABASE_PATH ?? "./data/daymark.db";
if (!email) { console.error("Usage: npm run reset-password -- you@example.com"); process.exit(1); }
if (!existsSync(path)) { console.error(`No database at ${path}. Set DATABASE_PATH.`); process.exit(1); }

const db = new DatabaseSync(path);
db.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
const user = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
if (!user) { console.error(`No account uses ${email}.`); process.exit(1); }

const password = randomBytes(12).toString("base64url");
const salt = randomBytes(16);
const key = scryptSync(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(`${salt.toString("hex")}:${key.toString("hex")}`, user.id);
db.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
console.log(`New password for ${email}: ${password}`);
