import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  report: {
    id: "00000000-0000-4000-8000-000000000001",
    inputType: "post" as const,
    sourceMeta: { cacheKey: "test:post" },
    analysisResults: [] as unknown[],
  },
  writes: [] as Array<{ feature: string; input: any }>,
  runs: [] as unknown[],
  providerAudits: [] as unknown[],
  providerCalls: [] as unknown[],
  providerResult: null as any,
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
vi.mock("../lib/repositories/account-analysis-cache.ts", () => ({ recordProviderRequestAudit: vi.fn(async (input: unknown) => { state.providerAudits.push(input); return {}; }) }));
vi.mock("../lib/server/deepseek-claim-search.ts", () => ({
  DeepSeekClaimSearchProvider: class {
    async searchClaim(claim: { id: string }, options: { query?: string; count?: number }) {
      state.providerCalls.push({ claim, options });
      return state.providerResult;
    }
  },
}));

import { evaluateClaimsForReport, extractClaimsForReport, searchClaimForReport } from "../lib/analysis/claim-verification/run-claim-verification.ts";

beforeEach(() => {
  state.report.analysisResults = [];
  state.writes.length = 0;
  state.runs.length = 0;
  state.providerAudits.length = 0;
  state.providerCalls.length = 0;
  state.providerResult = null;
  state.source = { normalizedResult: { post: { providerId: "post-1", text: "The city opened 3 shelters in 2024." } } };
});

describe("Phase 7 cached claim workflow", () => {
  it("extracts from cached post text and persists versioned run metadata", async () => {
    const result = await extractClaimsForReport(state.report.id, "00000000-0000-4000-8000-000000000002");
    expect(result?.result.claims).toHaveLength(1);
    expect(result?.result.providerUsage.creditsUsed).toBe(0);
    expect(result?.result.providerUsage.provider).toBe("deepseek_search");
    expect(state.writes[0].feature).toBe("claim_verification");
    expect(state.runs).toHaveLength(1);
  });

  it("requires stored evidence IDs and preserves reviewed relations", async () => {
    const extracted = await extractClaimsForReport(state.report.id, "00000000-0000-4000-8000-000000000002");
    const claim = extracted?.result.claims[0];
    if (!claim) throw new Error("expected extracted claim");
    const evidence = ["news.example", "records.example", "wire.example"].map((domain, index) => ({
      id: `evidence-${index + 1}`, claimId: claim.id, url: `https://${domain}/source`, canonicalUrl: `https://${domain}/source`, domain, title: "Report", publisher: domain, publishedAt: null, retrievedAt: "2026-11-28T00:00:00.000Z", relation: "context", excerpt: "Three shelters opened.", sourceType: "deepseek_search_api_result", underlyingSourceKey: null, provenance: {},
    }));
    state.report.analysisResults = [{ feature_name: "claim_verification", visual_payload: { ...extracted?.result, evidence } }];
    const result = await evaluateClaimsForReport(state.report.id, "00000000-0000-4000-8000-000000000002", claim.id, evidence.map((item) => ({ evidenceId: item.id, relation: "supports" as const })));
    expect(result?.result.claims[0].status).toBe("supported_by_available_evidence");
    expect(result?.result.evidence[0].provenance.relationReviewedBy).toBe("user");
  });

  it("persists DeepSeek references, both request audits, and unknown provider credit usage", async () => {
    const extracted = await extractClaimsForReport(state.report.id, "00000000-0000-4000-8000-000000000002");
    const claim = extracted?.result.claims[0];
    expect(claim).toBeTruthy();
    const domains = ["news.example", "records.example", "wire.example", "local.example"];
    const evidence = domains.map((domain, index) => ({
      id: `deepseek-${index + 1}`, claimId: claim!.id, url: `https://${domain}/source`, canonicalUrl: `https://${domain}/source`, domain, title: `Source ${index + 1}`, publisher: domain, publishedAt: null, retrievedAt: "2026-11-28T00:00:00.000Z", relation: index < 3 ? "supports" : "contradicts", excerpt: `A verbatim passage from ${domain}.`, sourceType: "deepseek_search_api_result", underlyingSourceKey: null, provenance: { provider: "deepseek", relationVerifiedAgainstSearchContent: true },
    }));
    const audit = (operation: "web_search" | "claim_classification", endpoint: string) => ({ provider: "deepseek" as const, operation, endpoint, requestParams: { claimId: claim!.id }, httpStatus: 200, creditsUsed: null, cacheHit: false, tokenUsage: { promptTokens: 15, completionTokens: 10, totalTokens: 25 } });
    state.providerResult = {
      evidence,
      creditsUsed: null,
      requestCount: 2,
      limitations: ["provider_usage_unreported"],
      requestAudit: audit("web_search", "https://api.deepseek.com/v1/tools/search"),
      requestAudits: [audit("web_search", "https://api.deepseek.com/v1/tools/search"), audit("claim_classification", "https://api.deepseek.com/v1/chat/completions")],
      tokenUsage: { search: null, classification: { promptTokens: 15, completionTokens: 10, totalTokens: 25 } },
    };

    const result = await searchClaimForReport(state.report.id, "00000000-0000-4000-8000-000000000002", claim!.id, { query: "shelters opened in 2024", count: 10 });

    expect(state.providerCalls).toEqual([{ claim, options: { query: "shelters opened in 2024", count: 10 } }]);
    expect(state.providerAudits).toHaveLength(2);
    expect(result?.result.providerUsage.provider).toBe("deepseek_search");
    expect(result?.result.providerUsage.requestCount).toBe(2);
    expect(result?.result.providerUsage.creditsUsed).toBeNull();
    expect(result?.result.providerUsage.requestAudits.map((item) => item.operation)).toEqual(["web_search", "claim_classification"]);
    expect(result?.result.claims[0].status).toBe("supported_by_available_evidence");
    expect(state.writes.at(-1)?.input.visualPayload.evidence).toHaveLength(4);
  });
});
