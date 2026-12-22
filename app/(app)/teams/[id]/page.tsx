import Link from "next/link";
import { notFound } from "next/navigation";
import { changeRole, deleteTeam, removeMember, saveTeam } from "@/app/actions";
import { ActionForm, Field } from "@/components/forms";
import { InviteButton } from "@/components/InviteButton";
import { requireUser } from "@/lib/auth";
import { membersOf, teamsOf } from "@/lib/teams";

export const metadata = { title: "Team" };
export default async function TeamPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const team = teamsOf(user.id).find((t) => t.id === id);
  if (!team) notFound();
  const owner = team.role === "owner";
  const hidden = (memberId: number) => <><input type="hidden" name="team_id" value={id} /><input type="hidden" name="user_id" value={memberId} /></>;
  return (
    <div className="sections">
      <div className="title-row"><h1>{team.name}</h1><div className="row"><Link className="button quiet" href={`/${team.slug}`}>View team page</Link>{owner && <Link className="button" href={`/events/new?team=${id}`}>New event type</Link>}</div></div>
      <section>
        <h2>People</h2>
        {membersOf(id).map((m) => (
          <div className="item" key={m.id}>
            <div><strong>{m.name}</strong><p className="soft">{m.email}, {m.role}</p></div>
            <div className="row">
              {owner && <ActionForm action={changeRole}>{hidden(m.id)}<input type="hidden" name="role" value={m.role === "owner" ? "member" : "owner"} /><button className="link">Make {m.role === "owner" ? "member" : "owner"}</button></ActionForm>}
              {(owner || m.id === user.id) && <ActionForm action={removeMember} confirm={m.id === user.id ? "Leave this team?" : `Remove ${m.name}? They keep the bookings they already have.`}>{hidden(m.id)}<button className="link">{m.id === user.id ? "Leave" : "Remove"}</button></ActionForm>}
            </div>
          </div>
        ))}
        {owner && <InviteButton teamId={id} />}
      </section>
      {owner && (
        <>
          <section>
            <h2>Team page</h2>
            <ActionForm action={saveTeam}>
              <input type="hidden" name="id" value={id} />
              <Field label="Team name"><input name="name" defaultValue={team.name} required maxLength={80} /></Field>
              <Field label="Link name" hint="If you change this, links you've already shared stop working."><input name="slug" defaultValue={team.slug} required maxLength={40} autoCapitalize="none" /></Field>
              <Field label="About the team"><textarea name="bio" rows={3} maxLength={500} defaultValue={team.bio} /></Field>
              <button className="button">Save team</button>
            </ActionForm>
          </section>
          <section>
            <h2>Delete this team</h2>
            <p>Its page and event types go away. Bookings already made stay with their hosts.</p>
            <ActionForm action={deleteTeam} confirm={`Delete ${team.name}?`}><input type="hidden" name="id" value={id} /><button className="button quiet">Delete team</button></ActionForm>
          </section>
        </>
      )}
    </div>
  );
}
