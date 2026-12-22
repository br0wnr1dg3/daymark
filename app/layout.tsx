import "@fontsource-variable/overpass";
import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = { title: { default: "Daymark", template: "%s | Daymark" }, description: "Pick a time that works." };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
