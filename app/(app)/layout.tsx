import Link from "next/link";
import { logOut } from "@/app/actions";
import { Logo } from "@/components/Mark";
import { Nav } from "@/components/Nav";
import { requireUser } from "@/lib/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <>
      <header className="bar">
        <Link href="/bookings"><Logo /></Link>
        <Nav />
        <div className="bar-end">
          <Link href={`/${user.username}`}>View my page</Link>
          <form action={logOut}><button className="link">Log out</button></form>
        </div>
      </header>
      <main className="page">{children}</main>
    </>
  );
}
