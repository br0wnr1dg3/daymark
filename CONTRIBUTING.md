# Contributing

Bug reports and pull requests are welcome. For a large feature, open an issue first so we can agree on the approach.

```sh
npm ci
npm run dev
npm run typecheck && npm test
```

## Where things are

- `lib/slots.ts` decides which times are open. It is a pure function, so test scheduling rules here.
- `lib/bookings.ts` creates, moves and cancels bookings.
- `lib/accounts.ts` reads and writes Google and Microsoft calendars. `lib/providers.ts` has what differs between them.
- `lib/payments.ts` talks to Stripe.
- `lib/notify.ts` does everything that follows a booking: calendar events, emails and webhooks.
- `lib/jobs.ts` runs every minute: reminders, retries, refunds and expired holds.
- `lib/i18n.ts` has the text guests see. To add a language, add it there; a test checks that nothing is missing.
- `lib/ics.ts` reads and writes iCal.
- `lib/net.ts` is the only way to fetch an address a user typed in.
- `lib/db.ts` holds the schema. Add a migration to the end of the list and never edit an old one.
- `app/actions.ts` has everything a host can change.
- `components/Booker.tsx` is the guest's booking flow.

## Ground rules

- Daymark stays one process and one file. A feature that needs another service must be optional.
- The check that a time is free and the write that takes it belong in the same transaction.
- Scope every host query to the logged-in user. For teams, use `isOwner` and `manageableEvent` in `lib/teams.ts`.
- Changes to scheduling rules come with a test.
