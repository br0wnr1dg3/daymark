"use client";
import { useState, useTransition } from "react";
import { createInvite } from "@/app/actions";
import { CopyButton } from "./forms";

export function InviteButton({ teamId }: { teamId: number }) {
  const [pending, start] = useTransition();
  const [invite, setInvite] = useState<{ url?: string; error?: string }>({});
  return (
    <>
      <button type="button" className="button" disabled={pending} onClick={() => start(async () => setInvite(await createInvite(teamId)))}>Create an invite link</button>
      <div role="status">{invite.error && <p className="notice bad">{invite.error}</p>}{invite.url && <p>Send this to one person. It works once, for a week.</p>}</div>
      {invite.url && <><input readOnly aria-label="Invite link" value={invite.url} /><CopyButton value={invite.url} /></>}
    </>
  );
}
