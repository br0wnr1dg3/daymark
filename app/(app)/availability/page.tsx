import Link from "next/link";
import { addSchedule, deleteSchedule, makeDefaultSchedule } from "@/app/actions";
import { AvailabilityForm } from "@/components/AvailabilityForm";
import { ActionForm } from "@/components/forms";
import { requireUser } from "@/lib/auth";
import { getSchedule, listSchedules } from "@/lib/bookings";

export const metadata = { title: "Availability" };
export default async function Availability({ searchParams }: { searchParams: Promise<{ schedule?: string }> }) {
  const user = await requireUser();
  const wanted = Number((await searchParams).schedule);
  const schedules = listSchedules(user.id);
  const current = schedules.find((s) => s.id === wanted) ?? schedules[0]!;
  const { weekly, overrides } = getSchedule(user, current.id);
  return (
    <>
      <div className="title-row"><h1>Availability</h1><ActionForm action={addSchedule}><button className="button quiet">New schedule</button></ActionForm></div>
      {schedules.length > 1 && <div className="tabs">{schedules.map((s) => <Link key={s.id} href={`/availability?schedule=${s.id}`} aria-current={s.id === current.id ? "page" : undefined}>{s.name}{Boolean(s.is_default) && " (default)"}</Link>)}</div>}
      <p>Hours are in {user.timezone.replaceAll("_", " ")} time. <Link href="/settings">Change time zone</Link></p>
      <AvailabilityForm key={current.id} id={current.id} name={current.name} weekly={weekly} overrides={overrides} />
      {!current.is_default && (
        <section className="danger">
          <h2>This schedule</h2>
          <p>Event types use your default schedule unless you choose another one for them.</p>
          <div className="row">
            <ActionForm action={makeDefaultSchedule}><input type="hidden" name="id" value={current.id} /><button className="button quiet">Make it the default</button></ActionForm>
            <ActionForm action={deleteSchedule} confirm={`Delete "${current.name}"? Event types that use it will switch to your default schedule.`}><input type="hidden" name="id" value={current.id} /><button className="button quiet">Delete schedule</button></ActionForm>
          </div>
        </section>
      )}
    </>
  );
}
