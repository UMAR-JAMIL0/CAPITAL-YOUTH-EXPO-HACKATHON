import { NextResponse } from "next/server";
import { z } from "zod";
import { DEEPSEEK_SEARCH_MAX_CANDIDATES, DEEPSEEK_SEARCH_REFERENCE_COUNT } from "../../../../../../../lib/server/deepseek-claim-search.ts";
import { searchClaimForReport } from "../../../../../../../lib/analysis/claim-verification/run-claim-verification.ts";
import { readSessionIdFromCookieHeader } from "../../../../../../../lib/server/session.ts";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();
const bodySchema = z.object({
  query: z.string().trim().min(1).max(128).optional(),
  count: z.number().int().min(1).max(DEEPSEEK_SEARCH_MAX_CANDIDATES).optional(),
}).strict();

export async function POST(request: Request, context: { params: Promise<{ reportId: string; claimId: string }> }): Promise<Response> {
  const sessionId = readSessionIdFromCookieHeader(request.headers.get("cookie"));
  const params = await context.params;
  if (!sessionId || !uuidSchema.safeParse(params.reportId).success) return NextResponse.json({ error: "report_not_found" }, { status: 404 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_search_options", maximumSearchCandidates: DEEPSEEK_SEARCH_MAX_CANDIDATES, maximumEvidenceReferences: DEEPSEEK_SEARCH_REFERENCE_COUNT }, { status: 400 });
  try {
    const result = await searchClaimForReport(params.reportId, sessionId, params.claimId, parsed.data);
    return result ? NextResponse.json(result) : NextResponse.json({ error: "report_not_found" }, { status: 404 });
  } catch (error) {
    const code = error instanceof Error ? error.message : "claim_search_failed";
    const safe = ["claims_not_extracted", "claim_not_found", "claim_not_checkable"].includes(code) ? code : "claim_search_failed";
    return NextResponse.json({ error: safe, maximumEvidenceReferences: DEEPSEEK_SEARCH_REFERENCE_COUNT }, { status: safe === "claim_search_failed" ? 502 : 409 });
  }
}
