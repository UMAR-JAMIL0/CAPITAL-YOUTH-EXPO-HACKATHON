# Phase 7 — Claim Verification

Status: Implemented with a verified ScrapeBadger Bing-search adapter; Makerend integration remains unverified
Estimated effort: 8–12 focused hours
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

## 2. Provider feasibility and verified implementation

Makerend remains unverified for claim extraction, search, citations, authentication, pricing, rate limits, retention, and response schema. Phase 7 therefore uses the documented ScrapeBadger Bing web-search endpoint for source discovery, with relation assessment left for human review. Before adding Makerend:

1. Read the current Makerend official API docs or installed skill instructions.
2. Record exact endpoints, request/response schemas, pricing, usage headers, rate limits, attribution requirements, and data retention rules in `docs/provider-capability-matrix.md`.
3. Use a no-cost/mock request if available; otherwise perform only the one explicitly selected controlled call required to validate the adapter.
4. Confirm the provider returns source URLs and usable source metadata. If it only returns generated prose, use a separate search provider for evidence retrieval and do not treat prose as evidence.
5. Keep provider adapters replaceable and place credentials server-side.

Verified endpoint: `GET /v1/bing/search?query=&market=&count=&offset=&safe_search=`. ScrapeBadger's official endpoint documentation states a fixed **5 credits per request**, with a `count` range from 1 to 50. Phase 7 allows at most 50 results, stores actual `X-Credits-Used`, and rejects any observed response above 99 credits. The implementation never relies on result count to estimate the charge. Bing snippets are contextual sources, not automatic support/contradiction classifications.

## 3. Claim extraction

Add a provider-independent claim contract and extractor:

- Split post text into candidate propositions.
- Preserve exact source span, offsets where possible, and source tweet ID.
- Mark each candidate `checkable`, `not_checkable`, or `ambiguous` before verification.
- Normalize dates, quantities, named entities, and attribution without changing the original text.
- Keep multiple propositions separate. For example, a sentence containing a date, a count, and a causal claim becomes separate atomic claims when each can be independently evaluated.
- Record extraction method and version. If a model proposes claims, show them as extracted candidates and retain the source span for user review.
- Support a user correction path to remove a mis-extracted claim or add an overlooked claim.

Implemented files:

- `lib/contracts/claim-verification.ts`
- `lib/analysis/claim-verification/extract.ts`
- `lib/analysis/claim-verification/normalize.ts`
- `lib/analysis/claim-verification/assess.ts`
- `lib/analysis/claim-verification/run-claim-verification.ts`
- `lib/server/claim-evidence.ts`
- `app/api/reports/:reportId/claims/extract`
- `app/api/reports/:reportId/claims/:claimId/search`
- `app/api/reports/:reportId/claims/:claimId/evaluate`

## 4. Evidence retrieval and evaluation

### Retrieval sequence

1. Generate a default query from the exact atomic claim; a user may refine the query explicitly.
2. Retrieve one Bing web-search page through ScrapeBadger using documented `count` (1–50), market, offset, and safe-search parameters.
3. Deduplicate by canonical URL, publisher, and content identity.
4. Fetch/extract page metadata only through a safe provider interface; do not build an arbitrary URL fetcher that can access localhost, private networks, metadata services, or unsupported schemes.
5. Save source URL, canonical URL, publisher/domain, title, publication/update date, retrieved-at time, snippet/excerpt, content type, and provider provenance.
6. Separate sources that repeat the same wire story or press release from independently reported sources.
7. Compare each source against the exact atomic claim. Label the relation `supports`, `contradicts`, `context`, or `not_relevant`.
8. Keep search results at `context` until the report owner reviews a source and explicitly marks it as supporting, contradicting, context, or not relevant.
9. Aggregate to claim status only after checking for contradictory and missing evidence.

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

Persist the aggregate in `analysis_results` under `claim_verification`; store immutable run snapshots in `claim_verification_runs`; and record provider requests in the existing provider audit table. Store search provider, exact query parameters, actual usage headers, rate-limit headers, cache status, ruleset version, and retrieval timestamps. Search results are cached locally for 24 hours. Keep source excerpts immutable and clearly distinguish generated explanations from quoted text.

## 6. API and UX integration

- `POST /api/reports/:reportId/claims/extract` creates or refreshes candidate claims from the session-owned report.
- `POST /api/reports/:reportId/claims/:claimId/search` retrieves source candidates; every request is limited to at most 50 result items and is documented at 5 ScrapeBadger credits.
- `POST /api/reports/:reportId/claims/:claimId/evaluate` updates relationships only for stored evidence IDs; arbitrary client-invented evidence is rejected.
- A batch route may evaluate all claims only after the UI presents the estimated provider usage and user selects that action.
- `GET /api/reports/:reportId` returns claims and evidence items, with citations and limitations.
- UI shows the exact claim span, status, confidence, supporting and contradicting sources, source dates, and an “open source” action.
- If evidence is sparse, the UI says `unverified` or `insufficient_sources`; it must not assign a fact label solely from model confidence.

## 7. Cost, cache, privacy, and failures

- Cache search responses by provider, exact query, locale, page/cursor, and retrieval date window.
- Cache extracted article metadata by canonical URL and content hash with an explicit expiry.
- ScrapeBadger Bing documents a fixed 5-credit request. Display this documented charge before search, then record actual `X-Credits-Used`; the application ceiling is 99 credits per request. If the response reports more than 99, reject its evidence, log the provider response, and return an error. The fixed-price contract is the pre-request guarantee; the post-response guard detects provider billing changes but cannot reverse a charge already made.
- Do not invent actual usage when the provider header is unavailable; store the documented price separately from the actual usage field.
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

Phase 7 implementation is complete for deterministic extraction, bounded Bing source discovery, human-reviewed evidence relations, persistence, cache reuse, and route authorization. Automated tests use mocked responses and zero paid calls. Automated Makerend claim extraction and automatic evidence reasoning remain unimplemented pending a verified provider contract.
