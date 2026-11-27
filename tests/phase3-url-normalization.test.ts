import { describe, expect, it } from "vitest";
import { parseSocialUrl } from "../lib/ingestion/url.ts";
import { mapTweetDetailResponse, mapUser, mapTweetsResponse, mapUsersResponse } from "../lib/server/scrapebadger-source.ts";

describe("Phase 3 URL parser", () => {
  it("canonicalizes post variants", () => {
    expect(parseSocialUrl("https://www.twitter.com/example/status/123?ref=abc#x")).toMatchObject({ inputType: "post", tweetId: "123", canonicalUrl: "https://x.com/i/status/123" });
    expect(parseSocialUrl("https://x.com/i/web/status/123")).toMatchObject({ inputType: "post", tweetId: "123" });
  });

  it("canonicalizes profiles and rejects reserved routes", () => {
    expect(parseSocialUrl("https://twitter.com/@Example_User")).toMatchObject({ inputType: "profile", username: "example_user", canonicalUrl: "https://x.com/example_user" });
    expect(() => parseSocialUrl("https://x.com/search")).toThrow();
    expect(() => parseSocialUrl("https://example.com/user")).toThrow();
  });
});

describe("Phase 3 provider normalization", () => {
  it("maps dates, empty URLs, entities, and zero counts", () => {
    const user = mapUser({ id: "1", username: "u", name: "U", profile_image_url: "", profile_banner_url: "", created_at: "Tue Jan 26 19:03:55 +0000 2021", followers_count: 0 }, "author");
    expect(user.profileImageUrl).toBeNull();
    expect(user.createdAt).toBe("2021-01-26T19:03:55.000Z");
    expect(user.followersCount).toBe(0);
    const post = mapTweetDetailResponse({ id: "2", text: "A &amp; B", user_id: "1", username: "u", user_name: "U", created_at: "Tue Jan 26 19:03:55 +0000 2021", favorite_count: 0, media: [] });
    expect(post.post.text).toBe("A & B");
    expect(post.post.metrics.favorites).toBe(0);
  });

  it("maps both user and tweet list envelopes", () => {
    expect(mapUsersResponse({ data: [{ id: "1", username: "u", name: "U" }] })).toHaveLength(1);
    expect(mapTweetsResponse({ tweets: [{ id: "2", text: "x" }] })).toHaveLength(1);
  });
});
