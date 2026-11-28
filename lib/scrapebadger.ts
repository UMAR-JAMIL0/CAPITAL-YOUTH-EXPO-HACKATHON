export type ScrapeBadgerRateLimit = {
  limit: number | null;
  remaining: number | null;
  resetAt: string | null;
  retryAfterSeconds: number | null;
};

export type ScrapeBadgerResponse<T> = {
  data: T;
  status: number;
  creditsUsed: number | null;
  rateLimit: ScrapeBadgerRateLimit;
};

export type ScrapeBadgerClientOptions = {
  apiKey: string;
  baseUrl?: string;
  minCreditsRequired?: number;
  fetchImpl?: typeof fetch;
};

export class ScrapeBadgerError extends Error {
  readonly status: number;
  readonly endpoint: string;
  readonly body: unknown;
  readonly rateLimit: ScrapeBadgerRateLimit;
  readonly creditsUsed: number | null;

  constructor(args: { status: number; endpoint: string; body: unknown; rateLimit: ScrapeBadgerRateLimit; creditsUsed?: number | null }) {
    const detail =
      typeof args.body === "object" &&
      args.body !== null &&
      "detail" in args.body &&
      typeof args.body.detail === "string"
        ? args.body.detail
        : "ScrapeBadger request failed with HTTP " + args.status;
    super(detail);
    this.name = "ScrapeBadgerError";
    this.status = args.status;
    this.endpoint = args.endpoint;
    this.body = args.body;
    this.rateLimit = args.rateLimit;
    this.creditsUsed = args.creditsUsed ?? null;
  }
}

export type TweetUrlParts =
  | { kind: "post"; tweetId: string; canonicalUrl: string }
  | { kind: "profile"; username: string; canonicalUrl: string };

const DEFAULT_BASE_URL = "https://scrapebadger.com";

