import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { currentUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { isProvider, providers, redirectUri } from "@/lib/providers";

/** Sends a host to Google or Microsoft to give Daymark access to their calendars. */
export async function GET(_: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  if (!isProvider(provider) || !env[provider]) return new Response("Not found", { status: 404 });
  if (!(await currentUser())) return Response.redirect(`${env.appUrl}/login`);
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  (await cookies()).set("daymark_connect", `${state}.${verifier}`, {
    httpOnly: true, sameSite: "lax", secure: env.appUrl.startsWith("https://"), path: "/api/connect", maxAge: 600,
  });
  const client = providers[provider];
  const url = new URL(client.authorizeUrl);
  url.search = new URLSearchParams({
    client_id: env[provider].id, redirect_uri: redirectUri(provider), response_type: "code", scope: client.scopes, state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", ...client.authorizeParams,
  }).toString();
  return Response.redirect(url);
}
