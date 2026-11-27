import assert from "node:assert/strict";
import {
  ScrapeBadgerClient,
} from "../lib/scrapebadger.ts";
import {
  InMemoryScrapeBadgerCache,
  SafeScrapeBadgerClient,
  canonicalScrapeBadgerKey,
} from "../lib/scrapebadger-safe.ts";

let networkCalls = 0;

const fakeFetch: typeof fetch = async (input) => {
  networkCalls += 1;
  const url = String(input);
  const headers = new Headers({
    "content-type": "application/json",
    "X-Credits-Used": url.includes("/account/") ? "0" : "2",
    "X-RateLimit-Limit": "5",
    "X-RateLimit-Remaining": "4",
    "X-RateLimit-Reset": String(Math.floor(Date.now() / 1000) + 60),
  });

  return new Response(
    JSON.stringify({
      id: "fixture-1",
      text: "fixture",
      next_cursor: null,
    }),
    { status: 200, headers },
  );
};

const client = new ScrapeBadgerClient({
  apiKey: "test-only",
  fetchImpl: fakeFetch,
});
const cache = new InMemoryScrapeBadgerCache();
const safe = new SafeScrapeBadgerClient({
  client,
  cache,
  maxPaidCallsPerJob: 2,
  maxItemsPerList: 10,
});

assert.equal(
  canonicalScrapeBadgerKey("x", { b: 2, a: 1 }),
  canonicalScrapeBadgerKey("x", { a: 1, b: 2 }),
);

await safe.getAccountInfo();
assert.equal(networkCalls, 1);

const first = await safe.getTweetDetail("123");
assert.equal(first.metadata.source, "scrapebadger");
assert.equal(networkCalls, 2);

const second = await safe.getTweetDetail("123");
assert.equal(second.metadata.source, "cache");
assert.equal(networkCalls, 2);

await safe.getTweetRetweeters("123");
assert.equal(networkCalls, 3);

await safe.getUserByUsername("example");
assert.equal(networkCalls, 4);

const refreshed = await safe.getTweetDetail("123", { forceRefresh: true });
assert.equal(refreshed.metadata.source, "scrapebadger");
assert.equal(networkCalls, 5);

await safe.getTweetRetweeters("123", { cursor: "next-page", maxItems: 75 });
assert.equal(networkCalls, 6);

console.log("scrapebadger-safe self-test passed (no local paid-call or item caps)");

