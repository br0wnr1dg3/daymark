import { IANAZone } from "luxon";
import { after } from "next/server";
import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { BookingError, bookingHosts, createBooking, findBooking, findEvent, rescheduleBooking } from "@/lib/bookings";
import { isLocale } from "@/lib/i18n";
import { allow, clientIp } from "@/lib/limit";
import { notify } from "@/lib/notify";
import { releaseHold, startCheckout } from "@/lib/payments";
import type { Booking, Question } from "@/lib/types";

const start = z.iso.datetime({ offset: true }).transform((s) => Date.parse(s));
const line = (max: number) => z.string().trim().max(max).transform((s) => s.replace(/[\r\n]+/g, " "));
const createSchema = z.object({
  user: z.string(), event: z.string(), start,
  name: line(100).pipe(z.string().min(1, "Enter your name.")),
  email: z.string().trim().max(200).pipe(z.email("Enter a valid email address.")),
  timezone: z.string().refine((zone) => IANAZone.isValidZone(zone), "Unknown time zone."),
  phone: line(40).default(""),
  answers: z.array(z.string().trim().max(2000)).max(10).default([]),
  times: z.number().int().min(1).max(52).default(1),
  locale: z.string().default("en").transform((l) => (isLocale(l) ? l : "en")),
});
const moveSchema = z.object({ token: z.string(), start });

const view = (b: Booking) => ({ token: b.token, status: b.status, start: new Date(b.start_at).toISOString(), end: new Date(b.end_at).toISOString(), location: b.location });
const fail = (error: string, status: number, code = "invalid", date?: string) => Response.json({ error, code, date }, { status });

async function handle(request: Request, action: (body: unknown) => Promise<Response>) {
  if (!allow(`book:${clientIp(request.headers)}`, 20, 3_600_000)) return fail("Too many bookings from this network. Try again in an hour.", 429, "rate_limited");
  let body: unknown;
  try { body = await request.json(); } catch { return fail("Send a JSON body.", 400); }
  try {
    return await action(body);
  } catch (error) {
    if (error instanceof z.ZodError) return fail(error.issues[0]?.message ?? "Check the details and try again.", 400);
    if (error instanceof BookingError) return fail(error.message, { slot_taken: 409, not_found: 404, invalid: 400, unavailable: 503 }[error.code], error.code, error.date);
    throw error;
  }
}

/** Creates a booking. */
export const POST = (request: Request) =>
  handle(request, async (body) => {
    const input = createSchema.parse(body);
    const found = findEvent(input.user, input.event);
    if (!found) return fail("Event type not found.", 404, "not_found");
    const questions = JSON.parse(found.event.questions) as Question[];
    const missing = questions.find((q, i) => q.required && !input.answers[i]);
    if (missing) return fail(`Answer this question: ${missing.label}`, 400);
    const answers = questions.flatMap((q, i) => (input.answers[i] ? [{ label: q.label, value: input.answers[i] }] : []));
    const bookings = await createBooking(found, { ...input, answers });
    const first = bookings[0]!;
    if (first.status === "awaiting_payment") {
      try {
        return Response.json({ ...view(first), checkoutUrl: await startCheckout(first) }, { status: 201 });
      } catch (error) {
        releaseHold(first.id);
        console.error("Starting a checkout failed:", error instanceof Error ? error.message : error);
        return fail("Couldn't start the payment. Try again in a few minutes.", 502, "unavailable");
      }
    }
    after(() => notify(first.status === "pending" ? "requested" : "created", bookings));
    return Response.json({ ...view(first), dates: bookings.map((b) => new Date(b.start_at).toISOString()) }, { status: 201 });
  });

/** Moves a booking to a new time. */
export const PATCH = (request: Request) =>
  handle(request, async (body) => {
    const input = moveSchema.parse(body);
    const [user, current] = [await currentUser(), findBooking(input.token)];
    const byHost = Boolean(user && current && bookingHosts(current.id).some((h) => h.id === user.id));
    const { before, after: moved } = await rescheduleBooking(input.token, input.start, byHost);
    after(() => notify(moved.status === "pending" ? "requested" : "rescheduled", [moved], [before.slot_key]));
    return Response.json(view(moved));
  });
