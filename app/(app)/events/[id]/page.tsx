import { notFound } from "next/navigation";
import { deleteEvent } from "@/app/actions";
import { EventForm } from "@/components/EventForm";
import { ActionForm } from "@/components/forms";
import { requireUser } from "@/lib/auth";
import { listSchedules } from "@/lib/bookings";
import { all, get } from "@/lib/db";
import { env } from "@/lib/env";
import { fromMinor } from "@/lib/money";
import { takesPayments } from "@/lib/payments";
import { isOwner, manageableEvent, membersOf } from "@/lib/teams";
import type { Team } from "@/lib/types";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ team?: string }> };
export const generateMetadata = async ({ params }: Props) => ({ title: (await params).id === "new" ? "New event type" : "Edit event type" });

export default async function EditEvent({ params, searchParams }: Props) {
  const user = await requireUser();
  const { id } = await params;
  const event = id === "new" ? undefined : manageableEvent(user.id, Number(id));
  if (id !== "new" && !event) notFound();
  const teamId = event ? event.team_id : Number((await searchParams).team) || null;
  if (teamId && !isOwner(user.id, teamId)) notFound();
  const team = teamId ? get<Team>("SELECT * FROM teams WHERE id = ?", teamId) : undefined;
  return (
    <>
      <h1>{event ? event.title : team ? `New event type for ${team.name}` : "New event type"}</h1>
      <EventForm
        event={event} base={`${env.appUrl.replace(/^https?:\/\//, "")}/${team?.slug ?? user.username}/`} schedules={listSchedules(user.id)}
        canCharge={takesPayments(user.id) || Boolean(event?.price)} price={event?.price ? fromMinor(event.price, event.currency) : 0}
        team={team && {
          id: team.id, members: membersOf(team.id).map(({ id, name }) => ({ id, name })),
          hosts: event ? all<{ user_id: number }>("SELECT user_id FROM event_hosts WHERE event_type_id = ?", event.id).map((h) => h.user_id) : [],
        }}
      />
      {event && (
        <section className="danger">
          <h2>Delete this event type</h2>
          <p>Its link stops working. Bookings already made stay on your calendar, but guests can't move them.</p>
          <ActionForm action={deleteEvent} confirm={`Delete "${event.title}"?`}><input type="hidden" name="id" value={event.id} /><button className="button quiet">Delete event type</button></ActionForm>
        </section>
      )}
    </>
  );
}
