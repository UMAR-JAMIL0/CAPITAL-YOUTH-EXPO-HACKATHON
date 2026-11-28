import "server-only";

import { claimVerificationResultSchema, type ClaimEvidence, type ClaimVerificationResult } from "../../contracts/claim-verification.ts";
import { getFreshSourceCache } from "../../repositories/source-cache.ts";
import { getReportDetailsForSession, recordClaimVerificationRun, updateAnalysisResult } from "../../repositories/reports.ts";
import { recordProviderRequestAudit } from "../../repositories/account-analysis-cache.ts";
import { extractAtomicClaims } from "./extract.ts";
import { buildClaimVerificationResult } from "./assess.ts";
import { BING_SEARCH_DOCUMENTED_CREDITS, CLAIM_MAX_CREDITS_PER_REQUEST, ClaimSearchCreditLimitError, ScrapeBadgerClaimContextProvider } from "../../server/claim-evidence.ts";
import { ScrapeBadgerClient } from "../../scrapebadger.ts";
import { getServerEnv } from "../../server/env.ts";

export type ClaimRunResult = { reportId: string; result: ClaimVerificationResult; source: "cache" };

function recordValue(row: unknown, key: string): unknown {
  return row && typeof row === "object" ? (row as Record<string, unknown>)[key] : undefined;
}

function existingResult(report: { analysisResults: unknown[] }): ClaimVerificationResult | null {
  const row = report.analysisResults.find((item) => recordValue(item, "feature_name") === "claim_verification" || recordValue(item, "featureName") === "claim_verification");
  const payload = recordValue(row, "visual_payload") ?? recordValue(row, "visualPayload");
  const parsed = claimVerificationResultSchema.safeParse(payload);
  return parsed.success ? parsed.data : null;
}

function sourceCacheKey(report: { sourceMeta: Record<string, unknown> }): string {
  const key = report.sourceMeta.cacheKey;
  if (typeof key !== "string" || !key) throw new Error("claim_source_cache_key_missing");
  return key;
}

export async function extractClaimsForReport(reportId: string, sessionId: string): Promise<ClaimRunResult | null> {
  const report = await getReportDetailsForSession(reportId, sessionId);
  if (!report) return null;
  if (report.inputType !== "post") {
    const result = buildClaimVerificationResult({ postId: null, claims: [], evidence: [], status: "unavailable", limitations: ["profile_input_requires_post"] });
    await persistClaimResult(reportId, result);
    return { reportId, result, source: "cache" };
  }
  const cached = await getFreshSourceCache(sourceCacheKey(report));
  if (!cached || !("post" in cached.normalizedResult)) throw new Error("claim_source_cache_unavailable");
  const post = cached.normalizedResult.post;
  const claims = extractAtomicClaims(post.text, post.providerId);
  const result = claimVerificationResultSchema.parse(buildClaimVerificationResult({ postId: post.providerId, claims, evidence: [], providerUsage: { provider: "scrapebadger_bing", creditsUsed: 0, documentedCreditsPerRequest: BING_SEARCH_DOCUMENTED_CREDITS, maxCreditsPerRequest: CLAIM_MAX_CREDITS_PER_REQUEST }, limitations: ["source_relations_require_human_review"] }));
  await persistClaimResult(reportId, result);
  return { reportId, result, source: "cache" };
}

export async function evaluateClaimsForReport(reportId: string, sessionId: string, claimId: string, evidenceRelations: Array<{ evidenceId: string; relation: "supports" | "contradicts" | "context" | "not_relevant" }>): Promise<ClaimRunResult | null> {
  const report = await getReportDetailsForSession(reportId, sessionId);
  if (!report) return null;
  const prior = existingResult(report);
  if (!prior) throw new Error("claims_not_extracted");
  const targetClaim = prior.claims.find((claim) => claim.id === claimId);
  if (!targetClaim) throw new Error("claim_not_found");
  const relationById = new Map(evidenceRelations.map((item) => [item.evidenceId, item.relation]));
  if (evidenceRelations.some((item) => !prior.evidence.some((source) => source.id === item.evidenceId && source.claimId === claimId))) throw new Error("claim_evidence_not_found");
  const evidence: ClaimEvidence[] = prior.evidence.map((item) => {
    const relation = relationById.get(item.id);
    return relation && item.claimId === claimId ? { ...item, relation, provenance: { ...item.provenance, relationReviewedBy: "user", relationReviewedAt: new Date().toISOString() } } : item;
  });
  const result = claimVerificationResultSchema.parse(buildClaimVerificationResult({ postId: prior.postId, claims: prior.claims, evidence, providerUsage: { ...prior.providerUsage, maxCreditsPerRequest: CLAIM_MAX_CREDITS_PER_REQUEST }, limitations: prior.limitations.filter((item) => item !== "independent_web_evidence_provider_not_configured"), status: "completed" }));
  await persistClaimResult(reportId, result);
  return { reportId, result, source: "cache" };
}

