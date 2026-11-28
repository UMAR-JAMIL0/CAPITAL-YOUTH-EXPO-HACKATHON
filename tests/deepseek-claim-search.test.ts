import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { extractAtomicClaims } from "../lib/analysis/claim-verification/extract.ts";
import { DEEPSEEK_SEARCH_MAX_CANDIDATES, DeepSeekClaimSearchProvider } from "../lib/server/deepseek-claim-search.ts";

const claim = extractAtomicClaims("The city opened three shelters in 2024.", "tweet-1")[0];
const tempDirectories: string[] = [];

async function tempCache(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "deepseek-claim-search-"));
  tempDirectories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function searchBody(urls = [
  "https://alpha.example/a",
  "https://bravo.example/b",
  "https://charlie.example/c",
  "https://delta.example/d",
]) {
  return {
    results: urls.map((url, index) => ({
      url,
      title: `Publisher ${index + 1}`,
      content: `Publisher ${index + 1} reports the city opened three shelters in 2024. Additional verified details number ${index + 1}.`,
      published_at: "2026-01-10",
    })),
    usage: { prompt_tokens: 24, completion_tokens: 36, total_tokens: 60 },
  };
}

function chatBody(sources: Array<{ url: string; excerpt: string; relation?: string }>) {
  return {
    choices: [{ message: { content: JSON.stringify({
      sources: sources.map((item) => ({ url: item.url, excerpt: item.excerpt, relation: item.relation ?? "supports", publishedAt: "2026-01-10" })),
    }) } }],
    usage: { prompt_tokens: 200, completion_tokens: 80, total_tokens: 280 },
  };
}

