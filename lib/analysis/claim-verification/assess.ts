import type { Claim, ClaimEvidence, ClaimOverallAssessment, ClaimStatus, ClaimVerificationResult } from "../../contracts/claim-verification.ts";

export const CLAIM_EXTRACTION_VERSION = "phase7-rules-v1";
export const CLAIM_MIN_INDEPENDENT_SOURCES = 3;

type SourceVote = "supports" | "contradicts";

function confidenceFor(sourceCount: number, majorityCount: number): number {
  const share = majorityCount / sourceCount;
  return Math.min(0.95, 0.35 + Math.min(0.25, (sourceCount - CLAIM_MIN_INDEPENDENT_SOURCES) * 0.05) + Math.max(0, share - 0.5) * 0.6);
}

function normalizedDomain(evidence: ClaimEvidence): string | null {
  const supplied = evidence.domain.trim().toLowerCase().replace(/\.$/, "");
  let domain = supplied;
  if (!domain) {
    try {
      domain = new URL(evidence.canonicalUrl || evidence.url).hostname.toLowerCase().replace(/\.$/, "");
    } catch {
      return null;
    }
  }
  domain = domain.replace(/^www\./, "");
  return domain || null;
}

function independentVotes(evidence: ClaimEvidence[]): Map<string, SourceVote> {
  const relationsByDomain = new Map<string, Set<SourceVote>>();
  for (const item of evidence) {
    if (item.relation !== "supports" && item.relation !== "contradicts") continue;
    const domain = normalizedDomain(item);
    if (!domain) continue;
    const relations = relationsByDomain.get(domain) ?? new Set<SourceVote>();
    relations.add(item.relation);
    relationsByDomain.set(domain, relations);
  }

  const votes = new Map<string, SourceVote>();
  for (const [domain, relations] of relationsByDomain) {
    // Conflicting pages from one domain are not independent votes.
    if (relations.size === 1) votes.set(domain, relations.values().next().value as SourceVote);
  }
  return votes;
}

function claimEvidenceIds(claim: Claim, evidence: ClaimEvidence[]): string[] {
  return evidence.filter((item) => item.claimId === claim.id && item.relation !== "not_relevant").map((item) => item.id);
}

function insufficientClaim(claim: Claim, evidence: ClaimEvidence[], explanation: string): Claim {
  return {
    ...claim,
    status: "insufficient_sources",
    confidence: evidence.length ? 0.2 : 0.1,
    evidenceIds: claimEvidenceIds(claim, evidence),
    explanation,
  };
}

function assessClaim(claim: Claim, evidence: ClaimEvidence[]): Claim {
  if (claim.checkability === "not_checkable") {
    return {
      ...claim,
      status: "not_checkable",
      confidence: 0.9,
      explanation: "This extracted sentence is not a factual proposition that can be evaluated with source evidence.",
    };
  }
  if (claim.checkability !== "checkable") {
    return insufficientClaim(claim, evidence, "The extracted proposition is ambiguous and cannot be reliably evaluated against sources.");
  }

  const relevant = evidence.filter((item) => item.claimId === claim.id && item.relation !== "not_relevant");
  const votes = independentVotes(relevant);
  const supporting = [...votes.values()].filter((relation) => relation === "supports").length;
  const contradicting = [...votes.values()].filter((relation) => relation === "contradicts").length;
  const decisiveCount = supporting + contradicting;

  if (decisiveCount < CLAIM_MIN_INDEPENDENT_SOURCES) {
    return insufficientClaim(
      claim,
      relevant,
      `${decisiveCount} independent source(s) provide a decisive relation; at least ${CLAIM_MIN_INDEPENDENT_SOURCES} are required.`,
    );
  }

  if (supporting === contradicting) {
    return {
      ...claim,
      status: "mixed_evidence",
      confidence: confidenceFor(decisiveCount, supporting),
      evidenceIds: relevant.map((item) => item.id),
      explanation: `Independent sources are split (${supporting} supporting, ${contradicting} contradicting); there is no majority.`,
    };
  }

  const supportsClaim = supporting > contradicting;
  const status: ClaimStatus = supportsClaim ? "supported_by_available_evidence" : "contradicted_by_available_evidence";
  const majorityCount = Math.max(supporting, contradicting);
  return {
    ...claim,
    status,
    confidence: confidenceFor(decisiveCount, majorityCount),
    evidenceIds: relevant.map((item) => item.id),
    explanation: supportsClaim
      ? `${supporting} of ${decisiveCount} independent source domains support this proposition.`
      : `${contradicting} of ${decisiveCount} independent source domains contradict this proposition. This does not establish intent to deceive.`,
  };
}

