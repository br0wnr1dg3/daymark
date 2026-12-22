import { get } from "@/lib/db";
export const dynamic = "force-dynamic";
export const GET = () => { get("SELECT 1"); return Response.json({ ok: true }); };
