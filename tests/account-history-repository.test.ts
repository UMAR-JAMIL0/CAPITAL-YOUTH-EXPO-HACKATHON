import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  calls: [] as Array<{ table: string; filters: Array<[string, unknown]>; keys: string[]; values: unknown[]; selected: string; limit: number }>,
  rowsByTable: {} as Record<string, unknown[]>,
  written: [] as unknown[],
}));

vi.mock("../lib/server/supabase-admin.ts", () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => {
      const call = { table, filters: [] as Array<[string, unknown]>, keys: [] as string[], values: [] as unknown[], selected: "", limit: 0 };
      state.calls.push(call);
      const chain = {
        select: (columns: string) => { call.selected = columns; return chain; },
        eq: (column: string, value: unknown) => { call.filters.push([column, value]); return chain; },
        in: (column: string, values: string[]) => { call.keys = values; call.values.push(column); return chain; },
        order: () => chain,
        limit: async (limit: number) => { call.limit = limit; return { data: state.rowsByTable[table] ?? [], error: null }; },
        upsert: async (value: unknown, options: unknown) => {
          state.written.push({ table, value, options });
          return { error: null };
        },
      };
      return chain;
    },
  }),
}));

import { listAccountAnalysisHistory, recordAccountAnalysisHistory } from "../lib/repositories/account-analysis-cache.ts";

const sessionA = "00000000-0000-4000-8000-00000000000a";
const sessionB = "00000000-0000-4000-8000-00000000000b";

describe("account history repository isolation", () => {
  beforeEach(() => {
    state.calls = [];
    state.written = [];
    state.rowsByTable = {
      account_analysis_session_history: [{ cache_key: "cache-a", checked_at: "2026-11-28T01:00:00.000Z" }],
      account_analysis_cache: [{
        id: "row-a",
        cache_key: "cache-a",
        username: "example",
        source_provider: "scrapebadger",
        normalized_profile: {},
        normalized_tweets: [],
        assessment_result: { aggregate: { status: "insufficient_data" } },
        source_meta: {},
        total_credits_used: 12,
        request_count: 1,
        fetched_at: "2026-11-28T00:00:00.000Z",
        expires_at: "2026-11-29T00:00:00.000Z",
        last_used_at: "2026-11-28T00:00:00.000Z",
        created_at: "2026-11-28T00:00:00.000Z",
      }],
    };
  });

  it("scopes history links by session before resolving reusable cache rows", async () => {
    const rows = await listAccountAnalysisHistory(sessionA, undefined, 20);
    expect(rows.map((row) => row.username)).toEqual(["example"]);
    expect(state.calls[0].table).toBe("account_analysis_session_history");
    expect(state.calls[0].filters).toEqual([["session_id", sessionA]]);
    expect(state.calls[1].table).toBe("account_analysis_cache");
    expect(state.calls[1].keys).toEqual(["cache-a"]);
    expect(state.calls[0].filters).not.toContainEqual(["session_id", sessionB]);
  });

  it("records one access association for the browser session and cache entry", async () => {
    await recordAccountAnalysisHistory(sessionA, "cache-a", "2026-11-28T01:00:00.000Z");
    expect(state.written).toEqual([{
      table: "account_analysis_session_history",
      value: { session_id: sessionA, cache_key: "cache-a", checked_at: "2026-11-28T01:00:00.000Z" },
      options: { onConflict: "session_id,cache_key" },
    }]);
  });
});
