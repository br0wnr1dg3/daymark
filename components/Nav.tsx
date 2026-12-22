"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [["/bookings", "Bookings"], ["/events", "Event types"], ["/availability", "Availability"], ["/teams", "Teams"], ["/settings", "Settings"]] as const;
export function Nav() {
  const path = usePathname();
  return <nav aria-label="Main">{links.map(([href, label]) => <Link key={href} href={href} aria-current={path.startsWith(href) ? "page" : undefined}>{label}</Link>)}</nav>;
}
