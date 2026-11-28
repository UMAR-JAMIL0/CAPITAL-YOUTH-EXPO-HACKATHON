import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  snapshot: null as any,
  saved: [] as any[],
  calls: 0,
  shouldFail: false,
  preflightFails: false,
}));

vi.mock("../lib/server/env.ts", () => ({
  getServerEnv: () => ({
    SCRAPEBADGER_API_KEY: "test-key",
    SCRAPEBADGER_BASE_URL: "https://scrapebadger.com",
    SCRAPEBADGER_MIN_CREDITS_REQUIRED: 0,
    SCRAPEBADGER_CACHE_TTL_HOURS: 24,
  }),
}));
vi.mock("../lib/scrapebadger.ts", () => ({
  ScrapeBadgerClient: class {
    async getTrends() {
      state.calls += 1;
      if (state.shouldFail) throw new Error("provider unavailable");
      return { data: { trends: [{ name: "Topic A", rank: 1, volume: 900 }] }, status: 200, creditsUsed: 7 };
    }
  },
}));
vi.mock("../lib/server/scrapebadger-source.ts", () => ({
  mapTrendsResponse: (raw: any) => raw.trends.map((item: any) => ({
    name: item.name, query: null, rank: item.rank, volume: item.volume, category: null, woeid: null,
  })),
}));
vi.mock("../lib/repositories/dashboard-trends.ts", () => ({
  getWorldwideTrendSnapshot: async () => {
    if (state.preflightFails) throw new Error("storage unavailable");
    return state.snapshot;
  },
  putWorldwideTrendSnapshot: async (snapshot: unknown) => { state.saved.push(snapshot); },
}));

import { GET } from "../app/api/trends/route.ts";
import { POST } from "../app/api/trends/refresh/route.ts";

describe("worldwide trends routes", () => {
  beforeEach(() => {
    state.snapshot = null;
    state.saved = [];
    state.calls = 0;
    state.shouldFail = false;
    state.preflightFails = false;
  });

  it("reads a cached snapshot without calling the provider and labels expiry", async () => {
    state.snapshot = {
      scope: "worldwide", source: "scrapebadger", topics: [{ name: "Old", query: null, rank: 1, volume: null, category: null, woeid: null }],
      creditsUsed: 9, fetchedAt: "2026-11-25T00:00:00.000Z", expiresAt: "2026-11-26T00:00:00.000Z",
    };
    const response = await GET();
    const body = await response.json();
    expect(body.scope).toBe("worldwide");
    expect(body.data).toHaveLength(1);
    expect(body.stale).toBe(true);
    expect(state.calls).toBe(0);
  });

  it("returns an explicit empty snapshot when no cache exists", async () => {
    const response = await GET();
    expect(await response.json()).toEqual({ data: null, scope: "worldwide", fetchedAt: null, creditsUsed: null, stale: false });
    expect(state.calls).toBe(0);
  });

  it("refreshes exactly once, stores normalized topics and actual usage", async () => {
    const response = await POST();
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(state.calls).toBe(1);
    expect(body.scope).toBe("worldwide");
    expect(body.data[0]).toMatchObject({ name: "Topic A", rank: 1, volume: 900 });
    expect(body.creditsUsed).toBe(7);
    expect(body.stale).toBe(false);
    expect(state.saved).toHaveLength(1);
    expect(state.saved[0]).toMatchObject({ scope: "worldwide", creditsUsed: 7 });
  });

  it("does not retry a failed provider request", async () => {
    state.shouldFail = true;
    const response = await POST();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: "trend_refresh_failed", creditsUsed: null });
    expect(state.calls).toBe(1);
    expect(state.saved).toHaveLength(0);
  });

  it("checks cache storage before making a paid refresh request", async () => {
    state.preflightFails = true;
    const response = await POST();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "trend_storage_unavailable", creditsUsed: null });
    expect(state.calls).toBe(0);
    expect(state.saved).toHaveLength(0);
  });
});
