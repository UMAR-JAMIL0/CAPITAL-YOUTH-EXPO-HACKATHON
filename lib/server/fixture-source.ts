import "server-only";

import tweetFixture from "../../fixtures/scrapebadger-tweet-detail.json";
import retweetersFixture from "../../fixtures/scrapebadger-retweeters.json";
import userFixture from "../../fixtures/scrapebadger-user.json";
import latestTweetsFixture from "../../fixtures/scrapebadger-related-tweets.json";
import searchFixture from "../../fixtures/scrapebadger-search.json";
import type { ScrapeBadgerResponse } from "../scrapebadger.ts";
import type { ScrapeBadgerSourceClient } from "./scrapebadger-source.ts";

type FixtureEnvelope = { meta?: Record<string, unknown>; data?: unknown };

function asNumber(value: unknown): number | null {
  const candidate = Array.isArray(value) ? value[0] : value;
  const parsed = typeof candidate === "number" ? candidate : Number(candidate);
  return Number.isFinite(parsed) ? parsed : null;
}

function response(fixture: FixtureEnvelope): ScrapeBadgerResponse<unknown> {
  const meta = fixture.meta ?? {};
  return {
    data: fixture.data ?? null,
    status: asNumber(meta.status) ?? 200,
    creditsUsed: asNumber(meta.credits_used),
    rateLimit: {
      limit: asNumber(meta.rate_limit_limit),
      remaining: asNumber(meta.rate_limit_remaining),
      resetAt: null,
      retryAfterSeconds: null,
    },
  };
}

export function createFixtureSource(): ScrapeBadgerSourceClient & { mapSource: "fixture" } {
  return {
    mapSource: "fixture",
    async getTweetDetail() { return response(tweetFixture as FixtureEnvelope); },
    async getTweetRetweeters() { return response(retweetersFixture as FixtureEnvelope); },
    async getUserByUsername() { return response(userFixture as FixtureEnvelope); },
    async getUserLatestTweets() { return response(latestTweetsFixture as FixtureEnvelope); },
    async advancedSearch() { return response(searchFixture as FixtureEnvelope); },
  };
}
