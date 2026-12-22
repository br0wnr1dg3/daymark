import Link from "next/link";
import { saveTeam } from "@/app/actions";
import { ActionForm, Field } from "@/components/forms";
import { requireUser } from "@/lib/auth";
import { teamsOf } from "@/lib/teams";

export const metadata = { title: "Teams" };
export default async function Teams() {
  const user = await requireUser();
  const teams = teamsOf(user.id);
  return (
    <div className="sections">
      <h1>Teams</h1>
      {teams.length > 0 && <section>{teams.map((t) => <div className="item" key={t.id}><Link className="board-title" href={`/teams/${t.id}`}>{t.name}</Link><span className="soft">{t.role === "owner" ? "Owner" : "Member"}</span></div>)}</section>}
      <section>
        <h2>Create a team</h2>
        <p className="soft">A team has its own page. Its bookings can go to one person at a time, or to everyone together.</p>
        <ActionForm action={saveTeam}>
          <Field label="Team name"><input name="name" required maxLength={80} /></Field>
          <Field label="Link name"><input name="slug" required maxLength={40} autoCapitalize="none" /></Field>
          <button className="button">Create team</button>
        </ActionForm>
      </section>
    </div>
  );
}
