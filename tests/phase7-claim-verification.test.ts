import { describe, expect, it } from "vitest";
import { extractAtomicClaims } from "../lib/analysis/claim-verification/extract.ts";
import { assessClaims, buildClaimVerificationResult } from "../lib/analysis/claim-verification/assess.ts";
import { CLAIM_SEARCH_MAX_ITEMS, ScrapeBadgerClaimContextProvider } from "../lib/server/claim-evidence.ts";
import { ScrapeBadgerClient } from "../lib/scrapebadger.ts";

describe("Phase 7 claim verification", () => {
  it("extracts factual candidates and leaves opinions non-checkable", () => {
    const claims = extractAtomicClaims("The city opened 3 shelters in 2024. I think this is good.", "tweet-1");
    expect(claims).toHaveLength(2);
    expect(claims[0].checkability).toBe("checkable");
    expect(claims[1].checkability).toBe("not_checkable");
    expect(claims[0].sourceSpan?.end).toBeGreaterThan(claims[0].sourceSpan?.start ?? 0);
  });

  it("keeps supporting and contradicting sources as mixed evidence", () => {
    const claim = extractAtomicClaims("The city opened 3 shelters in 2024.", "tweet-1")[0];
    const evidence = [
      { id: "e1", claimId: claim.id, url: "https://news.example/a", canonicalUrl: "https://news.example/a", domain: "news.example", title: "Report", publisher: "News", publishedAt: null, retrievedAt: "2026-01-01T00:00:00.000Z", relation: "supports" as const, excerpt: "Three shelters opened.", sourceType: "original_reporting", underlyingSourceKey: null, provenance: {} },
      { id: "e2", claimId: claim.id, url: "https://docs.example/b", canonicalUrl: "https://docs.example/b", domain: "docs.example", title: "Record", publisher: "Records", publishedAt: null, retrievedAt: "2026-01-01T00:00:00.000Z", relation: "contradicts" as const, excerpt: "Two shelters opened.", sourceType: "public_record", underlyingSourceKey: null, provenance: {} },
    ];
    const result = buildClaimVerificationResult({ postId: "tweet-1", claims: [claim], evidence });
    expect(result.claims[0].status).toBe("mixed_evidence");
    expect(result.claims[0].evidenceIds).toEqual(["e1", "e2"]);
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
  });
});
