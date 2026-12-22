export type User = {
  id: number; username: string; email: string; name: string; bio: string;
  password_hash: string; timezone: string; feed_token: string; created_at: number;
};
export type Team = { id: number; slug: string; name: string; bio: string };
export type Role = "owner" | "member";

export const SHAPES = ["bands", "pillar", "diamond", "triangle", "ball", "checker", "cross", "split"] as const;
export const COLORS = ["red", "yellow", "green", "navy"] as const;
export type Shape = (typeof SHAPES)[number];
export type Color = (typeof COLORS)[number];

export const LOCATIONS = {
  video: "Video room, created for each booking",
  google_meet: "Google Meet, created for each booking",
  teams: "Microsoft Teams, created for each booking",
  link: "Your own meeting link",
  phone: "Phone call, guest gives a number",
  place: "In person",
} as const;
export type LocationKind = keyof typeof LOCATIONS;

export const ASSIGNMENTS = {
  round_robin: "One host, whoever has the fewest bookings",
  collective: "Every host together",
} as const;
export type Assignment = "solo" | keyof typeof ASSIGNMENTS;

export const REPEATS = { week: "Every week", fortnight: "Every 2 weeks", month: "Every month" } as const;
export type Repeat = keyof typeof REPEATS;

export const REMINDERS = [[10080, "1 week before"], [1440, "1 day before"], [60, "1 hour before"], [15, "15 minutes before"]] as const;

/** Currencies where Stripe and ISO agree on the number of decimals. */
export const CURRENCIES = ["usd", "eur", "gbp", "cad", "aud", "nzd", "chf", "sek", "nok", "dkk", "pln", "inr", "sgd", "hkd", "brl", "mxn", "zar", "jpy"] as const;

export type Question = { label: string; required: boolean };
export type Answer = { label: string; value: string };

export type EventType = {
  id: number; user_id: number | null; team_id: number | null; slug: string; title: string; description: string; shape: Shape; color: Color;
  duration: number; slot_step: number; buffer_before: number; buffer_after: number; min_notice: number;
  max_days: number; daily_limit: number; location_kind: LocationKind; location_value: string;
  questions: string; active: number; schedule_id: number | null; assignment: Assignment; approval: number; seats: number;
  price: number; currency: string; payee_id: number | null; refund_on_cancel: number;
  repeat_every: "" | Repeat; repeat_max: number; reminders: string;
};

export type Booking = {
  id: number; token: string; user_id: number; event_type_id: number | null; slot_key: string; series_id: string; title: string;
  start_at: number; end_at: number; block_start: number; block_end: number;
  guest_name: string; guest_email: string; guest_timezone: string; guest_locale: string; location: string;
  conference: "" | "google_meet" | "teams"; answers: string;
  status: "pending" | "awaiting_payment" | "confirmed" | "cancelled"; cancel_reason: string; sequence: number;
  created_at: number; placed_at: number; amount: number; currency: string; payee_id: number | null;
  payment_status: "none" | "paid" | "refund_due" | "refunded"; checkout_session: string; checkout_url: string;
};

export type WeeklyHours = { weekday: number; start_min: number; end_min: number };
export type DateOverride = { date: string; start_min: number | null; end_min: number | null };
export type ScheduleRow = { id: number; user_id: number; name: string; is_default: number };
export type Calendar = { id: number; user_id: number; name: string; url: string; body: string; fetched_at: number; error: string };
export type Webhook = { id: number; user_id: number; url: string; secret: string; last_result: string };
export type Provider = "google" | "microsoft";
export type Account = {
  id: number; user_id: number; provider: Provider; email: string; access_token: string; refresh_token: string; expires_at: number; error: string;
};
export type AccountCalendar = { id: number; account_id: number; external_id: string; name: string; writable: number; checks: number; target: number };
