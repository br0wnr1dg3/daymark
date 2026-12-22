import Link from "next/link";
import { acceptInvite } from "@/app/actions";
import { ActionForm } from "@/components/forms";
import { Logo } from "@/components/Mark";
import { currentUser } from "@/lib/auth";
import { findInvite } from "@/lib/teams";

export const metadata = { title: "Join a team", robots: { index: false } };
export default async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const team = findInvite(token);
  const user = await currentUser();
  if (!team) return <main className="center"><Logo /><h1>This invite no longer works</h1><p>It was used already, or it's more than a week old. Ask for a new one.</p></main>;
  return (
    <main className="center">
      <Logo />
      <h1>Join {team.name}</h1>
      {user ? (
        <ActionForm action={acceptInvite}><input type="hidden" name="token" value={token} /><p>You'll join as {user.name}.</p><button className="button">Join team</button></ActionForm>
      ) : (
        <><p>Create an account to join, or log in if you have one.</p><div className="row"><Link className="button" href={`/setup?invite=${token}`}>Create account</Link><Link className="button quiet" href={`/login?next=/invite/${token}`}>Log in</Link></div></>
      )}
    </main>
  );
}
