import type { Claim, ClaimEvidence, ClaimVerificationResult } from "../../contracts/claim-verification.ts";

export const CLAIM_EXTRACTION_VERSION = "phase7-rules-v1";

function confidenceFor(count: number, sourceTypes: number, relationCount: number): number {
  return Math.min(0.95, 0.25 + Math.min(0.35, count * 0.12) + Math.min(0.2, sourceTypes * 0.08) + Math.min(0.15, relationCount * 0.05));
}

export function assessClaims(claims: Claim[], evidence: ClaimEvidence[]): Claim[] {
  return claims.map((claim) => {
    if (claim.checkability === "not_checkable") return { ...claim, status: "not_checkable", confidence: 0.9, explanation: "This extracted sentence is not a factual proposition that can be evaluated with source evidence." };
    const relevant = evidence.filter((item) => item.claimId === claim.id && item.relation !== "not_relevant");
    const supporting = relevant.filter((item) => item.relation === "supports");
    const contradicting = relevant.filter((item) => item.relation === "contradicts");
    const sourceTypes = new Set(relevant.map((item) => item.sourceType)).size;
    if (supporting.length && contradicting.length) return { ...claim, status: "mixed_evidence", confidence: confidenceFor(relevant.length, sourceTypes, 2), evidenceIds: relevant.map((item) => item.id), explanation: "Available sources include both supporting and contradicting evidence." };
    if (supporting.length) return { ...claim, status: "supported_by_available_evidence", confidence: confidenceFor(supporting.length, sourceTypes, 1), evidenceIds: relevant.map((item) => item.id), explanation: "The available source evidence supports this proposition; it is not a definitive truth judgment." };
    if (contradicting.length) return { ...claim, status: "contradicted_by_available_evidence", confidence: confidenceFor(contradicting.length, sourceTypes, 1), evidenceIds: relevant.map((item) => item.id), explanation: "The available source evidence contradicts this proposition; review the cited sources and dates." };
    return { ...claim, status: relevant.length ? "unverified" : "insufficient_sources", confidence: relevant.length ? 0.25 : 0.1, evidenceIds: relevant.map((item) => item.id), explanation: relevant.length ? "Only contextual or non-decisive evidence is available." : "No usable supporting or contradicting source evidence is available." };
  });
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
    providerUsage: {
      provider: input.providerUsage?.provider ?? "none",
      requestCount: input.providerUsage?.requestCount ?? 0,
      creditsUsed: input.providerUsage?.creditsUsed ?? 0,
      documentedCreditsPerRequest: input.providerUsage?.documentedCreditsPerRequest ?? null,
      maxCreditsPerRequest: input.providerUsage?.maxCreditsPerRequest ?? 99,
      requestsOverLimit: input.providerUsage?.requestsOverLimit ?? 0,
      requestAudits: input.providerUsage?.requestAudits ?? [],
    },
    limitations,
  };
}
