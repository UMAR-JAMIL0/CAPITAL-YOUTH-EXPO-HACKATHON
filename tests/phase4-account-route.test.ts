import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  cached: null as any,
  history: [] as any[],
  audits: [] as any[],
  stored: [] as any[],
  providerCalls: [] as string[],
}));

vi.mock("../lib/server/account-env.ts", () => ({
  getAccountEnv: () => ({
    SCRAPEBADGER_API_KEY: "test-key",
    SCRAPEBADGER_BASE_URL: "https://scrapebadger.com",
    SCRAPEBADGER_MIN_CREDITS_REQUIRED: 0,
    SCRAPEBADGER_CACHE_TTL_HOURS: 24,
  }),
}));
vi.mock("../lib/scrapebadger.ts", () => ({
  ScrapeBadgerClient: class {
    async getUserByUsername(username: string) {
      state.providerCalls.push("profile:" + username);
      return { data: { id: "account-1" }, status: 200, creditsUsed: 1 };
    }
    async getUserLatestTweets(username: string) {
      state.providerCalls.push("tweets:" + username);
      return { data: { data: [] }, status: 200, creditsUsed: 21 };
    }
  },
}));
vi.mock("../lib/server/scrapebadger-source.ts", () => ({
  mapUserResponse: () => ({ profile: { providerId: "account-1", username: "example" } }),
  mapTweetsResponse: () => [],
}));
vi.mock("../lib/repositories/account-analysis-cache.ts", () => ({
  getAccountAnalysisCache: async () => state.cached,
  putAccountAnalysisCache: async (input: unknown) => { state.stored.push(input); return input; },
  recordAccountAnalysisHistory: async (sessionId: string, cacheKey: string) => { state.history.push({ sessionId, cacheKey }); },
  recordProviderRequestAudit: async (input: unknown) => { state.audits.push(input); return input; },
  countReturnedItems: () => 0,
}));
vi.mock("../lib/analysis/account-behavior/run-account-check.ts", () => ({
  runAccountBehaviorCheck: async (input: any) => ({
    result: { version: 1, username: input.username, aggregate: { status: "insufficient_data" }, assessments: [], limitations: [] },
  }),
}));
vi.mock("../lib/server/local-account-cache.ts", () => ({
  getLocalAccountCache: async () => null,
  linkLocalAccountHistory: async () => undefined,
  putLocalAccountCache: async () => undefined,
}));

import { POST } from "../app/api/accounts/analyze/route.ts";

function request(body: unknown, cookie?: string): Request {
  return new Request("http://localhost/api/accounts/analyze", {
    method: "POST",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}

describe("account behavior analysis route", () => {
  beforeEach(() => {
    state.cached = null;
    state.history.length = 0;
    state.audits.length = 0;
    state.stored.length = 0;
    state.providerCalls.length = 0;
  });

  it("uses live provider data, persists it, and creates a browser session", async () => {
    const response = await POST(request({ username: "Example" }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toMatch(/^analysis_session_id=.*HttpOnly/);
    expect(body.source).toBe("scrapebadger");
    expect(body.totalCreditsUsed).toBe(22);
    expect(body.result.aggregate.status).toBe("insufficient_data");
    expect(state.providerCalls).toEqual(["profile:example", "tweets:example"]);
    expect(state.stored).toHaveLength(1);
    expect(state.history).toHaveLength(1);
  });

  it("records session history for a cache hit without provider requests", async () => {
    state.cached = {
      cacheKey: "cached-key",
      username: "example",
      sourceProvider: "scrapebadger",
      normalizedProfile: { username: "example" },
      normalizedTweets: [],
      assessmentResult: { version: 1 },
      sourceMeta: {},
      totalCreditsUsed: 32,
      requestCount: 2,
      fetchedAt: "2026-11-28T00:00:00.000Z",
      expiresAt: "2026-12-01T00:00:00.000Z",
    };
    const sessionId = "00000000-0000-4000-8000-000000000002";
    const response = await POST(request({ username: "example" }, `analysis_session_id=${sessionId}`));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.source).toBe("cache");
    expect(body.totalCreditsUsed).toBe(32);
    expect(state.providerCalls).toHaveLength(0);
    expect(state.history).toEqual([{ sessionId, cacheKey: "cached-key" }]);
  });

  it("rejects malformed usernames before calling the provider", async () => {
    const response = await POST(request({ username: "bad/name" }));
    expect(response.status).toBe(400);
    expect(state.providerCalls).toHaveLength(0);
  });
});
