import { describe, expect, it } from "vitest";
import { extractAtomicClaims } from "../lib/analysis/claim-verification/extract.ts";
import { buildClaimVerificationResult } from "../lib/analysis/claim-verification/assess.ts";
import { claimVerificationResultSchema } from "../lib/contracts/claim-verification.ts";
import { CLAIM_SEARCH_MAX_ITEMS, ScrapeBadgerClaimContextProvider } from "../lib/server/claim-evidence.ts";
import { ScrapeBadgerClient } from "../lib/scrapebadger.ts";

function source(claimId: string, id: string, domain: string, relation: "supports" | "contradicts" | "context") {
  return {
    id,
    claimId,
    url: `https://${domain}/${id}`,
    canonicalUrl: `https://${domain}/${id}`,
    domain,
    title: `Source ${id}`,
    publisher: domain,
    publishedAt: null,
    retrievedAt: "2026-01-01T00:00:00.000Z",
    relation,
    excerpt: `Evidence from ${domain}`,
    sourceType: "makerend_search_result",
    underlyingSourceKey: null,
    provenance: {},
  } as const;
}

describe("Phase 7 claim verification", () => {
  it("extracts factual candidates and leaves opinions non-checkable", () => {
    const claims = extractAtomicClaims("The city opened 3 shelters in 2024. I think this is good.", "tweet-1");
    expect(claims).toHaveLength(2);
    expect(claims[0].checkability).toBe("checkable");
    expect(claims[1].checkability).toBe("not_checkable");
    expect(claims[0].sourceSpan?.end).toBeGreaterThan(claims[0].sourceSpan?.start ?? 0);
  });

  it("returns supported when two of three independent sources support the claim", () => {
    const claim = extractAtomicClaims("The city opened 3 shelters in 2024.", "tweet-1")[0];
    const evidence = [
      source(claim.id, "e1", "news.example", "supports"),
      source(claim.id, "e2", "records.example", "supports"),
      source(claim.id, "e3", "wire.example", "contradicts"),
    ];
    const result = buildClaimVerificationResult({ postId: "tweet-1", claims: [claim], evidence });
    expect(result.claims[0].status).toBe("supported_by_available_evidence");
    expect(result.claims[0].evidenceIds).toEqual(["e1", "e2", "e3"]);
    expect(result.overallAssessment?.status).toBe("supported_by_available_evidence");
  });

  it("returns contradicted when two of three independent sources contradict the claim", () => {
    const claim = extractAtomicClaims("The city opened 3 shelters in 2024.", "tweet-1")[0];
    const result = buildClaimVerificationResult({
      postId: "tweet-1",
      claims: [claim],
      evidence: [
        source(claim.id, "e1", "news.example", "contradicts"),
        source(claim.id, "e2", "records.example", "contradicts"),
        source(claim.id, "e3", "wire.example", "supports"),
      ],
    });
    expect(result.claims[0].status).toBe("contradicted_by_available_evidence");
    expect(result.overallAssessment?.status).toBe("contradicted_by_available_evidence");
    expect(result.claims[0].explanation).toContain("does not establish intent");
    expect(result.claims[0].explanation).not.toMatch(/fabricat/i);
  });

  it("returns mixed evidence for a tie among four independent sources", () => {
    const claim = extractAtomicClaims("The city opened 3 shelters in 2024.", "tweet-1")[0];
    const result = buildClaimVerificationResult({
      postId: "tweet-1",
      claims: [claim],
      evidence: [
        source(claim.id, "e1", "one.example", "supports"),
        source(claim.id, "e2", "two.example", "supports"),
        source(claim.id, "e3", "three.example", "contradicts"),
        source(claim.id, "e4", "four.example", "contradicts"),
      ],
    });
    expect(result.claims[0].status).toBe("mixed_evidence");
    expect(result.overallAssessment?.status).toBe("mixed_evidence");
  });

  it("counts at most one decisive vote per normalized source domain", () => {
    const claim = extractAtomicClaims("The city opened 3 shelters in 2024.", "tweet-1")[0];
    const result = buildClaimVerificationResult({
      postId: "tweet-1",
      claims: [claim],
      evidence: [
        source(claim.id, "e1", "www.news.example", "supports"),
        source(claim.id, "e2", "news.example", "supports"),
        source(claim.id, "e3", "records.example", "contradicts"),
      ],
    });
    expect(result.claims[0].status).toBe("insufficient_sources");
    expect(result.claims[0].explanation).toContain("2 independent source(s)");
  });

  it("returns insufficient sources when results are contextual only", () => {
    const claim = extractAtomicClaims("The city opened 3 shelters in 2024.", "tweet-1")[0];
    const result = buildClaimVerificationResult({
      postId: "tweet-1",
      claims: [claim],
      evidence: [
        source(claim.id, "e1", "one.example", "context"),
        source(claim.id, "e2", "two.example", "context"),
        source(claim.id, "e3", "three.example", "context"),
        source(claim.id, "e4", "four.example", "context"),
      ],
    });
    expect(result.claims[0].status).toBe("insufficient_sources");
    expect(result.overallAssessment?.status).toBe("insufficient_sources");
  });

  it("summarizes partial coverage as mixed and supports old persisted results without a summary", () => {
    const [supported, insufficient] = extractAtomicClaims("The city opened 3 shelters in 2024. The mayor announced the program.", "tweet-1");
    const result = buildClaimVerificationResult({
      postId: "tweet-1",
      claims: [supported, insufficient],
      evidence: [
        source(supported.id, "e1", "one.example", "supports"),
        source(supported.id, "e2", "two.example", "supports"),
        source(supported.id, "e3", "three.example", "supports"),
      ],
    });
    expect(result.overallAssessment?.status).toBe("mixed_evidence");
    expect(result.overallAssessment?.checkableClaimCount).toBe(2);
    const { overallAssessment: _removed, ...legacy } = result;
    expect(claimVerificationResultSchema.parse(legacy).overallAssessment).toBeUndefined();
  });

  it("uses the fixed-cost Bing endpoint and rejects an over-limit response", async () => {
    const urls: string[] = [];
    const client = new ScrapeBadgerClient({ apiKey: "test", fetchImpl: async (input) => { urls.push(String(input)); return new Response(JSON.stringify({ results: [] }), { status: 200, headers: { "X-Credits-Used": "5" } }); } });
    const claim = extractAtomicClaims("The city opened 3 shelters in 2024.", "tweet-1")[0];
    const query = `phase7-${Date.now()}-${Math.random()}`;
    const searchOptions = { query, count: 100 };
    const response = await new ScrapeBadgerClaimContextProvider(client).searchClaim(claim, searchOptions);
    expect(CLAIM_SEARCH_MAX_ITEMS).toBe(50);
    expect(urls[0]).toContain("/v1/bing/search");
    expect(urls[0]).toContain("count=50");
    expect(response.creditsUsed).toBe(5);

    const cacheMissClient = new ScrapeBadgerClient({ apiKey: "test", fetchImpl: async () => { throw new Error("cache should skip request"); } });
    const cached = await new ScrapeBadgerClaimContextProvider(cacheMissClient).searchClaim(claim, searchOptions);
    expect(cached.requestCount).toBe(0);
    expect(cached.creditsUsed).toBe(0);
    expect(cached.requestAudit.cacheHit).toBe(true);

    const over = new ScrapeBadgerClient({ apiKey: "test", fetchImpl: async () => new Response(JSON.stringify({ results: [] }), { status: 200, headers: { "X-Credits-Used": "100" } }) });
    await expect(new ScrapeBadgerClaimContextProvider(over).searchClaim(claim, { query: "unique over limit query" })).rejects.toThrow("claim_search_credit_limit_exceeded");
  });

  it("does not treat no evidence as contradiction", () => {
    const claim = extractAtomicClaims("The city opened 3 shelters in 2024.", "tweet-1")[0];
    const result = buildClaimVerificationResult({ postId: "tweet-1", claims: [claim], evidence: [] });
    expect(result.claims[0].status).toBe("insufficient_sources");
    expect(result.claims[0].status).not.toBe("contradicted_by_available_evidence");
    expect(result.overallAssessment?.status).toBe("insufficient_sources");
  });
});
