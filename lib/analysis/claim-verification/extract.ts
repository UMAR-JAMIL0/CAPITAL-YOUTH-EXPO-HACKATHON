import type { Claim } from "../../contracts/claim-verification.ts";

const OPINION_OR_PREDICTION = /^(i\s+think|i\s+believe|in\s+my\s+opinion|should|could|might|may|will|we\s+must|let'?s\s)/i;
const CHECKABLE_MARKER = /\b(19|20)\d{2}\b|\d|https?:\/\/|#\w+|\b(is|are|was|were|has|have|did|does|contains|announced|reported|won|lost|died|opened|closed)\b/i;

function splitSentences(text: string): Array<{ text: string; start: number; end: number }> {
  const results: Array<{ text: string; start: number; end: number }> = [];
  const matcher = /[^.!?]+(?:[.!?]+|$)/g;
  for (const match of text.matchAll(matcher)) {
    const raw = match[0];
    const start = match.index ?? 0;
    const leftTrim = raw.search(/\S/);
    if (leftTrim < 0) continue;
    const value = raw.trim();
    const actualStart = start + leftTrim;
    results.push({ text: value, start: actualStart, end: actualStart + value.length });
  }
  return results;
}

export function extractAtomicClaims(text: string, sourceTweetId: string): Claim[] {
  return splitSentences(text)
    .filter((part) => part.text.length >= 3)
    .map((part, index) => {
      const opinion = OPINION_OR_PREDICTION.test(part.text);
      const checkability = opinion ? "not_checkable" : CHECKABLE_MARKER.test(part.text) ? "checkable" : "ambiguous";
      const limitations = checkability === "ambiguous" ? ["claim_checkability_ambiguous"] : [];
      return {
        id: `claim-${sourceTweetId}-${index + 1}`,
        text: part.text,
        sourceTweetId,
        sourceSpan: { start: part.start, end: part.end },
        checkability,
        status: checkability === "not_checkable" ? "not_checkable" : "insufficient_sources",
        confidence: checkability === "checkable" ? 0.35 : 0.2,
        explanation: checkability === "not_checkable" ? "This sentence is phrased as an opinion or prediction rather than a checkable factual proposition." : "This is an extracted proposition awaiting source evidence.",
        evidenceIds: [],
        limitations,
      } satisfies Claim;
    });
}