function parseNumber(value: string | null): number | null {
  if (value === null || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function readRateLimit(headers: Headers): ScrapeBadgerRateLimit {
  const reset = parseNumber(headers.get("X-RateLimit-Reset"));
  return {
    limit: parseNumber(headers.get("X-RateLimit-Limit")),
    remaining: parseNumber(headers.get("X-RateLimit-Remaining")),
    resetAt: reset === null ? null : new Date(reset * 1000).toISOString(),
    retryAfterSeconds: parseNumber(headers.get("Retry-After")),
  };
}

function readCreditsUsed(headers: Headers): number | null {
  return parseNumber(headers.get("X-Credits-Used"));
}

function asQuery(params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const encoded = query.toString();
  return encoded ? "?" + encoded : "";
}

function requestOptions(
  options: { cursor?: string; maxItems?: number; count?: number; queryType?: "Top" | "Latest" | "Media"; category?: string } | string | undefined,
): { cursor?: string; maxItems?: number; count?: number; queryType?: "Top" | "Latest" | "Media"; category?: string } {
  return typeof options === "string" ? { cursor: options } : options ?? {};
}

export class ScrapeBadgerClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly minCreditsRequired: number;
  private readonly fetchImpl: typeof fetch;
  private paidCalls = 0;

  constructor(options: ScrapeBadgerClientOptions) {
    if (!options.apiKey.trim()) throw new Error("SCRAPEBADGER_API_KEY is required on the server");
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.minCreditsRequired = options.minCreditsRequired ?? 50;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  get paidCallCount(): number {
    return this.paidCalls;
  }

  resetJobBudget(): void {
    this.paidCalls = 0;
  }

  async getAccountInfo(): Promise<ScrapeBadgerResponse<unknown>> {
    return this.request("/v1/account/me", false);
  }

  async getTweetDetail(tweetId: string | number): Promise<ScrapeBadgerResponse<unknown>> {
    return this.request("/v1/twitter/tweets/tweet/" + encodeURIComponent(String(tweetId)), true);
  }

  async getTweetRetweeters(
    tweetId: string | number,
    options: { cursor?: string; maxItems?: number } | string = {},
  ): Promise<ScrapeBadgerResponse<unknown>> {
    const normalized = requestOptions(options);
    const query = asQuery({ cursor: normalized.cursor, _max_items: normalized.maxItems });
    return this.request("/v1/twitter/tweets/tweet/" + encodeURIComponent(String(tweetId)) + "/retweeters" + query, true);
  }

  async getTweetReplies(
    tweetId: string | number,
    options: { cursor?: string; maxItems?: number } | string = {},
  ): Promise<ScrapeBadgerResponse<unknown>> {
    const normalized = requestOptions(options);
    const query = asQuery({ cursor: normalized.cursor, _max_items: normalized.maxItems });
    return this.request("/v1/twitter/tweets/tweet/" + encodeURIComponent(String(tweetId)) + "/replies" + query, true);
  }

  async getTweetQuotes(
    tweetId: string | number,
    options: { cursor?: string; maxItems?: number } | string = {},
  ): Promise<ScrapeBadgerResponse<unknown>> {
    const normalized = requestOptions(options);
    const query = asQuery({ cursor: normalized.cursor, _max_items: normalized.maxItems });
    return this.request("/v1/twitter/tweets/tweet/" + encodeURIComponent(String(tweetId)) + "/quotes" + query, true);
  }

  async getTweetFavoriters(
    tweetId: string | number,
    options: { cursor?: string; maxItems?: number } | string = {},
  ): Promise<ScrapeBadgerResponse<unknown>> {
    const normalized = requestOptions(options);
    const query = asQuery({ cursor: normalized.cursor, _max_items: normalized.maxItems });
    return this.request("/v1/twitter/tweets/tweet/" + encodeURIComponent(String(tweetId)) + "/favoriters" + query, true);
  }

  async getSimilarTweets(tweetId: string | number): Promise<ScrapeBadgerResponse<unknown>> {
    return this.request("/v1/twitter/tweets/tweet/" + encodeURIComponent(String(tweetId)) + "/similar", true);
  }

  async getTweetsByIds(tweetIds: Array<string | number> | string): Promise<ScrapeBadgerResponse<unknown>> {
    const ids = (Array.isArray(tweetIds) ? tweetIds : tweetIds.split(","))
      .map((id) => String(id).trim())
      .filter(Boolean)
      .join(",");
    return this.request("/v1/twitter/tweets/" + asQuery({ tweets: ids }), true);
  }

  async getUserByUsername(username: string): Promise<ScrapeBadgerResponse<unknown>> {
    return this.request("/v1/twitter/users/" + encodeURIComponent(username.replace(/^@/, "")) + "/by_username", true);
  }

  async getUserLatestTweets(
    username: string,
    options: { cursor?: string; maxItems?: number } | string = {},
  ): Promise<ScrapeBadgerResponse<unknown>> {
    const normalized = requestOptions(options);
    const query = asQuery({ cursor: normalized.cursor, _max_items: normalized.maxItems });
    return this.request("/v1/twitter/users/" + encodeURIComponent(username.replace(/^@/, "")) + "/latest_tweets" + query, true);
  }

  async getUsersByIds(userIds: Array<string | number> | string): Promise<ScrapeBadgerResponse<unknown>> {
    const ids = (Array.isArray(userIds) ? userIds : userIds.split(","))
      .map((id) => String(id).trim())
      .filter(Boolean)
      .join(",");
    return this.request("/v1/twitter/users/batch_by_ids" + asQuery({ user_ids: ids }), true);
  }

  async getUsersByUsernames(usernames: string[] | string): Promise<ScrapeBadgerResponse<unknown>> {
    const values = (Array.isArray(usernames) ? usernames : usernames.split(","))
      .map((username) => username.replace(/^@/, "").trim())
      .filter(Boolean)
      .join(",");
    return this.request("/v1/twitter/users/batch_by_usernames" + asQuery({ usernames: values }), true);
  }

  async getUserFollowers(
    username: string,
    options: { cursor?: string; maxItems?: number } | string = {},
  ): Promise<ScrapeBadgerResponse<unknown>> {
    const normalized = requestOptions(options);
    const query = asQuery({ cursor: normalized.cursor, _max_items: normalized.maxItems });
    return this.request("/v1/twitter/users/" + encodeURIComponent(username.replace(/^@/, "")) + "/followers" + query, true);
  }

  async getUserFollowing(
    username: string,
    options: { cursor?: string; maxItems?: number } | string = {},
  ): Promise<ScrapeBadgerResponse<unknown>> {
    const normalized = requestOptions(options);
    const query = asQuery({ cursor: normalized.cursor, _max_items: normalized.maxItems });
    return this.request("/v1/twitter/users/" + encodeURIComponent(username.replace(/^@/, "")) + "/followings" + query, true);
  }

  async getUserMentions(
    username: string,
    options: { cursor?: string; count?: number } | string = {},
  ): Promise<ScrapeBadgerResponse<unknown>> {
    const normalized = requestOptions(options);
    const query = asQuery({ cursor: normalized.cursor, count: normalized.count });
    return this.request("/v1/twitter/users/" + encodeURIComponent(username.replace(/^@/, "")) + "/mentions" + query, true);
  }

  async getTrends(options: { category?: string; count?: number } = {}): Promise<ScrapeBadgerResponse<unknown>> {
    const query = asQuery({ category: options.category, count: options.count });
    return this.request("/v1/twitter/trends/" + query, true);
  }

  async getTrendsByLocation(woeid: string | number): Promise<ScrapeBadgerResponse<unknown>> {
    return this.request("/v1/twitter/trends/place/" + encodeURIComponent(String(woeid)), true);
  }

  async searchBingWeb(queryText: string, options: { market?: string; count?: number; offset?: number; safeSearch?: "off" | "moderate" | "strict" } = {}): Promise<ScrapeBadgerResponse<unknown>> {
    const count = options.count ?? 10;
    const offset = options.offset ?? 0;
    if (!queryText.trim() || !Number.isInteger(count) || count < 1 || count > 50 || !Number.isInteger(offset) || offset < 0) {
      throw new Error("invalid_bing_search_parameters");
    }
    const query = asQuery({ query: queryText, market: options.market ?? "en-US", count, offset, safe_search: options.safeSearch });
    return this.request("/v1/bing/search" + query, true);
  }

  async advancedSearch(
    queryText: string,
    options: { queryType?: "Top" | "Latest" | "Media"; cursor?: string; count?: number } | string = {},
  ): Promise<ScrapeBadgerResponse<unknown>> {
    const normalized = requestOptions(options);
    const query = asQuery({
      query: queryText,
      query_type: normalized.queryType ?? "Latest",
      cursor: normalized.cursor,
      count: normalized.count,
    });
    return this.request("/v1/twitter/tweets/advanced_search" + query, true);
  }

  assertCreditSafety(accountInfo: unknown): void {
    if (
      typeof accountInfo === "object" &&
      accountInfo !== null &&
      "total_credits_balance" in accountInfo &&
      typeof accountInfo.total_credits_balance === "number" &&
      accountInfo.total_credits_balance < this.minCreditsRequired
    ) {
      throw new Error("ScrapeBadger balance is below the configured safety floor of " + this.minCreditsRequired + " credits");
    }
  }

  private async request<T>(path: string, paid: boolean): Promise<ScrapeBadgerResponse<T>> {
    if (paid) this.paidCalls += 1;

    const response = await this.fetchImpl(this.baseUrl + path, {
      method: "GET",
      headers: { accept: "application/json", "x-api-key": this.apiKey },
    });
    const rateLimit = readRateLimit(response.headers);
    const creditsUsed = readCreditsUsed(response.headers);
    const text = await response.text();
    let body: unknown = null;
    if (text) {
      try { body = JSON.parse(text); } catch { body = { raw: text }; }
    }
    if (!response.ok) {
      throw new ScrapeBadgerError({ status: response.status, endpoint: path, body, rateLimit, creditsUsed });
    }
    return { data: body as T, status: response.status, creditsUsed, rateLimit };
  }
}

export function parseXUrl(input: string): TweetUrlParts {
  const url = new URL(input.trim());
  const host = url.hostname.toLowerCase();
  if (host !== "x.com" && host !== "www.x.com" && host !== "twitter.com" && host !== "www.twitter.com") {
    throw new Error("Only x.com and twitter.com URLs are supported");
  }
  const postMatch = url.pathname.match(/\/(?:i\/web\/status|[^/]+\/status)\/(\d+)/i);
  if (postMatch) {
    return { kind: "post", tweetId: postMatch[1], canonicalUrl: "https://x.com/i/status/" + postMatch[1] };
  }
  const profileMatch = url.pathname.match(/^\/?@?([A-Za-z0-9_]{1,15})\/?$/);
  if (profileMatch && profileMatch[1].toLowerCase() !== "i") {
    return { kind: "profile", username: profileMatch[1], canonicalUrl: "https://x.com/" + profileMatch[1] };
  }
  throw new Error("URL must be an X post URL or public profile URL");
}

