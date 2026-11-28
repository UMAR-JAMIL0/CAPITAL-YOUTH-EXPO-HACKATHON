import { NextResponse } from "next/server";
import { z } from "zod";
import { runNarrativeEvolutionForReport, NARRATIVE_MAX_REQUEST_COUNT } from "../../../../../lib/analysis/narrative-evolution/run-narrative-evolution.ts";
import { readSessionIdFromCookieHeader } from "../../../../../lib/server/session.ts";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();
const querySchema = z.object({
  query: z.string().trim().min(1).max(500),
  queryType: z.enum(["Latest", "Top", "Media"]).optional(),
  cursor: z.string().max(2000).nullable().optional(),
  count: z.number().int().positive().max(NARRATIVE_MAX_REQUEST_COUNT).optional(),
}).strict();
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("cached_analysis") }).strict(),
  z.object({ action: z.literal("refresh"), queries: z.array(querySchema).min(1) }).strict(),
]);
type RouteContext = { params: Promise<{ reportId: string }> };

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  const sessionId = readSessionIdFromCookieHeader(request.headers.get("cookie"));
  if (!sessionId) return NextResponse.json({ error: "report_not_found" }, { status: 404 });
  const { reportId } = await context.params;
  if (!uuidSchema.safeParse(reportId).success) return NextResponse.json({ error: "report_not_found" }, { status: 404 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_narrative_evolution_request", maximumRequestCount: NARRATIVE_MAX_REQUEST_COUNT }, { status: 400 });
  try {
    const result = await runNarrativeEvolutionForReport(reportId, sessionId, parsed.data);
    if (!result) return NextResponse.json({ error: "report_not_found" }, { status: 404 });
    return NextResponse.json(result);
  } catch (error) {
    const code = error instanceof Error ? error.message : "narrative_evolution_failed";
    const safe = ["narrative_source_cache_key_missing", "narrative_source_cache_unavailable"].includes(code) ? code : "narrative_evolution_failed";
    return NextResponse.json({ error: safe }, { status: safe === "narrative_evolution_failed" ? 500 : 503 });
  }
}
