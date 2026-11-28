import { NextResponse } from "next/server";
import { z } from "zod";
import { evaluateClaimsForReport } from "../../../../../../../lib/analysis/claim-verification/run-claim-verification.ts";
import { readSessionIdFromCookieHeader } from "../../../../../../../lib/server/session.ts";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();
const bodySchema = z.object({ evidenceRelations: z.array(z.object({ evidenceId: z.string().min(1), relation: z.enum(["supports", "contradicts", "context", "not_relevant"]) })).max(100) }).strict();

export async function POST(request: Request, context: { params: Promise<{ reportId: string; claimId: string }> | { reportId: string; claimId: string } }): Promise<Response> {
  const sessionId = readSessionIdFromCookieHeader(request.headers.get("cookie"));
  const params = await context.params;
  if (!sessionId || !uuidSchema.safeParse(params.reportId).success) return NextResponse.json({ error: "report_not_found" }, { status: 404 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_evidence_relations" }, { status: 400 });
  try {
    const result = await evaluateClaimsForReport(params.reportId, sessionId, params.claimId, parsed.data.evidenceRelations);
    return result ? NextResponse.json(result) : NextResponse.json({ error: "report_not_found" }, { status: 404 });
  } catch (error) {
    const code = error instanceof Error ? error.message : "claim_evaluation_failed";
    const safe = ["claims_not_extracted", "claim_not_found", "claim_not_checkable", "claim_evidence_not_found"].includes(code) ? code : "claim_evaluation_failed";
    return NextResponse.json({ error: safe }, { status: safe === "claim_evaluation_failed" ? 500 : 409 });
  }
}
