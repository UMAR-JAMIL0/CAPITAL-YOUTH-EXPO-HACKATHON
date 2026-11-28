import "server-only";

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { claimEvidenceSchema, type Claim, type ClaimEvidence } from "../contracts/claim-verification.ts";
import { ScrapeBadgerClient, type ScrapeBadgerResponse } from "../scrapebadger.ts";

// ScrapeBadger documents Bing web search as a fixed five-credit request.
export const CLAIM_SEARCH_MAX_ITEMS = 50;
export const BING_SEARCH_DOCUMENTED_CREDITS = 5;
export const CLAIM_MAX_CREDITS_PER_REQUEST = 99;
const cacheDirectory = path.join(process.cwd(), "data", "claim-search-cache");

export type BingSearchOptions = { query?: string; market?: string; count?: number; offset?: number; safeSearch?: "off" | "moderate" | "strict" };

export type ClaimSearchResponse = {
  evidence: ClaimEvidence[];
  creditsUsed: number | null;
  requestCount: number;
  limitations: string[];
  requestAudit: {
    endpoint: string;
    requestParams: Record<string, unknown>;
    httpStatus: number | null;
    creditsUsed: number | null;
    cacheHit: boolean;
    rateLimitLimit: number | null;
    rateLimitRemaining: number | null;
    rateLimitResetAt: string | null;
    retryAfterSeconds: number | null;
  };
};

export class ClaimSearchCreditLimitError extends Error {
  readonly requestAudit: ClaimSearchResponse["requestAudit"];

  constructor(audit: ClaimSearchResponse["requestAudit"]) {
    super("claim_search_credit_limit_exceeded");
    this.name = "ClaimSearchCreditLimitError";
    this.requestAudit = audit;
  }
}

function canonicalWebUrl(input: string): string | null {
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

function resultEvidence(claim: Claim, response: ScrapeBadgerResponse<unknown>, query: string): ClaimEvidence[] {
  const payload = response.data && typeof response.data === "object" ? response.data as Record<string, unknown> : {};
  const results = Array.isArray(payload.results) ? payload.results : [];
  return results.flatMap((entry) => {
    const item = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
    const rawUrl = typeof item.url === "string" ? item.url : "";
    const url = canonicalWebUrl(rawUrl);
    if (!url) return [];
    const domain = new URL(url).hostname.toLowerCase();
    const title = typeof item.title === "string" ? item.title : null;
    const excerpt = typeof item.snippet === "string" ? item.snippet.slice(0, 10000) : "";
    const stableId = createHash("sha256").update(claim.id + "\n" + url).digest("hex").slice(0, 24);
    return {
      id: `bing-${stableId}`,
      claimId: claim.id,
      url,
      canonicalUrl: url,
      domain,
      title,
      publisher: typeof item.site_name === "string" ? item.site_name : domain,
      publishedAt: null,
      retrievedAt: new Date().toISOString(),
      relation: "context",
      excerpt,
      sourceType: "bing_web_search_result",
      underlyingSourceKey: null,
      provenance: { provider: "scrapebadger_bing", endpoint: "/v1/bing/search", query },
    };
  });
}

function cacheKey(claimId: string, query: string, options: BingSearchOptions): string {
  return createHash("sha256").update(JSON.stringify({ claimId, query, market: options.market ?? "en-US", count: options.count ?? 10, offset: options.offset ?? 0, safeSearch: options.safeSearch ?? "moderate" })).digest("hex");
}

async function readCache(key: string): Promise<ClaimSearchResponse | null> {
  try {
    const value = JSON.parse(await readFile(path.join(cacheDirectory, `${key}.json`), "utf8")) as ClaimSearchResponse & { expiresAt: string };
    if (Date.parse(value.expiresAt) <= Date.now() || !Array.isArray(value.evidence) || !value.evidence.every((item) => claimEvidenceSchema.safeParse(item).success)) return null;
    return value;
  } catch { return null; }
}

async function writeCache(key: string, response: ClaimSearchResponse): Promise<void> {
  await mkdir(cacheDirectory, { recursive: true });
  await writeFile(path.join(cacheDirectory, `${key}.json`), JSON.stringify({ ...response, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() }, null, 2) + "\n", "utf8");
}

export class ScrapeBadgerClaimContextProvider {
  constructor(private readonly client: ScrapeBadgerClient) {}

  async searchClaim(claim: Claim, options: BingSearchOptions = {}): Promise<ClaimSearchResponse> {
    const query = (options.query?.trim() || claim.text.slice(0, 500)).slice(0, 500);
    const count = Math.max(1, Math.min(CLAIM_SEARCH_MAX_ITEMS, Math.trunc(options.count ?? 10)));
    const offset = Math.max(0, Math.trunc(options.offset ?? 0));
    const normalizedOptions = { ...options, query, count, offset, market: options.market ?? "en-US", safeSearch: options.safeSearch ?? "moderate" };
    const key = cacheKey(claim.id, query, normalizedOptions);
    const cached = await readCache(key);
    if (cached) return { ...cached, creditsUsed: 0, requestCount: 0, requestAudit: { ...cached.requestAudit, creditsUsed: 0, cacheHit: true } };
    const response = await this.client.searchBingWeb(query, { market: normalizedOptions.market, count, offset, safeSearch: normalizedOptions.safeSearch });
    const requestAudit = {
      endpoint: "/v1/bing/search",
      requestParams: { query, market: normalizedOptions.market, count, offset, safeSearch: normalizedOptions.safeSearch },
      httpStatus: response.status,
      creditsUsed: response.creditsUsed,
      cacheHit: false,
      rateLimitLimit: response.rateLimit.limit,
      rateLimitRemaining: response.rateLimit.remaining,
      rateLimitResetAt: response.rateLimit.resetAt,
      retryAfterSeconds: response.rateLimit.retryAfterSeconds,
    };
    if (response.creditsUsed !== null && response.creditsUsed > CLAIM_MAX_CREDITS_PER_REQUEST) throw new ClaimSearchCreditLimitError(requestAudit);
    const result = {
      evidence: resultEvidence(claim, response, query),
      creditsUsed: response.creditsUsed,
      requestCount: 1,
      limitations: response.creditsUsed === null ? ["provider_credit_header_unavailable"] : [],
      requestAudit,
    };
    await writeCache(key, result);
    return result;
  }
}

export function mergeClaimProviderResponses(responses: ClaimSearchResponse[]): { evidence: ClaimEvidence[]; requestCount: number; creditsUsed: number | null; limitations: string[] } {
  const credits = responses.map((item) => item.creditsUsed).filter((value): value is number => value !== null);
  return {
    evidence: [...new Map(responses.flatMap((item) => item.evidence).map((item) => [item.id, item])).values()],
    requestCount: responses.reduce((sum, item) => sum + item.requestCount, 0),
    creditsUsed: credits.length ? credits.reduce((sum, value) => sum + value, 0) : null,
    limitations: [...new Set(responses.flatMap((item) => item.limitations))],
  };
}
