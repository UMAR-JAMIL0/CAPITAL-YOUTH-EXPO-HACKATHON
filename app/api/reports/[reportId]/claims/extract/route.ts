import { NextResponse } from "next/server";
import { z } from "zod";
import { extractClaimsForReport } from "../../../../../../lib/analysis/claim-verification/run-claim-verification.ts";
import { readSessionIdFromCookieHeader } from "../../../../../../lib/server/session.ts";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();

export async function POST(request: Request, context: { params: Promise<{ reportId: string }> | { reportId: string } }): Promise<Response> {
  const sessionId = readSessionIdFromCookieHeader(request.headers.get("cookie"));
  const { reportId } = await context.params;
  if (!sessionId || !uuidSchema.safeParse(reportId).success) return NextResponse.json({ error: "report_not_found" }, { status: 404 });
  try {
    const result = await extractClaimsForReport(reportId, sessionId);
    return result ? NextResponse.json(result) : NextResponse.json({ error: "report_not_found" }, { status: 404 });
  } catch (error) {
    const code = error instanceof Error ? error.message : "claim_extraction_failed";
    const safe = ["claim_source_cache_key_missing", "claim_source_cache_unavailable"].includes(code) ? code : "claim_extraction_failed";
    return NextResponse.json({ error: safe }, { status: safe === "claim_extraction_failed" ? 500 : 503 });
  }
}
