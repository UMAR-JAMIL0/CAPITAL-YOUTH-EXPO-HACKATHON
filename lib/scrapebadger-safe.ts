import {
  ScrapeBadgerClient,
  ScrapeBadgerError,
  type ScrapeBadgerResponse,
  type ScrapeBadgerRateLimit,
} from "./scrapebadger.ts";

export type CacheEntry<T> = {
  value: T;
  storedAt: number;
  expiresAt: number;
};

export interface ScrapeBadgerCache {
  get<T>(key: string): Promise<CacheEntry<T> | null> | CacheEntry<T> | null;
  set<T>(key: string, entry: CacheEntry<T>): Promise<void> | void;
  delete?(key: string): Promise<void> | void;
  clear?(): Promise<void> | void;
}

export class InMemoryScrapeBadgerCache implements ScrapeBadgerCache {
  private readonly entries = new Map<string, CacheEntry<unknown>>();

  get<T>(key: string): CacheEntry<T> | null {
    const entry = this.entries.get(key) as CacheEntry<T> | undefined;
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return null;
    }
    return entry;
  }

  set<T>(key: string, entry: CacheEntry<T>): void {
    this.entries.set(key, entry as CacheEntry<unknown>);
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

export type SafeScrapeBadgerOptions = {
  client: ScrapeBadgerClient;
  cache?: ScrapeBadgerCache;
  cacheTtlMs?: number;
  /** Deprecated compatibility option. It no longer limits paid requests. */
  maxPaidCallsPerJob?: number;
  /** Deprecated compatibility option. It no longer caps provider result sizes. */
  maxItemsPerList?: number;
};

export type SafeCallMetadata = {
  cacheKey: string;
  source: "cache" | "scrapebadger";
  paid: boolean;
  paidCallsThisJob: number;
  creditsUsed: number | null;
  rateLimit: ScrapeBadgerRateLimit | null;
  fetchedAt: string;
};

export type SafeResult<T> = {
  data: T;
  response?: ScrapeBadgerResponse<T>;
  metadata: SafeCallMetadata;
};

export type SafeScrapeBadgerError = {
  name: string;
  message: string;
  status: number | null;
  endpoint: string | null;
  retryAfterSeconds: number | null;
  rateLimit: ScrapeBadgerRateLimit | null;
};

export class SafeScrapeBadgerRequestError extends Error {
  readonly safe: SafeScrapeBadgerError;

  constructor(safe: SafeScrapeBadgerError) {
    super(safe.message);
    this.name = "SafeScrapeBadgerRequestError";
    this.safe = safe;
  }
}

function stableValue(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableValue).join(",") + "]";
  const object = value as Record<string, unknown>;
  return (
    "{" +
    Object.keys(object)
      .sort()
      .map((key) => JSON.stringify(key) + ":" + stableValue(object[key]))
      .join(",") +
    "}"
  );
}

export function canonicalScrapeBadgerKey(
  endpoint: string,
  params: Record<string, unknown> = {},
): string {
  return "scrapebadger:v1:" + endpoint + ":" + stableValue(params);
}

export function redactScrapeBadgerError(error: unknown): SafeScrapeBadgerError {
  if (error instanceof ScrapeBadgerError) {
    return {
      name: error.name,
      message: error.message,
      status: error.status,
      endpoint: error.endpoint,
      retryAfterSeconds: error.rateLimit.retryAfterSeconds,
      rateLimit: error.rateLimit,
    };
  }

  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      status: null,
      endpoint: null,
      retryAfterSeconds: null,
      rateLimit: null,
    };
  }

  return {
    name: "UnknownError",
    message: "Unknown ScrapeBadger error",
    status: null,
    endpoint: null,
    retryAfterSeconds: null,
    rateLimit: null,
  };
}

export class SafeScrapeBadgerClient {
  private readonly client: ScrapeBadgerClient;
  private readonly cache: ScrapeBadgerCache;
  private readonly cacheTtlMs: number;
  private paidCallsThisJob = 0;

  constructor(options: SafeScrapeBadgerOptions) {
    this.client = options.client;
    this.cache = options.cache ?? new InMemoryScrapeBadgerCache();
    this.cacheTtlMs = options.cacheTtlMs ?? 24 * 60 * 60 * 1000;
  }

  get paidCallCount(): number {
    return this.paidCallsThisJob;
  }

  resetJobBudget(): void {
    this.paidCallsThisJob = 0;
    this.client.resetJobBudget();
  }

