import { describe, expect, it } from "vitest";
import type { Claim, ClaimEvidence } from "../lib/contracts/claim-verification.ts";
import { buildClaimGraphBranches, claimTone, evidenceTone } from "../components/visualizations/ClaimEvidenceGraph.tsx";

function claim(id: string, status: Claim["status"] = "insufficient_sources"): Claim {
  return {
    id,
    text: `Fact ${id}`,
    sourceTweetId: "tweet-1",
    sourceSpan: null,
    checkability: "checkable",
    status,
    confidence: 0.5,
    explanation: "Assessment from available sources.",
    evidenceIds: [],
    limitations: [],
  };
}

function source(id: string, claimId: string, relation: ClaimEvidence["relation"] = "context"): ClaimEvidence {
  return {
    id,
    claimId,
    url: `https://${id}.example/report`,
    canonicalUrl: `https://${id}.example/report`,
    domain: `${id}.example`,
    title: `Source ${id}`,
    publisher: id,
    publishedAt: null,
    retrievedAt: "2026-11-28T00:00:00.000Z",
    relation,
    excerpt: "Returned source excerpt.",
    sourceType: "makerend_web_search",
    underlyingSourceKey: null,
    provenance: {},
  };
}

describe("claim evidence graph model", () => {
  it("builds one fact branch per claim and attaches only sources for that claim", () => {
    const claims = [claim("a"), claim("b")];
    const branches = buildClaimGraphBranches(claims, [source("one", "a"), source("two", "a"), source("orphan", "missing")]);
    expect(branches.map((branch) => branch.claim.id)).toEqual(["a", "b"]);
    expect(branches.map((branch) => branch.evidence.map((item) => item.id))).toEqual([["one", "two"], []]);
  });

  it("assigns stable visual tones to claim and source relations", () => {
    expect(claimTone("supported_by_available_evidence")).toBe("support");
    expect(claimTone("contradicted_by_available_evidence")).toBe("contradiction");
    expect(claimTone("mixed_evidence")).toBe("mixed");
    expect(claimTone("insufficient_sources")).toBe("neutral");
    expect(evidenceTone("supports")).toBe("support");
    expect(evidenceTone("contradicts")).toBe("contradiction");
    expect(evidenceTone("context")).toBe("neutral");
    expect(evidenceTone("not_relevant")).toBe("neutral");
  });
});