describe("DeepSeek claim-search provider", () => {
  it("uses Search API results as citations and classifies only verbatim excerpts", async () => {
    const search = searchBody();
    const excerpts = search.results.map((source) => source.content.slice(0, 70));
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(search))
      .mockResolvedValueOnce(response(chatBody(search.results.map((source, index) => ({ url: source.url, excerpt: excerpts[index] })))));
    const result = await new DeepSeekClaimSearchProvider({ apiKey: "test-key", fetchImpl, cacheDirectory: await tempCache() }).searchClaim(claim);
    const firstBody = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body));
    const secondBody = JSON.parse(String(fetchImpl.mock.calls[1][1]?.body));

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[0][0]).toBe("https://api.deepseek.com/v1/tools/search");
    expect(firstBody).toEqual({ query: claim.text, count: 10, need_content: true });
    expect(fetchImpl.mock.calls[1][0]).toBe("https://api.deepseek.com/v1/chat/completions");
    expect(secondBody.model).toBe("deepseek-chat");
    expect(secondBody.max_tokens).toBe(1800);
    expect(result.evidence).toHaveLength(4);
    expect(result.evidence.every((item) => item.relation === "supports" && item.excerpt.length > 0)).toBe(true);
    expect(result.requestAudit.operation).toBe("web_search");
    expect(result.requestAudits.map((audit) => audit.operation)).toEqual(["web_search", "claim_classification"]);
    expect(result.creditsUsed).toBeNull();
    expect(result.tokenUsage.search?.totalTokens).toBe(60);
    expect(result.tokenUsage.classification?.totalTokens).toBe(280);
  });

  it("deduplicates domains and never accepts a classifier-invented URL", async () => {
    const search = searchBody([
      "https://www.alpha.example/a",
      "https://alpha.example/b",
      "https://bravo.example/c",
      "https://charlie.example/d",
      "https://delta.example/e",
    ]);
    const classifications = search.results.map((source) => ({ url: source.url, excerpt: source.content.slice(0, 65) }));
    classifications.push({ url: "https://invented.example/fake", excerpt: "A made up excerpt that is not in any source." });
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(search))
      .mockResolvedValueOnce(response(chatBody(classifications)));
    const result = await new DeepSeekClaimSearchProvider({ apiKey: "test-key", fetchImpl, cacheDirectory: await tempCache() }).searchClaim(claim);

    expect(result.evidence.map((item) => item.domain)).toEqual(["alpha.example", "bravo.example", "charlie.example", "delta.example"]);
    expect(result.evidence.some((item) => item.url.includes("invented.example"))).toBe(false);
  });

  it("keeps a relation contextual unless its excerpt exists in that source content", async () => {
    const search = searchBody();
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(search))
      .mockResolvedValueOnce(response(chatBody(search.results.map((source, index) => ({
        url: source.url,
        excerpt: index === 0 ? "This sentence is fabricated and does not appear in the page." : source.content.slice(0, 60),
        relation: "contradicts",
      })))));
    const result = await new DeepSeekClaimSearchProvider({ apiKey: "test-key", fetchImpl, cacheDirectory: await tempCache() }).searchClaim(claim);

    expect(result.evidence[0].relation).toBe("context");
    expect(result.evidence[0].excerpt).toBe("");
    expect(result.evidence.slice(1).every((item) => item.relation === "contradicts")).toBe(true);
  });

  it("retains search references as context when page content is absent", async () => {
    const urls = ["https://alpha.example/a", "https://bravo.example/b", "https://charlie.example/c"];
    const search = { results: urls.map((url) => ({ url, title: "Search result", snippet: "This is a result snippet but not fetched page content." })) };
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(search))
      .mockResolvedValueOnce(response(chatBody(urls.map((url) => ({ url, excerpt: "This is a result snippet but not fetched page content.", relation: "supports" })))));
    const result = await new DeepSeekClaimSearchProvider({ apiKey: "test-key", fetchImpl, cacheDirectory: await tempCache() }).searchClaim(claim);

    expect(result.evidence).toHaveLength(3);
    expect(result.evidence.every((item) => item.relation === "context" && item.excerpt === "")).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.limitations).toContain("insufficient_page_content_for_classification");
  });

  it("fails closed when Search API fails without calling chat completions", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(response({ error: "unavailable" }, 503));
    const result = await new DeepSeekClaimSearchProvider({ apiKey: "test-key", fetchImpl, cacheDirectory: await tempCache() }).searchClaim(claim);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.evidence).toEqual([]);
    expect(result.requestCount).toBe(1);
    expect(result.requestAudit.httpStatus).toBe(503);
    expect(result.limitations).toContain("deepseek_search_unavailable");
  });

  it("preserves citations as context when classification fails", async () => {
    const search = searchBody();
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(search))
      .mockResolvedValueOnce(response({ error: "unavailable" }, 503));
    const result = await new DeepSeekClaimSearchProvider({ apiKey: "test-key", fetchImpl, cacheDirectory: await tempCache() }).searchClaim(claim);

    expect(result.evidence).toHaveLength(4);
    expect(result.evidence.every((item) => item.relation === "context")).toBe(true);
    expect(result.requestCount).toBe(2);
    expect(result.requestAudits[1].httpStatus).toBe(503);
    expect(result.limitations).toContain("deepseek_classification_unavailable");
  });

  it("caches the completed search and classification for 24 hours", async () => {
    const search = searchBody();
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(search))
      .mockResolvedValueOnce(response(chatBody(search.results.map((source) => ({ url: source.url, excerpt: source.content.slice(0, 65) })))));
    const provider = new DeepSeekClaimSearchProvider({ apiKey: "test-key", fetchImpl, cacheDirectory: await tempCache() });

    const first = await provider.searchClaim(claim, { query: "custom query", count: 12 });
    const cached = await provider.searchClaim(claim, { query: "custom query", count: 12 });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(first.requestCount).toBe(2);
    expect(cached.requestCount).toBe(0);
    expect(cached.evidence).toEqual(first.evidence);
    expect(cached.requestAudits).toHaveLength(2);
    expect(cached.requestAudits.every((audit) => audit.cacheHit)).toBe(true);
    expect(cached.limitations).toContain("provider_cache_hit");
  });

  it("rebinds reused evidence to the current claim across reports", async () => {
    const search = searchBody();
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(search))
      .mockResolvedValueOnce(response(chatBody(search.results.map((source) => ({ url: source.url, excerpt: source.content.slice(0, 65) })))));
    const provider = new DeepSeekClaimSearchProvider({ apiKey: "test-key", fetchImpl, cacheDirectory: await tempCache() });
    const first = await provider.searchClaim(claim, { query: "shelters opened in 2024", count: 10 });
    const otherClaim = { ...claim, id: "claim-tweet-2-1", sourceTweetId: "tweet-2" };
    const cached = await provider.searchClaim(otherClaim, { query: "shelters opened in 2024", count: 10 });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(cached.requestCount).toBe(0);
    expect(cached.evidence.every((item) => item.claimId === otherClaim.id)).toBe(true);
    expect(cached.evidence[0].id).not.toBe(first.evidence[0].id);
    expect(cached.requestAudits.every((audit) => audit.requestParams.claimId === otherClaim.id)).toBe(true);
  });

  it("caps requested candidates at the documented adapter maximum", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(response({ results: [] }));
    const provider = new DeepSeekClaimSearchProvider({ apiKey: "test-key", fetchImpl, cacheDirectory: await tempCache() });
    const result = await provider.searchClaim(claim, { count: 500 });
    const request = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body));

    expect(DEEPSEEK_SEARCH_MAX_CANDIDATES).toBe(50);
    expect(request.count).toBe(50);
    expect(result.evidence).toEqual([]);
  });

  it("uses the optional query override but enforces the Search API query length", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(response({ results: [] }));
    const provider = new DeepSeekClaimSearchProvider({ apiKey: "test-key", fetchImpl, cacheDirectory: await tempCache() });
    await provider.searchClaim(claim, { query: "x".repeat(150), count: 10 });
    const request = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body));

    expect(request.query).toBe("x".repeat(128));
    expect(request.count).toBe(10);
  });
});
