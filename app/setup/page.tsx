import { redirect } from "next/navigation";
import { signUp } from "@/app/actions";
import { ActionForm, Field, ZoneSelect } from "@/components/forms";
import { Logo } from "@/components/Mark";
import { canSignUp, hasUsers } from "@/lib/auth";
import { findInvite } from "@/lib/teams";
import { env } from "@/lib/env";
import { zones } from "@/lib/zones";

export const dynamic = "force-dynamic";
export const metadata = { title: "Create your account" };
export default async function Setup({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const { invite = "" } = await searchParams;
  if (!canSignUp() && !(invite && findInvite(invite))) redirect("/login");
  return (
    <main className="center">
      <Logo />
      <h1>{hasUsers() ? "Create your account" : "Set up your booking page"}</h1>
      <ActionForm action={signUp}>
        <input type="hidden" name="invite" value={invite} />
        <Field label="Your name"><input name="name" autoComplete="name" required maxLength={80} /></Field>
        <Field label="Link name" hint={`Your page will be ${env.appUrl.replace(/^https?:\/\//, "")}/link-name`}><input name="username" autoComplete="username" autoCapitalize="none" required maxLength={40} /></Field>
        <Field label="Email" hint="Guests see this on calendar invites."><input name="email" type="email" autoComplete="email" required /></Field>
        <Field label="Password" hint="At least 10 characters."><input name="password" type="password" autoComplete="new-password" minLength={10} required /></Field>
        <Field label="Time zone"><ZoneSelect zones={zones()} detect /></Field>
        <button className="button">Create account</button>
      </ActionForm>
    </main>
  );
}
