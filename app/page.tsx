import { redirect } from "next/navigation";
import { currentUser, hasUsers } from "@/lib/auth";
export const dynamic = "force-dynamic";
export default async function Home() {
  redirect(!hasUsers() ? "/setup" : (await currentUser()) ? "/bookings" : "/login");
}
