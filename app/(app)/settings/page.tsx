import { addCalendar, addWebhook, changePassword, connectStripe, disconnectAccount, disconnectStripe, removeCalendar, saveAccountCalendars, removeWebhook, resetFeed, saveProfile } from "@/app/actions";
import { ActionForm, CopyButton, Field, ZoneSelect } from "@/components/forms";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { env } from "@/lib/env";
import { takesPayments } from "@/lib/payments";
import { providers } from "@/lib/providers";
import type { Account, AccountCalendar, Calendar, Provider, Webhook } from "@/lib/types";
import { zones } from "@/lib/zones";

export const metadata = { title: "Settings" };
const CONNECT_RESULTS: Record<string, [string, "good" | "bad"]> = {
  done: ["Calendar account connected. Check the choices below.", "good"], declined: ["You didn't give access, so nothing was connected.", "bad"],
  expired: ["That took too long. Try connecting again.", "bad"], failed: ["Couldn't connect that account. Try again, and allow every permission it asks for.", "bad"],
};

export default async function Settings({ searchParams }: { searchParams: Promise<{ connect?: string }> }) {
  const connect = CONNECT_RESULTS[(await searchParams).connect ?? ""];
  const user = await requireUser();
  const calendars = all<Calendar>("SELECT id, name, error FROM calendars WHERE user_id = ?", user.id);
  const accounts = all<Account>("SELECT id, provider, email, error FROM accounts WHERE user_id = ?", user.id);
  const remote = all<AccountCalendar>("SELECT c.* FROM account_calendars c JOIN accounts a ON a.id = c.account_id WHERE a.user_id = ? ORDER BY c.name", user.id);
  const available = (Object.keys(providers) as Provider[]).filter((p) => env[p]);
  const webhooks = all<Webhook>("SELECT * FROM webhooks WHERE user_id = ?", user.id);
  const embed = `<div data-daymark="${env.appUrl}/${user.username}/30min"></div>\n<script async src="${env.appUrl}/embed.js"></script>`;
  return (
    <div className="sections">
      <h1>Settings</h1>
      <section>
        <h2>Profile</h2>
        <ActionForm action={saveProfile}>
          <Field label="Name"><input name="name" defaultValue={user.name} required maxLength={80} /></Field>
          <Field label="Link name" hint="If you change this, links you've already shared stop working."><input name="username" defaultValue={user.username} autoCapitalize="none" required maxLength={40} /></Field>
          <Field label="Email" hint="Guests see this on calendar invites."><input name="email" type="email" defaultValue={user.email} required /></Field>
          <Field label="About you" hint="Shown at the top of your page."><textarea name="bio" rows={3} maxLength={500} defaultValue={user.bio} /></Field>
          <Field label="Time zone"><ZoneSelect zones={zones()} value={user.timezone} /></Field>
          <button className="button">Save profile</button>
        </ActionForm>
      </section>

      <section id="calendars">
        <h2>Google and Microsoft calendars</h2>
        {connect && <p className={`notice ${connect[1]}`}>{connect[0]}</p>}
        <p className="soft">Daymark checks these for conflicts and adds your bookings to one of them.</p>
        {accounts.map((a) => (
          <div className="item" key={a.id}>
            <div><strong>{a.email}</strong><p className="soft">{providers[a.provider].name}</p>{a.error && <p className="notice bad">Your booking pages show no times until this is fixed. {a.error}</p>}</div>
            <div className="row">
              {a.error && <a className="button" href={`/api/connect/${a.provider}`}>Connect again</a>}
              <ActionForm action={disconnectAccount} confirm={`Disconnect ${a.email}? Its events will stop blocking your time. Bookings already on it stay there.`}><input type="hidden" name="id" value={a.id} /><button className="link">Disconnect</button></ActionForm>
            </div>
          </div>
        ))}
        {remote.length > 0 && (
          <ActionForm action={saveAccountCalendars}>
            <fieldset className="choices"><legend className="field-label">Check these for conflicts</legend>
              {remote.map((c) => <label className="check" key={c.id}><input type="checkbox" name="checks" value={c.id} defaultChecked={Boolean(c.checks)} /> {c.name}</label>)}
            </fieldset>
            <Field label="Add bookings to">
              <select name="target" defaultValue={remote.find((c) => c.target)?.id ?? 0}><option value={0}>Don't add them</option>{remote.filter((c) => c.writable).map((c) => <option key={c.id} value={c.id}>{c.name} ({accounts.find((a) => a.id === c.account_id)?.email})</option>)}</select>
            </Field>
            <button className="button">Save calendars</button>
          </ActionForm>
        )}
        <div className="row">{available.map((p) => <a className="button quiet" key={p} href={`/api/connect/${p}`}>Connect {providers[p].name}</a>)}</div>
        {!available.length && <p className="notice">This server isn't set up for Google or Microsoft yet. Its administrator can add the keys, as the README explains. iCal links below work without them.</p>}
      </section>

      <section>
        <h2>Other calendars that block your time</h2>
        <p className="soft">For iCloud, Fastmail and others, paste a calendar's private iCal link. Daymark reads it at most every 5 minutes.</p>
        {calendars.map((c) => (
          <div className="item" key={c.id}>
            <div><strong>{c.name}</strong>{c.error && <p className="notice bad">Last refresh failed, so an older copy is in use. {c.error}</p>}</div>
            <ActionForm action={removeCalendar} confirm={`Remove "${c.name}"? Its events will stop blocking your time.`}><input type="hidden" name="id" value={c.id} /><button className="link">Remove</button></ActionForm>
          </div>
        ))}
        <ActionForm action={addCalendar} clear>
          <Field label="Calendar name"><input name="name" required maxLength={80} placeholder="Work" /></Field>
          <Field label="iCal link"><input name="url" required placeholder="https://calendar.google.com/calendar/ical/…" /></Field>
          <button className="button">Connect calendar</button>
        </ActionForm>
      </section>

      <section>
        <h2>See bookings in your calendar</h2>
        <p className="soft">Subscribe to this link from any calendar app. Anyone who has it can see your bookings, so keep it private.</p>
        <input readOnly aria-label="Booking feed link" value={`${env.appUrl}/feed/${user.feed_token}.ics`} />
        <div className="row"><CopyButton value={`${env.appUrl}/feed/${user.feed_token}.ics`} /><ActionForm action={resetFeed} confirm="Create a new link? Calendars using the old one will stop updating."><button className="link">Create a new link</button></ActionForm></div>
        {!env.smtpUrl && <p className="notice">Email is off on this server, so nobody gets a confirmation or invite by email. Set SMTP_URL to turn it on.</p>}
      </section>

      <section id="payments">
        <h2>Payments</h2>
        {takesPayments(user.id) ? (
          <div className="item"><div><strong>Stripe is connected</strong><p className="soft">Set a price on any event type.</p></div><ActionForm action={disconnectStripe} confirm="Disconnect Stripe?"><button className="link">Disconnect</button></ActionForm></div>
        ) : (
          <>
            <p className="soft">Charge for bookings through your own Stripe account. In Stripe, do these two things:</p>
            <ol className="prose">
              <li>Create a restricted key that can write Checkout Sessions and Charges and Refunds, and read PaymentIntents.</li>
              <li>Add a webhook endpoint with the address below, for these events: checkout.session.completed, checkout.session.expired, checkout.session.async_payment_succeeded and checkout.session.async_payment_failed.</li>
            </ol>
            <input readOnly aria-label="Webhook address for Stripe" value={`${env.appUrl}/api/stripe/${user.id}`} />
            <CopyButton value={`${env.appUrl}/api/stripe/${user.id}`} label="Copy address" />
            <ActionForm action={connectStripe}>
              <Field label="Restricted key"><input name="api_key" type="password" autoComplete="off" required placeholder="rk_…" /></Field>
              <Field label="Webhook signing secret"><input name="webhook_secret" type="password" autoComplete="off" required placeholder="whsec_…" /></Field>
              <button className="button">Connect Stripe</button>
            </ActionForm>
          </>
        )}
      </section>

      <section>
        <h2>Put booking on your website</h2>
        <p className="soft">Paste this where the calendar should appear. Change the link to match the event type you want.</p>
        <pre>{embed}</pre>
        <div><CopyButton value={embed} label="Copy code" /></div>
      </section>

      <section>
        <h2>Webhooks</h2>
        <p className="soft">Daymark sends a signed JSON message to these addresses when a booking is made, moved or cancelled.</p>
        {webhooks.map((w) => (
          <div className="item" key={w.id}>
            <div><strong className="break">{w.url}</strong><p className="soft">{w.last_result || "Nothing sent yet"}</p></div>
            <div className="row"><CopyButton value={w.secret} label="Copy signing secret" /><ActionForm action={removeWebhook} confirm="Remove this webhook?"><input type="hidden" name="id" value={w.id} /><button className="link">Remove</button></ActionForm></div>
          </div>
        ))}
        <ActionForm action={addWebhook} clear>
          <Field label="Address"><input name="url" type="url" required placeholder="https://" /></Field>
          <button className="button">Add webhook</button>
        </ActionForm>
      </section>

      <section>
        <h2>Password</h2>
        <ActionForm action={changePassword} clear>
          <Field label="Current password"><input name="current" type="password" autoComplete="current-password" required /></Field>
          <Field label="New password" hint="At least 10 characters."><input name="next" type="password" autoComplete="new-password" minLength={10} required /></Field>
          <button className="button">Change password</button>
        </ActionForm>
      </section>
    </div>
  );
}
