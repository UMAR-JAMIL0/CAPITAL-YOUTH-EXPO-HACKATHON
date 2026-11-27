import { NextResponse } from "next/server";
import { z } from "zod";
import { runPhase5ForReport } from "../../../../../lib/analysis/phase5/run-phase5.ts";
import { readSessionIdFromCookieHeader } from "../../../../../lib/server/session.ts";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();
type RouteContext = { params: Promise<{ reportId: string }> | { reportId: string } };

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  const sessionId = readSessionIdFromCookieHeader(request.headers.get("cookie"));
  if (!sessionId) return NextResponse.json({ error: "report_not_found" }, { status: 404 });
  const { reportId } = await context.params;
  if (!uuidSchema.safeParse(reportId).success) return NextResponse.json({ error: "report_not_found" }, { status: 404 });
  try {
    const result = await runPhase5ForReport(reportId, sessionId);
    if (!result) return NextResponse.json({ error: "report_not_found" }, { status: 404 });
    return NextResponse.json(result);
  } catch (error) {
    const code = error instanceof Error ? error.message : "phase5_failed";
    const safe = ["phase5_source_cache_key_missing", "phase5_source_cache_unavailable"].includes(code) ? code : "phase5_failed";
    return NextResponse.json({ error: safe }, { status: safe === "phase5_failed" ? 500 : 503 });
  }
}
