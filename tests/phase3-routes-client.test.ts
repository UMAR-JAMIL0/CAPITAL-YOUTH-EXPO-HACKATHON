import { describe, expect, it, vi } from "vitest";
import { ScrapeBadgerClient } from "../lib/scrapebadger.ts";
import { InMemoryScrapeBadgerCache, SafeScrapeBadgerClient } from "../lib/scrapebadger-safe.ts";

function response(body: unknown = { ok: true }): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "X-Credits-Used": "1",
      "X-RateLimit-Limit": "5",
      "X-RateLimit-Remaining": "4",
      "X-RateLimit-Reset": String(Math.floor(Date.now() / 1000) + 60),
    },
  });
}

describe("Phase 3 uncapped ScrapeBadger client", () => {
  it("passes caller-supplied cursor and item/count parameters", async () => {
    const urls: string[] = [];
    const client = new ScrapeBadgerClient({
      apiKey: "test",
      fetchImpl: async (input) => {
        urls.push(String(input));
        return response();
      },
    });

    await client.getTweetRetweeters("123", { cursor: "cursor-a", maxItems: 75 });
    await client.getUserLatestTweets("name", { cursor: "cursor-b", maxItems: 125 });
    await client.advancedSearch("hello", { queryType: "Top", cursor: "cursor-c", count: 250 });

    expect(urls[0]).toContain("cursor=cursor-a");
    expect(urls[0]).toContain("_max_items=75");
    expect(urls[1]).toContain("_max_items=125");
    expect(urls[2]).toContain("query_type=Top");
    expect(urls[2]).toContain("count=250");
  });

  it("does not reject calls after the old local budget", async () => {
    let calls = 0;
    const client = new ScrapeBadgerClient({
      apiKey: "test",
      fetchImpl: async () => {
        calls += 1;
        return response();
      },
    });
    const safe = new SafeScrapeBadgerClient({
      client,
      cache: new InMemoryScrapeBadgerCache(),
    });

    for (let i = 0; i < 6; i += 1) {
      await safe.getTweetDetail(String(i));
    }
    expect(calls).toBe(6);
    expect(safe.paidCallCount).toBe(6);
  });
});

