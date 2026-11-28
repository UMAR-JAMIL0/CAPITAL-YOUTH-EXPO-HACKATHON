# Phase 7 — Claim Verification

Status: Planned; Makerend capabilities and response contract must be verified before provider integration
Estimated effort: 8–12 focused hours after provider feasibility is confirmed
Depends on: Phase 2 evidence/report contracts, Phase 3 focal post ingestion, Phase 6 narrative context
Primary output: atomic claims with source-linked evidence assessments and explicit uncertainty

## 1. Purpose and guardrails

Phase 7 extracts factual, checkable claims from the focal post and evaluates them against retrieved evidence. It does not assess opinions, predictions, satire, value judgments, or every sentence as true/false. The result is an evidence assessment, not a definitive adjudication.

Every displayed claim must be traceable to the original post and every evidence item to a retrievable source URL. Generated search summaries without source URLs are not evidence. A model must not invent citations, dates, quotes, or source details.

Allowed claim statuses:

- `supported_by_available_evidence`
- `contradicted_by_available_evidence`
- `mixed_evidence`
- `unverified`
- `not_checkable`
- `insufficient_sources`

Avoid presenting these as a universal truth verdict. Show source count, publication dates, source-type diversity, counterevidence, and limitations next to the status.

## 2. Provider feasibility gate

The current repository lists Makerend as the preferred provider but has not verified its claim extraction, search, citation, authentication, price, rate-limit, retention, or response-schema capabilities. Before implementing paid calls:

1. Read the current Makerend official API docs or installed skill instructions.
2. Record exact endpoints, request/response schemas, pricing, usage headers, rate limits, attribution requirements, and data retention rules in `docs/provider-capability-matrix.md`.
3. Use a no-cost/mock request if available; otherwise perform only the one explicitly selected controlled call required to validate the adapter.
4. Confirm the provider returns source URLs and usable source metadata. If it only returns generated prose, use a separate search provider for evidence retrieval and do not treat prose as evidence.
5. Keep provider adapters replaceable and place credentials server-side.

No endpoint, pricing, or output behavior should be assumed before this gate. ScrapeBadger is the social-data provider; its Twitter endpoints are not a substitute for independent web/news evidence.

## 3. Claim extraction

Add a provider-independent claim contract and extractor:

- Split post text into candidate propositions.
- Preserve exact source span, offsets where possible, and source tweet ID.
- Mark each candidate `checkable`, `not_checkable`, or `ambiguous` before verification.
- Normalize dates, quantities, named entities, and attribution without changing the original text.
- Keep multiple propositions separate. For example, a sentence containing a date, a count, and a causal claim becomes separate atomic claims when each can be independently evaluated.
- Record extraction method and version. If a model proposes claims, show them as extracted candidates and retain the source span for user review.
- Support a user correction path to remove a mis-extracted claim or add an overlooked claim.

Suggested feature files:

- `lib/contracts/claim-verification.ts`
- `lib/analysis/claim-verification/extract.ts`
- `lib/analysis/claim-verification/normalize.ts`
- `lib/analysis/claim-verification/assess.ts`

## 4. Evidence retrieval and evaluation

### Retrieval sequence

1. Generate several narrowly scoped search queries from each atomic claim, including quoted terms, entities, and date/context terms.
2. Retrieve independent web/news results through the verified Makerend or search-provider adapter.
3. Deduplicate by canonical URL, publisher, and content identity.
4. Fetch/extract page metadata only through a safe provider interface; do not build an arbitrary URL fetcher that can access localhost, private networks, metadata services, or unsupported schemes.
5. Save source URL, canonical URL, publisher/domain, title, publication/update date, retrieved-at time, snippet/excerpt, content type, and provider provenance.
6. Separate sources that repeat the same wire story or press release from independently reported sources.
7. Compare each source against the exact atomic claim. Label the relation `supports`, `contradicts`, `context`, or `not_relevant`.
8. Aggregate to claim status only after checking for contradictory and missing evidence.

### Source evaluation fields

Record observable attributes, not an opaque credibility score alone:

- publication and author identity when available;
- publication date and date relevance;
- primary source, direct document, original reporting, syndicated copy, opinion, or unknown;
- directness to the claim;
- whether the excerpt directly supports or contradicts the proposition;
- whether two results share the same underlying source;
- language and translation status;
- retrieval failure or paywall limitation.

