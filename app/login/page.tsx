import Link from "next/link";
import { redirect } from "next/navigation";
import { logIn } from "@/app/actions";
import { ActionForm, Field } from "@/components/forms";
import { Logo } from "@/components/Mark";
import { canSignUp, currentUser, hasUsers } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Log in" };
export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next = "" } = await searchParams;
  if (!hasUsers()) redirect("/setup");
  if (await currentUser()) redirect("/bookings");
  return (
    <main className="center">
      <Logo />
      <h1>Log in</h1>
      <ActionForm action={logIn}>
        <input type="hidden" name="next" value={next} />
        <Field label="Email"><input name="email" type="email" autoComplete="email" required /></Field>
        <Field label="Password"><input name="password" type="password" autoComplete="current-password" required /></Field>
        <button className="button">Log in</button>
      </ActionForm>
      {canSignUp() && <p><Link href="/setup">Create an account</Link></p>}
    </main>
  );
}
