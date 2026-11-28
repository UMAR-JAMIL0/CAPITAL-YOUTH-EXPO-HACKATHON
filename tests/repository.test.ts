import { beforeEach, describe, expect, it, vi } from "vitest";

const reportRow = {
  id: "00000000-0000-4000-8000-000000000001",
  session_id: "00000000-0000-4000-8000-000000000002",
  input_url: "https://x.com/example/status/123",
  canonical_url: "https://x.com/i/status/123",
  input_type: "post",
  status: "pending",
  overall_status: null,
  source_provider: "scrapebadger",
  contract_version: 1,
  source_meta: {},
  coverage: {},
  config_snapshot: {},
  credits_used: 0,
  rate_limit: {},
  created_at: "2024-01-01T00:00:00.000Z",
  completed_at: null,
};

const { state, fakeDb } = vi.hoisted(() => {
  const state = {
    inserted: [] as Array<{ table: string; values: unknown }>,
    upserted: [] as Array<{ table: string; values: unknown }>,
    reads: [] as Array<{ table: string; filters: Record<string, string> }>,
  };
  const makeChain = (table: string) => {
    const chain: Record<string, any> = {};
    chain.insert = (values: unknown) => {
      state.inserted.push({ table, values });
      return chain;
    };
    chain.upsert = (values: unknown) => {
      state.upserted.push({ table, values });
      return chain;
    };
    chain.select = () => chain;
    chain.eq = (column: string, value: string) => {
      const last = state.reads[state.reads.length - 1];
      if (last?.table === table) last.filters[column] = value;
      return chain;
    };
    chain.single = async () => ({ data: reportRow, error: null });
    chain.maybeSingle = async () => ({ data: reportRow, error: null });
    chain.then = (resolve: (value: unknown) => unknown) =>
      Promise.resolve({
        data: table === "analysis_results" ? chain._values ?? [] : reportRow,
        error: null,
      }).then(resolve);
    Object.defineProperty(chain, "_values", {
      get: () => state.upserted.findLast((entry) => entry.table === table)?.values,
    });
    return chain;
  };
  const fakeDb = {
    from: (table: string) => {
      state.reads.push({ table, filters: {} });
      return makeChain(table);
    },
  };
  return { state, fakeDb };
});

vi.mock("../lib/server/supabase-admin.ts", () => ({
  getSupabaseAdmin: () => fakeDb,
}));

import {
  FEATURE_NAMES,
  appendReportEvent,
  createFeaturePlaceholders,
  createReportShell,
  getReportForSession,
} from "../lib/repositories/reports.ts";

describe("Phase 2 report repository", () => {
  beforeEach(() => {
    state.inserted.length = 0;
    state.upserted.length = 0;
    state.reads.length = 0;
    reportRow.created_at = "2024-01-01T00:00:00.000Z";
  });

  it("creates a report shell with session and canonical URL", async () => {
    reportRow.created_at = "2026-11-28 10:44:23.925211+00";
    const result = await createReportShell({
      sessionId: "00000000-0000-4000-8000-000000000002",
      inputUrl: "https://x.com/example/status/123",
      canonicalUrl: "https://x.com/i/status/123",
      inputType: "post",
      configSnapshot: { contractVersion: 1 },
    });
    expect(result.id).toBe(reportRow.id);
    expect(result.createdAt).toBe("2026-11-28T10:44:23.925Z");
    expect(state.inserted[0].table).toBe("analysis_reports");
    expect((state.inserted[0].values as Record<string, unknown>).session_id).toBe(
      reportRow.session_id,
    );
  });

  it("creates all six feature placeholders idempotently", async () => {
    const result = await createFeaturePlaceholders(reportRow.id);
    expect(result).toHaveLength(FEATURE_NAMES.length);
    const rowValues = state.upserted[0].values as Array<Record<string, unknown>>;
    expect(rowValues).toHaveLength(FEATURE_NAMES.length);
    expect(rowValues.map((row) => row.feature_name)).toEqual([...FEATURE_NAMES]);
  });

  it("scopes report reads and event writes by session", async () => {
    await getReportForSession(reportRow.id, reportRow.session_id);
    const read = state.reads.find((entry) => entry.table === "analysis_reports");
    expect(read?.filters.id).toBe(reportRow.id);
    expect(read?.filters.session_id).toBe(reportRow.session_id);

    await appendReportEvent(
      reportRow.id,
      reportRow.session_id,
      { eventType: "test", payload: {} },
    );
    const scoped = state.reads.find(
      (entry) => entry.table === "analysis_reports" && entry.filters.session_id,
    );
    expect(scoped?.filters.session_id).toBe(reportRow.session_id);
    expect(state.inserted.some((entry) => entry.table === "report_events")).toBe(true);
  });
});

