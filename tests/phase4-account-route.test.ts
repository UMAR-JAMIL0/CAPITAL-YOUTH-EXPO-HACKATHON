import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  env: {
    INGESTION_MODE: "fixture" as "fixture" | "live",
    SCRAPEBADGER_API_KEY: "test",
    SCRAPEBADGER_BASE_URL: "https://scrapebadger.com",
    SCRAPEBADGER_MIN_CREDITS_REQUIRED: 0,
    SCRAPEBADGER_CACHE_TTL_HOURS: 24,
  },
  cached: null as any,
  audits: [] as any[],
  stored: [] as any[],
}));

vi.mock("../lib/server/env.ts", () => ({ getServerEnv: () => state.env }));
vi.mock("../lib/repositories/account-analysis-cache.ts", () => ({
  getAccountAnalysisCache: async () => state.cached,
  recordProviderRequestAudit: async (input: unknown) => { state.audits.push(input); return input; },
  countReturnedItems: (payload: any) => Array.isArray(payload?.data) ? payload.data.length : null,
  putAccountAnalysisCache: async (input: unknown) => { state.stored.push(input); return input; },
}));
vi.mock("../lib/analysis/account-behavior/run-account-check.ts", () => ({
  runAccountBehaviorCheck: async (input: any) => ({ profile: input.profile, tweets: input.tweets, result: { version: 1, analyzedAccountCount: 1, scoredAccountCount: 1, highLikelihoodCount: 0, assessments: [], aggregate: { status: "low_signals", highLikelihoodRatio: 0, summary: "low" }, limitations: [] } }),
}));

import { POST } from "../app/api/accounts/analyze/route.ts";

describe("account behavior analysis route", () => {
  it("serves fixture analysis with zero provider cost", async () => {
    state.env.INGESTION_MODE = "fixture";
    state.audits.length = 0;
    const response = await POST(new Request("http://localhost/api/accounts/analyze", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "XDevelopers" }) }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.source).toBe("fixture");
    expect(body.totalCreditsUsed).toBe(0);
    expect(body.result.version).toBe(1);
    expect(state.audits).toHaveLength(0);
  });

  it("returns a cached account result without a provider request", async () => {
    state.cached = { cacheKey: "cached", username: "example", totalCreditsUsed: 32, requestCount: 2, fetchedAt: "2026-11-28T00:00:00.000Z", expiresAt: "2026-12-01T00:00:00.000Z", normalizedProfile: {}, normalizedTweets: [], assessmentResult: { version: 1 } };
    const response = await POST(new Request("http://localhost/api/accounts/analyze", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "example" }) }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.source).toBe("cache");
    expect(body.totalCreditsUsed).toBe(32);
    state.cached = null;
  });
});
