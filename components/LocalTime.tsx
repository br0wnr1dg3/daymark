"use client";
import { useEffect, useState } from "react";

/** Shows a moment in the viewer's own zone. The host and the guest open the same page from different places. */
export function LocalTime({ ms, fallback, locale }: { ms: number; fallback: string; locale: string }) {
  const [text, setText] = useState(fallback);
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const date = new Date(ms).toLocaleString(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    const time = new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    setText(`${date}, ${time} (${zone.replaceAll("_", " ")})`);
  }, [ms, locale]);
  return <time dateTime={new Date(ms).toISOString()}>{text}</time>;
}
