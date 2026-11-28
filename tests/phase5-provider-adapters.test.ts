import { describe, expect, it } from "vitest";
import { ScrapeBadgerClient } from "../lib/scrapebadger.ts";
import {
  mapPagedTweetsResponse,
  mapPagedUsersResponse,
  mapTrendsResponse,
} from "../lib/server/scrapebadger-source.ts";

const providerResponses = {
  replies: { data: [{ id: "reply-1", text: "Independent response with context", created_at: "Wed Nov 25 12:01:00 +0000 2026", user_id: "user-1", username: "reader_one", user_name: "Reader One", urls: [], hashtags: [], user_mentions: [], media: [] }], next_cursor: "reply-next" },
  quotes: { data: [{ id: "quote-1", text: "Quoted with a different explanation", created_at: "Wed Nov 25 12:03:00 +0000 2026", user_id: "user-2", username: "reader_two", user_name: "Reader Two", urls: [], hashtags: [], user_mentions: [], media: [] }], next_cursor: null },
  favoriters: { data: [{ id: "user-3", username: "reader_three", name: "Reader Three", created_at: "Wed Nov 25 12:00:00 +0000 2026" }], next_cursor: null },
  trends: { data: [{ name: "Example Topic", query: "Example Topic", rank: 1, tweet_volume: 1200 }] },
};

function response(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "X-Credits-Used": "3",
      "X-RateLimit-Limit": "5",
      "X-RateLimit-Remaining": "4",
    },
  });
}

describe("Phase 5 ScrapeBadger adapters", () => {
  it("exposes all selected endpoint paths and caller parameters", async () => {
    const urls: string[] = [];
    const client = new ScrapeBadgerClient({
      apiKey: "test",
      fetchImpl: async (input) => {
        urls.push(String(input));
        return response({ data: [] });
      },
    });

    await client.getTweetReplies("123", { cursor: "r1", maxItems: 25 });
    await client.getTweetQuotes("123", { cursor: "q1", maxItems: 25 });
    await client.getTweetFavoriters("123", { cursor: "f1", maxItems: 25 });
    await client.getSimilarTweets("123");
    await client.getTweetsByIds(["1", "2"]);
    await client.getUsersByIds(["10", "11"]);
    await client.getUsersByUsernames(["one", "two"]);
    await client.getUserFollowers("one", { cursor: "fo1", maxItems: 30 });
    await client.getUserFollowing("one", { cursor: "fi1", maxItems: 30 });
    await client.getUserMentions("one", { cursor: "m1", count: 30 });
    await client.getTrends({ category: "news", count: 20 });
    await client.getTrendsByLocation(1);

    expect(urls[0]).toContain("/v1/twitter/tweets/tweet/123/replies");
    expect(urls[0]).toContain("cursor=r1");
    expect(urls[0]).toContain("_max_items=25");
    expect(urls[3]).toContain("/v1/twitter/tweets/tweet/123/similar");
    expect(urls[4]).toContain("/v1/twitter/tweets/?tweets=1%2C2");
    expect(urls[5]).toContain("/v1/twitter/users/batch_by_ids?user_ids=10%2C11");
    expect(urls[8]).toContain("/followings");
    expect(urls[9]).toContain("/mentions");
    expect(urls[10]).toContain("/v1/twitter/trends/?category=news&count=20");
    expect(urls[11]).toContain("/v1/twitter/trends/place/1");
  });

  it("normalizes paginated surfaces and trends without provider-specific output", () => {
    const replies = mapPagedTweetsResponse(providerResponses.replies);
    const quotes = mapPagedTweetsResponse(providerResponses.quotes);
    const users = mapPagedUsersResponse(providerResponses.favoriters, "related");
    const trends = mapTrendsResponse(providerResponses.trends);

    expect(replies.nextCursor).toBe("reply-next");
    expect(replies.tweets[0]).toMatchObject({ providerId: "reply-1", author: { username: "reader_one" } });
    expect(quotes.nextCursor).toBeNull();
    expect(users.accounts[0]).toMatchObject({ providerId: "user-3", username: "reader_three" });
    expect(trends).toEqual([{ name: "Example Topic", query: "Example Topic", rank: 1, volume: 1200, category: null, woeid: null }]);
  });
});
