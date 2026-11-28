# Phase 7 — Claim Verification

Status: Implemented with DeepSeek Search and content-backed source-relation assessment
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

Makerend Responses API probes returned HTTP 503, so it is not used for claim evidence. DeepSeek's official Search API is verified at `POST https://api.deepseek.com/v1/tools/search`; it accepts a query, a result count from 1 to 50, and `need_content: true`. One controlled search returned four source URLs with page content. One small Chat Completions check returned structured JSON and token usage. The tested Search response did not report credit cost, so usage is recorded as unknown rather than estimated.

The implementation searches up to 10 candidates by default and keeps at most four normalized hostnames per claim. A second `POST https://api.deepseek.com/v1/chat/completions` compares the exact claim with the returned page content. A support or contradiction relation is accepted only when the classifier returns a URL from the Search API and a verbatim excerpt found in that URL's content. If fewer than three domains have page content, the classifier is not called. Completed results are cached locally for 24 hours. The API key is server-side in `DEEPSEEK_API_KEY`.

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

1. Generate a query from the exact extracted claim; the report owner may refine it (maximum 128 characters).
2. Call DeepSeek Search with `need_content: true` and up to 50 candidates (10 by default).
3. Accept only HTTPS public result URLs returned by the Search API; deduplicate by normalized hostname and retain at most four.
4. Keep each citation as context unless the Search API returned page content and the classifier produced an exact source URL plus a verbatim excerpt present in that content.
5. If at least three independent hostnames have page content, classify all available sources in one DeepSeek Chat Completions request. Otherwise leave all relations as context and report insufficient coverage.
6. Tally one decisive vote per normalized hostname. Require at least three decisive domains and a strict majority; ties are mixed evidence and fewer than three decisive domains remain insufficient.
7. Show the focal tweet, each extracted fact, and its linked references in the animated evidence graph. Keep sources available for report-owner review.

### Source evaluation fields

Record observable attributes, not an opaque credibility score alone:

- publication and author identity when available;
- publication date and date relevance;
- primary source, direct document, original reporting, syndicated copy, opinion, or unknown;
- directness to the claim;
- whether the excerpt directly supports or contradicts the proposition;
- whether two results share the same underlying source, when visible;
- language and translation status;
- retrieval failure or paywall limitation.

Do not rank sources using political alignment or a single fixed publisher whitelist. The count is based on normalized hostnames and does not prove editorial or organizational independence. Source relations are model-assisted and should be checked by opening the source.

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
