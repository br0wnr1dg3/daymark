import { handleStripeEvent } from "@/lib/payments";

/** Stripe calls this when a checkout is paid, fails or expires. Each host has their own address and signing secret. */
export async function POST(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  try {
    await handleStripeEvent(Number((await params).userId) || 0, await request.text(), request.headers.get("stripe-signature") ?? "");
    return Response.json({ received: true });
  } catch (error) {
    // Any error makes Stripe send the event again later.
    console.error("A Stripe event was not handled:", error instanceof Error ? error.message : error);
    return Response.json({ error: "Not handled" }, { status: 400 });
  }
}
