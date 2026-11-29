import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  listed: [] as any[],
  saved: null as any,
  report: null as any,
  accountRows: [] as any[],
  accountById: null as any,
}));

vi.mock("../lib/repositories/shared-results.ts", () => ({
  listSharedAnalysisResults: vi.fn(async () => state.listed),
  getSharedAnalysisResult: vi.fn(async () => state.saved),
  getSharedPostContext: vi.fn(async () => state.report),
}));
vi.mock("../lib/repositories/account-analysis-cache.ts", () => ({
  listRecentAccountAnalysisCache: vi.fn(async () => state.accountRows),
  getAccountAnalysisCacheById: vi.fn(async () => state.accountById),
}));
vi.mock("../lib/analysis/account-behavior/graph.ts", () => ({
  buildAccountBehaviorGraph: vi.fn(() => null),
}));
vi.mock("../lib/repositories/source-cache.ts", () => ({
  getFreshSourceCache: vi.fn(async () => null),
}));

import { GET } from "../app/api/shared-results/route.ts";
import { getSharedAnalysisResult } from "../lib/repositories/shared-results.ts";

const reportId = "00000000-0000-4000-8000-000000000001";
const resultId = "00000000-0000-4000-8000-000000000002";
const claimResult = {
  version: 1,
  status: "partial",
  postId: "post-1",
  extractionVersion: "claims-v1",
  claims: [],
  evidence: [],
  providerUsage: {
    provider: "deepseek_search",
    requestCount: 1,
    creditsUsed: 2,
    documentedCreditsPerRequest: null,
    maxCreditsPerRequest: 100,
    requestsOverLimit: 0,
    requestAudits: [],
  },
  limitations: [],
};

describe("public shared result route", () => {
  beforeEach(() => {
    state.listed = [];
    state.saved = null;
    state.report = null;
    state.accountRows = [];
    state.accountById = null;
    vi.mocked(getSharedAnalysisResult).mockClear();
  });

  it("lists shared claim results for a first-time visitor without a session cookie", async () => {
    state.listed = [{
      id: resultId,
      reportId,
      featureName: "claim_verification",
      inputUrl: "https://x.com/example/status/123",
      status: "completed",
      savedAt: "2026-11-29T09:00:00.000Z",
    }];

    const response = await GET(new Request("https://example.test/api/shared-results?feature=claim-verification"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [{ ...state.listed[0], inputType: "post" }] });
  });

  it("shows the stored claim result on explicit detail read without initiating a new analysis", async () => {
    state.saved = {
      id: resultId,
      reportId,
      featureName: "claim_verification",
      inputUrl: "https://x.com/example/status/123",
      status: "completed",
      savedAt: "2026-11-29T09:00:00.000Z",
      result: claimResult,
      partnerResults: [],
    };
    state.report = {
      canonicalUrl: "https://x.com/example/status/123",
      inputUrl: "https://x.com/example/status/123",
      createdAt: "2026-11-29T08:00:00.000Z",
      sourceCacheKey: null,
    };

    const response = await GET(new Request(`https://example.test/api/shared-results?feature=claim-verification&id=${resultId}`));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      data: {
        result: claimResult,
        report: { id: reportId, inputType: "post", media: [] },
      },
    });
    expect(getSharedAnalysisResult).toHaveBeenCalledWith("claim_verification", resultId);
  });

  it("lists shared account cache entries for visitors without session history", async () => {
    state.accountRows = [{
      id: resultId,
      username: "example",
      assessmentResult: { aggregate: { status: "insufficient_data" } },
      fetchedAt: "2026-11-29T09:00:00.000Z",
    }];

    const response = await GET(new Request("https://example.test/api/shared-results?feature=account-behavior"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [{
      id: resultId,
      reportId: null,
      featureName: "account_behavior",
      inputUrl: "https://x.com/example",
      inputType: "account",
      status: "insufficient_data",
      savedAt: "2026-11-29T09:00:00.000Z",
    }] });
  });
});
