# Daymark

Open source scheduling. Share a link, and people book time with you. It runs as one process with one SQLite file, so there is no Postgres or Redis to set up.

![A Daymark booking page](docs/booking.png)

## Run it

```sh
git clone https://github.com/br0wnr1dg3/daymark
cd daymark
docker compose up -d
```

Open http://localhost:3000 and create your account. Do this straight away on a public server, because the first person to visit gets the first account.

For production, set `APP_URL` to your `https://` address and put a reverse proxy such as Caddy in front.

Without Docker, you need Node 24 or later:

```sh
npm ci
npm run build
npm start
```

## What it does

- **Google and Microsoft calendars**: checks them for conflicts, adds your bookings to them, and creates Google Meet and Teams links
- **Any other calendar** with an iCal link, such as iCloud or Fastmail, can block time too
- **Teams**: bookings take turns between hosts (round robin), or need every host at once
- **Payments** through your own Stripe account, with automatic refunds
- **Event types** with their own length, buffers, notice period, daily limit, price, questions and location
- **Requests** you accept or decline, **group events** with a set number of seats, and **repeating bookings**
- **Several schedules** per person, with one-off exceptions, correct across time zones and clock changes
- **Email** invites and reminders when you connect an SMTP server
- **Self-service changes**: guests move or cancel from a private link, with no account
- **Guest pages and emails** in English, Spanish, French, German and Portuguese
- **Website embed**, signed webhooks with retries, and a small JSON API

## What it doesn't do yet

[Cal.com](https://github.com/calcom) still has more: SMS and WhatsApp messages, routing forms, custom workflows, analytics, single sign-on, CalDAV and an app store with many integrations. In Daymark, paid event types also can't repeat or need approval, and the host's own screens are in English only.

iCal links have one limitation: Daymark re-reads them at most every 5 minutes, and some providers are slow to update them. Google and Microsoft calendars you connect directly are read at most a minute late. Bookings made in Daymark block time immediately.

If a connected calendar can't be read, Daymark shows no times rather than risk a double booking. Settings tells you what to fix.

## Connect Google and Microsoft

Each server uses its own app registration. You set it up once, then everyone on the server can connect their calendars in Settings.

**Google**

1. In the [Google Cloud console](https://console.cloud.google.com), create a project and enable the Google Calendar API.
2. Set up the OAuth consent screen with the scopes `openid`, `email`, `calendar.events` and `calendar.calendarlist.readonly`.
3. Create an OAuth client of type Web application, with the redirect address `https://your-server/api/connect/google/callback`.
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, then restart.

If everyone on your server is in one Google Workspace organization, choose the Internal audience and skip the rest of this. With External, an app in testing only works for the test users you list, and they have to connect again every 7 days. Publishing the app ends that. Google reviews apps that ask for calendar access before anyone outside your organization can use them without a warning.

**Microsoft**

1. In the [Microsoft Entra admin center](https://entra.microsoft.com), register an app that accepts accounts in any organization and personal accounts.
2. Add a Web redirect address: `https://your-server/api/connect/microsoft/callback`.
3. Add the delegated Microsoft Graph permissions `offline_access`, `User.Read` and `Calendars.ReadWrite`.
4. Create a client secret, set `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET`, then restart. Copy the secret's Value, not its ID. It expires after at most 24 months, so note the date.

If a Meet or Teams link can't be made, the booking gets a video room instead.

## Take payments

Each host connects their own Stripe account under Settings, Payments. Money goes straight to them. For a team event type, it goes to whoever set the price.

1. Create a [restricted key](https://docs.stripe.com/keys#create-restricted-api-secret-key) that can write Checkout Sessions and Charges and Refunds, and read PaymentIntents.
2. Add a webhook endpoint with the address shown in Settings, for `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded` and `checkout.session.async_payment_failed`. This is required: it's how Daymark learns that a guest paid.
3. Paste the key and the webhook's signing secret into Settings.

Try it in a [Stripe sandbox](https://docs.stripe.com/sandboxes) first. A time is held while the guest pays, and released if they don't.

## Settings

All settings are environment variables. See [.env.example](.env.example).

| Variable | Default | Purpose |
| --- | --- | --- |
| `APP_URL` | `http://localhost:3000` | Public address, used in links and emails |
| `DATABASE_PATH` | `./data/daymark.db` | Database file (`/data/daymark.db` in Docker) |
| `ALLOW_SIGNUP` | `false` | Let anyone create an account |
| `SMTP_URL` | none | Mail server. Email is off without it |
| `MAIL_FROM` | `Daymark <daymark@localhost>` | Sender of emails |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | none | Lets hosts connect Google Calendar |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | none | Lets hosts connect Microsoft 365 and Outlook |
| `SECRET_KEY` | made for you | Encrypts calendar and Stripe credentials. Without it, Daymark keeps a key in `secret.key` next to the database |
| `VIDEO_BASE_URL` | `https://meet.jit.si` | Where generated video rooms live. On meet.jit.si, someone has to log in to start the call |
| `ALLOW_PRIVATE_URLS` | `false` | Allow calendars and webhooks on private addresses |

**Forgot a password?** Run `npm run reset-password -- you@example.com`, or in Docker `docker compose exec daymark node scripts/reset-password.mjs you@example.com`.

**Back up** with `sqlite3 data/daymark.db ".backup backup.db"`. Don't copy the file while the server runs, because recent writes may still be in the `-wal` file next to it. Back up `secret.key` too, but store it somewhere else: without it, everyone has to reconnect their calendars and Stripe, and with both, someone could use those accounts.

**Run a single instance.** Rate limits, reminders and retries run inside the process, and SQLite needs a local disk. This also means serverless hosts won't work.

## Embed

```html
<div data-daymark="https://your-server/ada/30min"></div>
<script async src="https://your-server/embed.js"></script>
```

The element fires a `daymark:booked` event with `detail.start` after a booking.

## API

```
GET   /api/slots?user=ada&event=30min&from=<ISO>&to=<ISO>    open times and seats left, up to 62 days
POST  /api/bookings    { user, event, start, name, email, timezone, phone?, answers?, times?, locale? }
PATCH /api/bookings    { token, start }
```

`user` is a person's or a team's link name. `times` books a repeating event that many times. Check `status` in the reply: `confirmed`, `pending` (the host has to accept), or `awaiting_payment`, which comes with a `checkoutUrl` to send the guest to.

Errors return `{ error, code }`. Code `slot_taken` means someone else got there first, and `unavailable` means a connected calendar or Stripe can't be reached right now.

## Webhooks

Daymark POSTs `booking.created`, `booking.requested`, `booking.rescheduled`, `booking.cancelled` and `booking.declined`. A failed delivery is tried again up to 5 times over about 15 hours. To verify one, compute an HMAC-SHA256 of `<t>.<raw body>` with your signing secret and compare it to `v1` in the `X-Daymark-Signature: t=...,v1=...` header.

## License

[MIT](LICENSE)