  async getAccountInfo(): Promise<SafeResult<unknown>> {
    const key = canonicalScrapeBadgerKey("account/me");
    return this.cachedOrFetch(key, false, () => this.client.getAccountInfo());
  }

  async getTweetDetail(
    tweetId: string | number,
    options: { forceRefresh?: boolean } = {},
  ): Promise<SafeResult<unknown>> {
    const normalizedId = String(tweetId);
    const key = canonicalScrapeBadgerKey("tweet/detail", { tweetId: normalizedId });
    return this.cachedOrFetch(key, true, () => this.client.getTweetDetail(normalizedId), options.forceRefresh);
  }

  async getTweetRetweeters(
    tweetId: string | number,
    options: { cursor?: string; maxItems?: number; forceRefresh?: boolean } = {},
  ): Promise<SafeResult<unknown>> {
    const normalizedId = String(tweetId);
    const key = canonicalScrapeBadgerKey("tweet/retweeters", {
      tweetId: normalizedId,
      maxItems: options.maxItems ?? null,
      cursor: options.cursor ?? null,
    });
    return this.cachedOrFetch(
      key,
      true,
      () => this.client.getTweetRetweeters(normalizedId, options),
      options.forceRefresh,
    );
  }

  async getUserByUsername(
    username: string,
    options: { forceRefresh?: boolean } = {},
  ): Promise<SafeResult<unknown>> {
    const normalizedUsername = username.replace(/^@/, "").trim().toLowerCase();
    const key = canonicalScrapeBadgerKey("user/by-username", {
      username: normalizedUsername,
    });
    return this.cachedOrFetch(key, true, () =>
      this.client.getUserByUsername(normalizedUsername),
      options.forceRefresh,
    );
  }

  async getUserLatestTweets(
    username: string,
    options: { cursor?: string; maxItems?: number; forceRefresh?: boolean } = {},
  ): Promise<SafeResult<unknown>> {
    const normalizedUsername = username.replace(/^@/, "").trim().toLowerCase();
    const key = canonicalScrapeBadgerKey("user/latest-tweets", {
      username: normalizedUsername,
      maxItems: options.maxItems ?? null,
      cursor: options.cursor ?? null,
    });
    return this.cachedOrFetch(key, true, () =>
      this.client.getUserLatestTweets(normalizedUsername, options),
      options.forceRefresh,
    );
  }

  async advancedSearch(
    query: string,
    options: {
      queryType?: "Top" | "Latest" | "Media";
      cursor?: string;
      count?: number;
      forceRefresh?: boolean;
    } = {},
  ): Promise<SafeResult<unknown>> {
    const normalizedQuery = query.trim();
    const key = canonicalScrapeBadgerKey("tweets/advanced-search", {
      query: normalizedQuery,
      queryType: options.queryType ?? "Latest",
      count: options.count ?? null,
      cursor: options.cursor ?? null,
    });
    return this.cachedOrFetch(key, true, () =>
      this.client.advancedSearch(normalizedQuery, options),
      options.forceRefresh,
    );
  }

  private async cachedOrFetch<T>(
    key: string,
    paid: boolean,
    fetcher: () => Promise<ScrapeBadgerResponse<T>>,
    forceRefresh = false,
  ): Promise<SafeResult<T>> {
    const cached = forceRefresh ? null : await this.cache.get<T>(key);
    if (cached) {
      return {
        data: cached.value,
        metadata: {
          cacheKey: key,
          source: "cache",
          paid,
          paidCallsThisJob: this.paidCallsThisJob,
          creditsUsed: null,
          rateLimit: null,
          fetchedAt: new Date(cached.storedAt).toISOString(),
        },
      };
    }

    if (paid) this.paidCallsThisJob += 1;

    try {
      const response = await fetcher();
      const now = Date.now();
      await this.cache.set(key, {
        value: response.data,
        storedAt: now,
        expiresAt: now + this.cacheTtlMs,
      });
      return {
        data: response.data,
        response,
        metadata: {
          cacheKey: key,
          source: "scrapebadger",
          paid,
          paidCallsThisJob: this.paidCallsThisJob,
          creditsUsed: response.creditsUsed,
          rateLimit: response.rateLimit,
          fetchedAt: new Date(now).toISOString(),
        },
      };
    } catch (error) {
      throw new SafeScrapeBadgerRequestError(redactScrapeBadgerError(error));
    }
  }
}

