import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  history: [] as any[],
  sessionIds: [] as string[],
  reads: 0,
  error: false,
}));

vi.mock("../lib/server/session.ts", () => ({
  readSessionIdFromCookieHeader: (header: string | null) => {
    const value = header?.match(/analysis_session_id=([^;]+)/)?.[1];
    return value && /^[0-9a-f-]{36}$/i.test(value) ? value : null;
  },
}));
vi.mock("../lib/repositories/account-analysis-cache.ts", () => ({
  listAccountAnalysisHistory: async (sessionId: string) => {
    state.reads += 1;
    state.sessionIds.push(sessionId);
    if (state.error) throw new Error("unavailable");
    return state.history;
  },
}));
vi.mock("../lib/server/local-account-cache.ts", () => ({
  listLocalAccountCacheForSession: async (sessionId: string) => {
    state.sessionIds.push("local:" + sessionId);
    return [];
  },
}));

import { GET } from "../app/api/accounts/history/route.ts";

const sessionA = "00000000-0000-4000-8000-00000000000a";
const sessionB = "00000000-0000-4000-8000-00000000000b";

describe("session-scoped account history route", () => {
  beforeEach(() => {
    state.history = [];
    state.sessionIds = [];
    state.reads = 0;
    state.error = false;
  });

  it("returns empty history without a valid session and does not read the database", async () => {
    const response = await GET(new Request("https://example.test/api/accounts/history"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [] });
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(state.reads).toBe(0);
  });

  it("passes only the browser session to history storage", async () => {
    state.history = [{
      cacheKey: "cache-a",
      username: "example",
      sourceProvider: "scrapebadger",
      assessmentResult: { status: "insufficient_data" },
      normalizedProfile: {
        providerId: "account-1",
        username: "example",
        displayName: "Example",
        description: null,
        profileImageUrl: null,
        profileBannerUrl: null,
        createdAt: "2024-06-12T00:00:00.000Z",
        followersCount: 42,
        followingCount: 18,
        tweetCount: 305,
        listedCount: null,
        verified: false,
        verifiedType: null,
        blueVerified: false,
        protected: false,
        sourceRole: "author",
      },
      normalizedTweets: [],
      sourceMeta: {},
      totalCreditsUsed: 22,
      requestCount: 2,
      fetchedAt: "2026-11-28T00:00:00.000Z",
      expiresAt: "2026-11-29T00:00:00.000Z",
    }];
    const response = await GET(new Request("https://example.test/api/accounts/history", {
      headers: { cookie: `analysis_session_id=${sessionA}` },
    }));
    const payload = await response.json();
    expect(state.sessionIds).toEqual([sessionA]);
    expect(payload.data.map((row: { username: string }) => row.username)).toEqual(["example"]);
    expect(payload.data[0].profile).toMatchObject({ username: "example", createdAt: "2024-06-12T00:00:00.000Z" });
    expect(payload.data[0].graph).toBeNull();
    expect(payload.data[0]).not.toHaveProperty("normalizedTweets");
    expect(payload.data[0]).not.toHaveProperty("rawProfile");
  });

  it("does not use request parameters to select another session", async () => {
    const response = await GET(new Request(`https://example.test/api/accounts/history?sessionId=${sessionB}`, {
      headers: { cookie: `analysis_session_id=${sessionA}` },
    }));
    expect(response.status).toBe(200);
    expect(state.sessionIds).toEqual([sessionA]);
  });

  it("uses only the matching local session history when the repository is unavailable", async () => {
    state.error = true;
    const response = await GET(new Request("https://example.test/api/accounts/history", {
      headers: { cookie: `analysis_session_id=${sessionA}` },
    }));
    expect(response.status).toBe(200);
    expect(state.sessionIds).toEqual([sessionA, "local:" + sessionA]);
  });
});
