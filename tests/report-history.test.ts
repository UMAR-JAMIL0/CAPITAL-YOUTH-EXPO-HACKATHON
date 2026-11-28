import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  filters: [] as Array<[string, unknown]>,
  selected: "",
  order: {} as { column?: string; ascending?: boolean },
  limit: 0,
  rows: [] as Array<Record<string, unknown>>,
  error: null as unknown,
  reads: 0,
}));

vi.mock("../lib/server/supabase-admin.ts", () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => {
      expect(table).toBe("analysis_reports");
      state.reads += 1;
      const chain = {
        select: (columns: string) => { state.selected = columns; return chain; },
        eq: (column: string, value: unknown) => { state.filters.push([column, value]); return chain; },
        order: (column: string, options: { ascending: boolean }) => {
          state.order = { column, ascending: options.ascending };
          return chain;
        },
        limit: async (limit: number) => {
          state.limit = limit;
          return { data: state.rows, error: state.error };
        },
      };
      return chain;
    },
  }),
}));

import { GET } from "../app/api/reports/route.ts";
import { listReportsForSession } from "../lib/repositories/reports.ts";

const sessionId = "00000000-0000-4000-8000-000000000002";
const reportId = "00000000-0000-4000-8000-000000000001";

function request(query = "", cookie = `analysis_session_id=${sessionId}`): Request {
  return new Request(`https://example.test/api/reports${query}`, { headers: { cookie } });
}

describe("session-scoped report history", () => {
  beforeEach(() => {
    state.filters = [];
    state.selected = "";
    state.order = {};
    state.limit = 0;
    state.rows = [];
    state.error = null;
    state.reads = 0;
  });

  it("returns empty history without a valid session and does not read the database", async () => {
    for (const cookie of ["", "analysis_session_id=invalid"]) {
      const response = await GET(request("", cookie));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ data: [] });
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    }
    expect(state.reads).toBe(0);
  });

  it("filters by the cookie session, orders newest first, and returns only summaries", async () => {
    state.rows = [{
      id: reportId,
      session_id: sessionId,
      input_url: "https://x.com/example/status/123",
      canonical_url: "https://x.com/i/status/123",
      input_type: "post",
      status: "completed",
      overall_status: null,
      credits_used: 5,
      created_at: "2026-11-28T00:00:00.000Z",
      completed_at: null,
      source_meta: { private: true },
      config_snapshot: { secret: "must not leak" },
    }];
    const response = await GET(request("?sessionId=someone-else&limit=99999"));
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(state.filters).toEqual([["session_id", sessionId]]);
    expect(state.order).toEqual({ column: "created_at", ascending: false });
    expect(state.limit).toBe(50);
    expect(state.selected).not.toContain("*");
    expect(payload.data[0]).toEqual({
      id: reportId,
      inputUrl: "https://x.com/example/status/123",
      canonicalUrl: "https://x.com/i/status/123",
      inputType: "post",
      status: "completed",
      overallStatus: null,
      creditsUsed: 5,
      createdAt: "2026-11-28T00:00:00.000Z",
      completedAt: null,
    });
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("normalizes invalid limits and bounds direct repository callers", async () => {
    await GET(request("?limit=invalid"));
    expect(state.limit).toBe(20);
    await GET(request("?limit=-1"));
    expect(state.limit).toBe(1);
    await listReportsForSession(sessionId, Number.POSITIVE_INFINITY);
    expect(state.limit).toBe(20);
    await listReportsForSession(sessionId, 999);
    expect(state.limit).toBe(50);
  });

  it("returns a generic unavailable response without leaking database details", async () => {
    state.error = { message: "sensitive database details" };
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "report_history_read_failed" });
  });
});
