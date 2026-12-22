import { DatabaseSync } from "node:sqlite";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

it("upgrades a version 1 database without losing anything", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "daymark-")), "old.db");
  vi.stubEnv("DATABASE_PATH", path);
  const { migrations, all, get } = await import("@/lib/db");
  const old = new DatabaseSync(path);
  old.exec(migrations[0]!);
  old.exec(`
    INSERT INTO users VALUES (1, 'ada', 'a@example.com', 'Ada', '', 'x', 'UTC', 'f', 0);
    INSERT INTO weekly_hours VALUES (1, 1, 540, 1020);
    INSERT INTO date_overrides VALUES (1, '2026-12-25', NULL, NULL);
    INSERT INTO event_types (id, user_id, slug, title, shape, color, duration, slot_step, location_kind) VALUES (4, 1, 'chat', 'Chat', 'ball', 'red', 30, 30, 'video');
    INSERT INTO bookings (id, token, user_id, event_type_id, title, start_at, end_at, block_start, block_end, guest_name, guest_email, guest_timezone, location, created_at)
      VALUES (7, 'tok', 1, 4, 'Chat', 10, 20, 10, 20, 'G', 'g@example.com', 'UTC', 'x', 5);
    PRAGMA user_version = 1;`);
  old.close();

  expect(get("SELECT id, event_type_id, slot_key, status, placed_at FROM bookings")).toEqual({ id: 7, event_type_id: 4, slot_key: "b7", status: "confirmed", placed_at: 5 });
  expect(all("SELECT * FROM booking_hosts")).toEqual([{ booking_id: 7, user_id: 1 }]);
  expect(all("SELECT h.* FROM schedule_hours h JOIN schedules s ON s.id = h.schedule_id WHERE s.user_id = 1 AND s.is_default")).toHaveLength(1);
  expect(all("SELECT * FROM schedule_overrides")).toHaveLength(1);
  expect(get("PRAGMA foreign_keys")).toEqual({ foreign_keys: 1 });
});