export async function searchClaimForReport(reportId: string, sessionId: string, claimId: string, options: { query?: string; market?: string; count?: number; offset?: number; safeSearch?: "off" | "moderate" | "strict" }): Promise<ClaimRunResult | null> {
  const report = await getReportDetailsForSession(reportId, sessionId);
  if (!report) return null;
  const prior = existingResult(report);
  if (!prior) throw new Error("claims_not_extracted");
  const claim = prior.claims.find((item) => item.id === claimId);
  if (!claim) throw new Error("claim_not_found");
  if (claim.checkability !== "checkable") throw new Error("claim_not_checkable");
  const env = getServerEnv();
  const client = new ScrapeBadgerClient({ apiKey: env.SCRAPEBADGER_API_KEY, baseUrl: env.SCRAPEBADGER_BASE_URL, minCreditsRequired: env.SCRAPEBADGER_MIN_CREDITS_REQUIRED });
  let response;
  try {
    response = await new ScrapeBadgerClaimContextProvider(client).searchClaim(claim, options);
  } catch (error) {
    if (error instanceof ClaimSearchCreditLimitError) await persistSearchAudit(claim.id, error.requestAudit);
    throw error;
  }
  await persistSearchAudit(claim.id, response.requestAudit);
  const priorCredits = prior.providerUsage.creditsUsed;
  const creditsUsed = priorCredits === null || response.creditsUsed === null ? null : priorCredits + response.creditsUsed;
  const result = claimVerificationResultSchema.parse(buildClaimVerificationResult({
    postId: prior.postId,
    claims: prior.claims,
    evidence: [...prior.evidence, ...response.evidence],
    providerUsage: { provider: "scrapebadger_bing", requestCount: prior.providerUsage.requestCount + response.requestCount, creditsUsed, documentedCreditsPerRequest: BING_SEARCH_DOCUMENTED_CREDITS, maxCreditsPerRequest: CLAIM_MAX_CREDITS_PER_REQUEST, requestsOverLimit: prior.providerUsage.requestsOverLimit, requestAudits: [...prior.providerUsage.requestAudits, response.requestAudit] },
    limitations: [...prior.limitations.filter((item) => item !== "source_relations_require_human_review"), ...response.limitations, "source_relations_require_human_review"],
    status: "partial",
  }));
  await persistClaimResult(reportId, result);
  return { reportId, result, source: "cache" };
}

async function persistSearchAudit(claimId: string, audit: {
  endpoint: string;
  requestParams: Record<string, unknown>;
  httpStatus: number | null;
  creditsUsed: number | null;
  cacheHit: boolean;
  rateLimitLimit: number | null;
  rateLimitRemaining: number | null;
  rateLimitResetAt: string | null;
  retryAfterSeconds: number | null;
}): Promise<void> {
  try {
    await recordProviderRequestAudit({ sourceProvider: "scrapebadger_bing", operation: "claim_web_search", endpoint: audit.endpoint, requestParams: { ...audit.requestParams, _providerRateLimit: { limit: audit.rateLimitLimit, remaining: audit.rateLimitRemaining, resetAt: audit.rateLimitResetAt, retryAfterSeconds: audit.retryAfterSeconds } }, cacheKey: `claim-search:${claimId}`, cacheHit: audit.cacheHit, httpStatus: audit.httpStatus, creditsUsed: audit.creditsUsed, fetchedAt: new Date().toISOString() });
  } catch {
    // The claim result retains request metadata when the optional audit table is unavailable.
  }
}

async function persistClaimResult(reportId: string, result: ClaimVerificationResult): Promise<void> {
  const checkable = result.claims.filter((claim) => claim.checkability === "checkable");
  const status = result.status === "unavailable" ? "unavailable" : result.status === "insufficient_data" || !checkable.length ? "unavailable" : "completed";
  await updateAnalysisResult(reportId, "claim_verification", {
    status,
    score: null,
    confidence: result.claims.length ? Math.max(...result.claims.map((claim) => claim.confidence)) : null,
    label: result.status,
    summary: result.status === "completed" ? `${result.claims.length} extracted claim(s) assessed with available evidence.` : "Claim evidence is incomplete or unavailable.",
    signals: result.claims.map((claim) => ({ id: claim.id, status: claim.status, checkability: claim.checkability })),
    evidence: result.evidence,
    visualPayload: result,
    limitations: result.limitations,
    errorCode: status === "unavailable" ? result.limitations[0] ?? "insufficient_sources" : null,
  });
  await recordClaimVerificationRun({ reportId, extractionVersion: result.extractionVersion, provider: result.providerUsage.provider, requestCount: result.providerUsage.requestCount, creditsUsed: result.providerUsage.creditsUsed, maxCreditsPerRequest: result.providerUsage.maxCreditsPerRequest, requestsOverLimit: result.providerUsage.requestsOverLimit, limitations: result.limitations, result });
}
