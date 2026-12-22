"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import type { Result } from "@/app/actions";

type Action = (form: FormData) => Promise<Result | void>;

/**
 * Runs a server action without React's automatic form reset, so nobody loses what they typed to a validation error.
 * Pass `clear` to empty the form after it succeeds.
 */
export function ActionForm({ action, clear, confirm, children, className }: {
  action: Action; clear?: boolean; confirm?: string; children: React.ReactNode; className?: string;
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<Result>({});
  return (
    <form
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        if (confirm && !window.confirm(confirm)) return;
        const form = event.currentTarget;
        const data = new FormData(form);
        start(async () => {
          const next = (await action(data)) ?? {};
          setResult(next);
          if (clear && !next.error) form.reset();
        });
      }}
    >
      <fieldset className="plain" disabled={pending}>{children}</fieldset>
      <div role="status">
        {result.error && <p className="notice bad">{result.error}</p>}
        {result.ok && !pending && <p className="notice good">{result.ok}</p>}
      </div>
    </form>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

export function CopyButton({ value, label = "Copy link" }: { value: string; label?: string }) {
  const [state, setState] = useState<"" | "Copied" | "Couldn't copy">("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button" className="button quiet" aria-live="polite"
      onClick={async () => {
        try { await navigator.clipboard.writeText(value); setState("Copied"); } catch { setState("Couldn't copy"); }
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setState(""), 2000);
      }}
    >
      {state || label}
    </button>
  );
}

/** Time zone picker. With detect, it starts on the visitor's own zone. */
export function ZoneSelect({ zones, value, detect }: { zones: string[]; value?: string; detect?: boolean }) {
  const [zone, setZone] = useState(value ?? "UTC");
  useEffect(() => { if (detect) setZone(Intl.DateTimeFormat().resolvedOptions().timeZone); }, [detect]);
  const options = zones.includes(zone) ? zones : [zone, ...zones];
  return (
    <select name="timezone" value={zone} onChange={(e) => setZone(e.target.value)}>
      {options.map((z) => <option key={z} value={z}>{z.replaceAll("_", " ")}</option>)}
    </select>
  );
}
