import { NextResponse } from "next/server";
import { listReportsForSession } from "../../../lib/repositories/reports.ts";
import { readSessionIdFromCookieHeader } from "../../../lib/server/session.ts";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request): Promise<Response> {
  const sessionId = readSessionIdFromCookieHeader(request.headers.get("cookie"));
  if (!sessionId) return NextResponse.json({ data: [] }, { headers });

  const rawLimit = Number(new URL(request.url).searchParams.get("limit") ?? "20");
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.trunc(rawLimit))) : 20;
  try {
    const data = await listReportsForSession(sessionId, limit);
    return NextResponse.json({ data }, { headers });
  } catch {
    return NextResponse.json({ error: "report_history_read_failed" }, { status: 503, headers });
  }
}
