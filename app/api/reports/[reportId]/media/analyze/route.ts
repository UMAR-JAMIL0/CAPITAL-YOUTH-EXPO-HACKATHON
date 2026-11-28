import { NextResponse } from "next/server";
import { z } from "zod";
import { runMediaAssessmentForReport } from "../../../../../../lib/analysis/media/run-media-assessment.ts";
import { readSessionIdFromCookieHeader } from "../../../../../../lib/server/session.ts";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();
const bodySchema = z.object({
  action: z.enum(["cached", "refresh"]),
  mediaIndex: z.number().int().min(0).max(49),
}).strict();
type RouteContext = { params: Promise<{ reportId: string }> };

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  const sessionId = readSessionIdFromCookieHeader(request.headers.get("cookie"));
  if (!sessionId) return NextResponse.json({ error: "report_not_found" }, { status: 404 });
  const { reportId } = await context.params;
  if (!uuidSchema.safeParse(reportId).success) return NextResponse.json({ error: "report_not_found" }, { status: 404 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_media_analysis_request" }, { status: 400 });
  try {
    const result = await runMediaAssessmentForReport(reportId, sessionId, parsed.data);
    return result ? NextResponse.json(result) : NextResponse.json({ error: "report_not_found" }, { status: 404 });
  } catch (error) {
    const code = error instanceof Error ? error.message : "media_analysis_failed";
    const safe = [
      "media_source_cache_key_missing",
      "media_source_cache_unavailable",
      "media_post_input_required",
      "media_not_found",
    ].includes(code) ? code : "media_analysis_failed";
    const status = safe === "media_not_found" ? 404 : safe === "media_post_input_required" ? 409 : safe === "media_analysis_failed" ? 500 : 503;
    return NextResponse.json({ error: safe }, { status });
  }
}
