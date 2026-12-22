import { hash } from "./auth";
import { all, get } from "./db";
import type { EventType, Role, Team, User } from "./types";

export type Member = Pick<User, "id" | "name" | "email"> & { role: Role };

export const isOwner = (userId: number, teamId: number) => Boolean(get("SELECT 1 FROM team_members WHERE user_id = ? AND team_id = ? AND role = 'owner'", userId, teamId));
export const teamsOf = (userId: number) =>
  all<Team & { role: Role }>("SELECT t.*, m.role FROM teams t JOIN team_members m ON m.team_id = t.id WHERE m.user_id = ? ORDER BY t.name", userId);
export const membersOf = (teamId: number) =>
  all<Member>("SELECT u.id, u.name, u.email, m.role FROM users u JOIN team_members m ON m.user_id = u.id WHERE m.team_id = ? ORDER BY m.role DESC, u.name", teamId);

/** People and teams share one set of link names, because both live at /<name>. */
export const slugTaken = (slug: string, except: { userId?: number; teamId?: number } = {}) =>
  Boolean(get("SELECT 1 FROM users WHERE username = ? AND id != ?", slug, except.userId ?? 0) ?? get("SELECT 1 FROM teams WHERE slug = ? AND id != ?", slug, except.teamId ?? 0));

/** An event type the user may edit: their own, or one of a team they own. */
export function manageableEvent(userId: number, eventId: number): EventType | undefined {
  const event = get<EventType>("SELECT * FROM event_types WHERE id = ?", eventId || 0);
  return event && (event.user_id === userId || (event.team_id && isOwner(userId, event.team_id))) ? event : undefined;
}

export const findInvite = (token: string) =>
  get<Team>("SELECT t.* FROM team_invites i JOIN teams t ON t.id = i.team_id WHERE i.token_hash = ? AND i.expires_at > ?", hash(token), Date.now());
