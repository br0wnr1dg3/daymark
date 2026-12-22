import { cookies } from "next/headers";
import { connectAccount } from "@/lib/accounts";
import { currentUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { isProvider, redirectUri, requestTokens } from "@/lib/providers";

export async function GET(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  if (!isProvider(provider)) return new Response("Not found", { status: 404 });
  const back = (result: string) => Response.redirect(`${env.appUrl}/settings?connect=${result}#calendars`);
  const user = await currentUser();
  if (!user) return Response.redirect(`${env.appUrl}/login`);

  const query = new URL(request.url).searchParams;
  const jar = await cookies();
  const [state, verifier] = (jar.get("daymark_connect")?.value ?? "").split(".");
  jar.delete({ name: "daymark_connect", path: "/api/connect" });
  // The state must match the one this browser started with, or someone could attach their calendar to another person's account.
  if (!state || !verifier || query.get("state") !== state) return back("expired");
  const code = query.get("code");
  if (!code) return back("declined");
  try {
    await connectAccount(user.id, provider, await requestTokens(provider, {
      grant_type: "authorization_code", code, redirect_uri: redirectUri(provider), code_verifier: verifier,
    }));
    return back("done");
  } catch (error) {
    console.error(`Connecting ${provider} failed:`, error instanceof Error ? error.message : error);
    return back("failed");
  }
}
