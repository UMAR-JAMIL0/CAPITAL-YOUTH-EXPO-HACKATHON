import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  report: {
    id: "00000000-0000-4000-8000-000000000001",
    inputType: "post" as const,
    sourceMeta: { cacheKey: "fixture:post" },
    analysisResults: [] as unknown[],
  },
  writes: [] as Array<{ feature: string; input: any }>,
  runs: [] as unknown[],
  source: null as any,
}));

vi.mock("../lib/repositories/reports.ts", () => ({
  getReportDetailsForSession: vi.fn(async () => state.report),
  updateAnalysisResult: vi.fn(async (_reportId: string, feature: string, input: any) => {
    state.writes.push({ feature, input });
    state.report.analysisResults = [{ feature_name: feature, visual_payload: input.visualPayload }];
  }),
  recordClaimVerificationRun: vi.fn(async (input: unknown) => { state.runs.push(input); }),
}));
vi.mock("../lib/repositories/source-cache.ts", () => ({ getFreshSourceCache: vi.fn(async () => state.source) }));
vi.mock("../lib/repositories/account-analysis-cache.ts", () => ({ recordProviderRequestAudit: vi.fn(async () => ({})) }));

import { evaluateClaimsForReport, extractClaimsForReport } from "../lib/analysis/claim-verification/run-claim-verification.ts";

describe("Phase 7 cached claim workflow", () => {
  it("extracts from cached post text and persists versioned run metadata", async () => {
    state.report.analysisResults = [];
    state.writes.length = 0;
    state.runs.length = 0;
    state.source = { normalizedResult: { post: { providerId: "post-1", text: "The city opened 3 shelters in 2024." } } };
    const result = await extractClaimsForReport(state.report.id, "00000000-0000-4000-8000-000000000002");
    expect(result?.result.claims).toHaveLength(1);
    expect(result?.result.providerUsage.creditsUsed).toBe(0);
    expect(state.writes[0].feature).toBe("claim_verification");
    expect(state.runs).toHaveLength(1);
  });

  it("requires stored evidence IDs and preserves reviewed relations", async () => {
    const claim = state.report.analysisResults.length ? (state.report.analysisResults[0] as any).visual_payload.claims[0] : null;
    expect(claim).toBeTruthy();
    const evidence = {
      id: "evidence-1", claimId: claim.id, url: "https://news.example/source", canonicalUrl: "https://news.example/source", domain: "news.example", title: "Report", publisher: "News", publishedAt: null, retrievedAt: "2026-11-28T00:00:00.000Z", relation: "context", excerpt: "Three shelters opened.", sourceType: "bing_web_search_result", underlyingSourceKey: null, provenance: {},
    };
    state.report.analysisResults = [{ feature_name: "claim_verification", visual_payload: { ...(state.report.analysisResults[0] as any).visual_payload, evidence: [evidence] } }];
    const result = await evaluateClaimsForReport(state.report.id, "00000000-0000-4000-8000-000000000002", claim.id, [{ evidenceId: "evidence-1", relation: "supports" }]);
    expect(result?.result.claims[0].status).toBe("supported_by_available_evidence");
    expect(result?.result.evidence[0].provenance.relationReviewedBy).toBe("user");
  });
});