export function assessClaims(claims: Claim[], evidence: ClaimEvidence[]): Claim[] {
  return claims.map((claim) => assessClaim(claim, evidence.filter((item) => item.claimId === claim.id)));
}

export function assessTweetClaims(claims: Claim[]): ClaimOverallAssessment {
  const checkable = claims.filter((claim) => claim.checkability === "checkable");
  const supportedClaimCount = checkable.filter((claim) => claim.status === "supported_by_available_evidence").length;
  const contradictedClaimCount = checkable.filter((claim) => claim.status === "contradicted_by_available_evidence").length;
  const mixedClaimCount = checkable.filter((claim) => claim.status === "mixed_evidence").length;
  const insufficientClaimCount = checkable.filter((claim) => claim.status === "insufficient_sources" || claim.status === "unverified").length;

  let status: ClaimOverallAssessment["status"] = "insufficient_sources";
  if (checkable.length && supportedClaimCount === checkable.length) {
    status = "supported_by_available_evidence";
  } else if (checkable.length && contradictedClaimCount === checkable.length) {
    status = "contradicted_by_available_evidence";
  } else if (mixedClaimCount || (supportedClaimCount && contradictedClaimCount) || (supportedClaimCount && insufficientClaimCount) || (contradictedClaimCount && insufficientClaimCount)) {
    status = "mixed_evidence";
  }

  return { status, checkableClaimCount: checkable.length, supportedClaimCount, contradictedClaimCount, mixedClaimCount, insufficientClaimCount };
}

export function buildClaimVerificationResult(input: {
  postId: string | null;
  claims: Claim[];
  evidence: ClaimEvidence[];
  providerUsage?: Partial<ClaimVerificationResult["providerUsage"]>;
  limitations?: string[];
  status?: ClaimVerificationResult["status"];
}): ClaimVerificationResult {
  const dedupedEvidence = [...new Map(input.evidence.map((item) => [item.id, item])).values()];
  const assessedClaims = assessClaims(input.claims, dedupedEvidence);
  const checkable = assessedClaims.filter((claim) => claim.checkability === "checkable");
  const limitations = [...new Set([...(input.limitations ?? []), ...(checkable.length === 0 ? ["no_checkable_claims"] : [])])];
  return {
    version: 1,
    status: input.status ?? (assessedClaims.length ? "completed" : "insufficient_data"),
    postId: input.postId,
    extractionVersion: CLAIM_EXTRACTION_VERSION,
    claims: assessedClaims,
    evidence: dedupedEvidence,
    overallAssessment: assessTweetClaims(assessedClaims),
    providerUsage: {
      provider: input.providerUsage?.provider ?? "none",
      requestCount: input.providerUsage?.requestCount ?? 0,
      creditsUsed: input.providerUsage && Object.prototype.hasOwnProperty.call(input.providerUsage, "creditsUsed")
        ? input.providerUsage.creditsUsed ?? null
        : 0,
      documentedCreditsPerRequest: input.providerUsage?.documentedCreditsPerRequest ?? null,
      maxCreditsPerRequest: input.providerUsage?.maxCreditsPerRequest ?? 99,
      requestsOverLimit: input.providerUsage?.requestsOverLimit ?? 0,
      requestAudits: input.providerUsage?.requestAudits ?? [],
    },
    limitations,
  };
}
