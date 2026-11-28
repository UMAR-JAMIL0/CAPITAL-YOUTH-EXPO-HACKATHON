import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  search: vi.fn(async () => ({ reportId: "00000000-0000-4000-8000-000000000001", result: {}, source: "cache" })),
  evaluate: vi.fn(async () => ({ reportId: "00000000-0000-4000-8000-000000000001", result: {}, source: "cache" })),
}));

vi.mock("../lib/analysis/claim-verification/run-claim-verification.ts", () => ({
  searchClaimForReport: mocks.search,
  evaluateClaimsForReport: mocks.evaluate,
}));

import { POST as searchPost } from "../app/api/reports/[reportId]/claims/[claimId]/search/route.ts";
import { POST as evaluatePost } from "../app/api/reports/[reportId]/claims/[claimId]/evaluate/route.ts";

const params = { reportId: "00000000-0000-4000-8000-000000000001", claimId: "claim-123" };
const context = { params: Promise.resolve(params) };
const cookie = "analysis_session_id=00000000-0000-4000-8000-000000000002";

describe("Phase 7 claim routes", () => {
  it("requires a session before searching", async () => {
    const response = await searchPost(new Request("https://local.test", { method: "POST", body: "{}" }), context);
    expect(response.status).toBe(404);
    expect(mocks.search).not.toHaveBeenCalled();
  });

  it("rejects a count above the provider's documented maximum", async () => {
    const response = await searchPost(new Request("https://local.test", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ count: 51 }) }), context);
    expect(response.status).toBe(400);
    expect(mocks.search).not.toHaveBeenCalled();
  });

  it("passes bounded search parameters to the server service", async () => {
    mocks.search.mockClear();
    const response = await searchPost(new Request("https://local.test", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ query: "claim example", count: 50 }) }), context);
    expect(response.status).toBe(200);
    expect(mocks.search).toHaveBeenCalledWith(params.reportId, "00000000-0000-4000-8000-000000000002", params.claimId, { query: "claim example", count: 50 });
  });

  it("only accepts relation choices for already stored evidence IDs", async () => {
    mocks.evaluate.mockClear();
    const response = await evaluatePost(new Request("https://local.test", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ evidenceRelations: [{ evidenceId: "evidence-1", relation: "supports" }] }) }), context);
    expect(response.status).toBe(200);
    expect(mocks.evaluate).toHaveBeenCalledWith(params.reportId, "00000000-0000-4000-8000-000000000002", params.claimId, [{ evidenceId: "evidence-1", relation: "supports" }]);
  });
});
