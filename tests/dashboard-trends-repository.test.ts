import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ row: null as Record<string, unknown> | null }));

vi.mock("../lib/server/supabase-admin.ts", () => ({
  getSupabaseAdmin: () => ({
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: state.row, error: null }),
      };
      return chain;
    },
  }),
}));

import { getWorldwideTrendSnapshot } from "../lib/repositories/dashboard-trends.ts";

describe("worldwide trend cache repository", () => {
  beforeEach(() => {
    state.row = {
      scope: "worldwide",
      source: "scrapebadger",
      topics: [{ name: "Thanksgiving", query: null, rank: 1, volume: null, category: null, woeid: null }],
      credits_used: 21,
      fetched_at: "2026-11-28T13:58:54.514+00:00",
      expires_at: "2026-11-29T13:58:54.514+00:00",
    };
  });

  it("normalizes Supabase offset timestamps before schema validation", async () => {
    const snapshot = await getWorldwideTrendSnapshot();
    expect(snapshot).toMatchObject({
      fetchedAt: "2026-11-28T13:58:54.514Z",
      expiresAt: "2026-11-29T13:58:54.514Z",
      creditsUsed: 21,
    });
  });

  it("returns null when the cache table has no row", async () => {
    state.row = null;
    await expect(getWorldwideTrendSnapshot()).resolves.toBeNull();
  });
});
