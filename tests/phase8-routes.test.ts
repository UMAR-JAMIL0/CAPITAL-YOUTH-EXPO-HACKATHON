import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ sessionId: "00000000-0000-4000-8000-000000000002" as string | null }));
const run = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
vi.mock("../lib/server/session.ts", () => ({ readSessionIdFromCookieHeader: vi.fn(() => state.sessionId) }));
vi.mock("../lib/analysis/media/run-media-assessment.ts", () => ({ runMediaAssessmentForReport: run }));

import { POST } from "../app/api/reports/[reportId]/media/analyze/route.ts";

const params = Promise.resolve({ reportId: "00000000-0000-4000-8000-000000000001" });
function request(body: unknown): Request {
  return new Request("https://local.test", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "analysis_session_id=test" },
    body: JSON.stringify(body),
  });
}

describe("Phase 8 media route", () => {
  it("requires a session before running the analysis", async () => {
    state.sessionId = null;
    const response = await POST(request({ action: "refresh", mediaIndex: 0 }), { params });
    expect(response.status).toBe(404);
    expect(run).not.toHaveBeenCalled();
    state.sessionId = "00000000-0000-4000-8000-000000000002";
  });

  it("accepts a selected media index and never accepts an arbitrary URL", async () => {
    run.mockClear();
    const response = await POST(request({ action: "refresh", mediaIndex: 0, url: "https://attacker.example/image.jpg" }), { params });
    expect(response.status).toBe(400);
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects out-of-range media indexes before the service call", async () => {
    run.mockClear();
    const response = await POST(request({ action: "refresh", mediaIndex: 50 }), { params });
    expect(response.status).toBe(400);
    expect(run).not.toHaveBeenCalled();
  });
});