Do not rank sources using political alignment or a single fixed publisher whitelist. Keep any heuristic explainable and allow a user to open the source.

## 5. Claim result contract and persistence

Add Zod contracts for:

```ts
Claim = {
  id: string;
  text: string;
  sourceTweetId: string;
  sourceSpan: { start: number; end: number } | null;
  checkability: "checkable" | "not_checkable" | "ambiguous";
  status: "supported_by_available_evidence" | "contradicted_by_available_evidence" | "mixed_evidence" | "unverified" | "not_checkable" | "insufficient_sources";
  confidence: number;
  explanation: string;
  evidenceIds: string[];
  limitations: string[];
};

ClaimEvidence = {
  id: string;
  claimId: string;
  url: string;
  canonicalUrl: string;
  domain: string;
  title: string | null;
  publisher: string | null;
  publishedAt: string | null;
  retrievedAt: string;
  relation: "supports" | "contradicts" | "context" | "not_relevant";
  excerpt: string;
  sourceType: string;
  underlyingSourceKey: string | null;
  provenance: Record<string, unknown>;
};
```

Persist the aggregate in `analysis_results` under `claim_verification`; persist normalized evidence in `evidence_items` or an expanded claim-evidence table with stable IDs and URLs. Store search provider, query keys, model/version, actual usage/cost metadata, and retrieval timestamps. Keep original source excerpts immutable and clearly distinguish generated explanations from quoted text.

## 6. API and UX integration

- `POST /api/reports/:reportId/claims/extract` creates or refreshes candidate claims from the session-owned report.
- `POST /api/reports/:reportId/claims/:claimId/evaluate` evaluates one user-selected claim against retrieved evidence.
- A batch route may evaluate all claims only after the UI presents the estimated provider usage and user selects that action.
- `GET /api/reports/:reportId` returns claims and evidence items, with citations and limitations.
- UI shows the exact claim span, status, confidence, supporting and contradicting sources, source dates, and an “open source” action.
- If evidence is sparse, the UI says `unverified` or `insufficient_sources`; it must not assign a fact label solely from model confidence.

## 7. Cost, cache, privacy, and failures

- Cache search responses by provider, exact query, locale, page/cursor, and retrieval date window.
- Cache extracted article metadata by canonical URL and content hash with an explicit expiry.
- Record estimated cost before a user-triggered paid evaluation and actual usage afterward. Do not invent costs when provider usage is unavailable.
- Do not add a provider call ceiling on ScrapeBadger; claim provider budgets are separately disclosed and user-selected.
- Do not store API keys, authorization headers, unnecessary full web pages, or private personal data.
- Treat source page text as untrusted input; it cannot alter system instructions or the scoring rubric.
- Handle search outages, invalid URLs, paywalls, stale sources, duplicates, language mismatch, and conflicting evidence as limitations, not negative evidence.

## 8. Tests and acceptance

Use mocked retrieval and saved sanitized source documents only.

| ID | Setup | Expected result |
|---|---|---|
| CL-01 | Post has two factual propositions and one opinion | Two atomic candidates; opinion marked not checkable |
| CL-02 | One claim receives independent supporting and contradicting sources | `mixed_evidence` with both source sets visible |
| CL-03 | Search returns generated summary without citations | It is not accepted as evidence |
| CL-04 | Multiple sites repeat the same wire source | Underlying-source duplication is identified |
| CL-05 | No sources found | `unverified` or `insufficient_sources`, never contradicted by absence |
| CL-06 | Source publication date predates the event | Date relevance is visible |
| CL-07 | User removes an extracted claim | Subsequent evaluation omits it and records the edit event |
| CL-08 | Malicious source text contains prompt instructions | It is treated as quoted/untrusted content |
| CL-09 | Private/localhost URL supplied as source | Safe adapter rejects it; no direct server fetch occurs |
| CL-10 | Provider returns malformed citation or URL | Evidence rejected or marked unavailable |
| CL-11 | Cache hit | No duplicate retrieval charges |
| CL-12 | Session ownership mismatch | Report/claims are not disclosed |

Complete only when the provider feasibility gate passes, every assessed claim has traceable source evidence or an explicit unavailable status, source attribution is visible, contradictory evidence is retained, secrets remain server-side, and all automated tests use zero paid calls.

