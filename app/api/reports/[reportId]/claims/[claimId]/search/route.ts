import { NextResponse } from "next/server";
import { z } from "zod";
import { CLAIM_SEARCH_MAX_ITEMS, CLAIM_MAX_CREDITS_PER_REQUEST, BING_SEARCH_DOCUMENTED_CREDITS } from "../../../../../../../lib/server/claim-evidence.ts";
import { searchClaimForReport } from "../../../../../../../lib/analysis/claim-verification/run-claim-verification.ts";
import { readSessionIdFromCookieHeader } from "../../../../../../../lib/server/session.ts";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();
const bodySchema = z.object({
  query: z.string().trim().min(3).max(500).optional(),
  market: z.string().trim().regex(/^[a-z]{2}-[A-Z]{2}$/).optional(),
  count: z.number().int().min(1).max(CLAIM_SEARCH_MAX_ITEMS).optional(),
  offset: z.number().int().nonnegative().optional(),
  safeSearch: z.enum(["off", "moderate", "strict"]).optional(),
}).strict();

export async function POST(request: Request, context: { params: Promise<{ reportId: string; claimId: string }> | { reportId: string; claimId: string } }): Promise<Response> {
  const sessionId = readSessionIdFromCookieHeader(request.headers.get("cookie"));
  const params = await context.params;
  if (!sessionId || !uuidSchema.safeParse(params.reportId).success) return NextResponse.json({ error: "report_not_found" }, { status: 404 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_search_options", maximumItems: CLAIM_SEARCH_MAX_ITEMS, maximumDocumentedCreditsPerRequest: BING_SEARCH_DOCUMENTED_CREDITS }, { status: 400 });
  try {
    const result = await searchClaimForReport(params.reportId, sessionId, params.claimId, parsed.data);
    return result ? NextResponse.json({ ...result, requestCreditGuard: { maxCreditsPerRequest: CLAIM_MAX_CREDITS_PER_REQUEST, documentedCreditsPerRequest: BING_SEARCH_DOCUMENTED_CREDITS } }) : NextResponse.json({ error: "report_not_found" }, { status: 404 });
  } catch (error) {
    const code = error instanceof Error ? error.message : "claim_search_failed";
    const safe = ["claims_not_extracted", "claim_not_found", "claim_not_checkable", "claim_search_credit_limit_exceeded"].includes(code) ? code : "claim_search_failed";
    return NextResponse.json({ error: safe, maximumCreditsPerRequest: CLAIM_MAX_CREDITS_PER_REQUEST }, { status: safe === "claim_search_failed" ? 502 : 409 });
  }
}
