import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ sessionId: "00000000-0000-4000-8000-000000000002" as string | null }));
vi.mock("../lib/server/session.ts", () => ({
  readSessionIdFromCookieHeader: vi.fn(() => state.sessionId),
}));
vi.mock("../lib/analysis/narrative-evolution/run-narrative-evolution.ts", () => ({
  NARRATIVE_MAX_REQUEST_COUNT: 98,
  runNarrativeEvolutionForReport: vi.fn(async () => ({ reportId: "00000000-0000-4000-8000-000000000001" })),
}));

import { POST } from "../app/api/reports/[reportId]/narrative-evolution/route.ts";

const reportId = "00000000-0000-4000-8000-000000000001";

function request(body: unknown): Request {
  return new Request("http://localhost/api/reports/" + reportId + "/narrative-evolution", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "analysis_session_id=test" },
    body: JSON.stringify(body),
  });
}

describe("Phase 6 route", () => {
  it("rejects search counts above the per-request credit ceiling", async () => {
    const runner = await import("../lib/analysis/narrative-evolution/run-narrative-evolution.ts");
    const response = await POST(request({ action: "refresh", queries: [{ query: "test query", count: 99 }] }), { params: Promise.resolve({ reportId }) });
    expect(response.status).toBe(400);
    expect(vi.mocked(runner.runNarrativeEvolutionForReport)).not.toHaveBeenCalled();
  });

  it("requires a session before it can run an analysis", async () => {
    state.sessionId = null;
    const response = await POST(request({ action: "cached_analysis" }), { params: Promise.resolve({ reportId }) });
    expect(response.status).toBe(404);
    state.sessionId = "00000000-0000-4000-8000-000000000002";
  });
});
