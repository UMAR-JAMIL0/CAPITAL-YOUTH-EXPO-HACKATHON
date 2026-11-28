# Phase 7 Results — Claim Verification

Date: 28 November 2026
Status: Implemented with DeepSeek web search, content-backed relation assessment, and source review

## Implemented

- Deterministic claim candidate extraction from cached post text with source tweet ID and text offsets.
- Checkability labels for factual candidates, opinions/predictions, and ambiguous sentences.
- Versioned Zod contracts for claim, evidence, provider usage, and assessment results.
- DeepSeek Search API adapter using `POST /v1/tools/search` with `need_content: true`, followed by one DeepSeek Chat Completions request to compare each result's returned page content against the exact extracted claim.
- Search result normalization with canonical HTTPS URL, domain, title, publisher, available publication date, retrieved time, provider provenance, and stable evidence ID.
- A relation is decisive only when the model returns a verbatim excerpt found in that source's returned page content. Missing content, unverified excerpts, classifier errors, or malformed output leave the source as `context`.
- Search results are deduplicated to at most four normalized hostnames per factual claim. The Search API fetches up to 10 candidates by default (up to its documented maximum of 50) to improve domain diversity.
- Claim assessments require at least three decisive source domains. A strict source majority produces `supported_by_available_evidence` or `contradicted_by_available_evidence`; ties are `mixed_evidence`; fewer than three decisive domains are `insufficient_sources`.
- The Claims screen animates the focal post, extracted claims, and cited source nodes. Source links remain visible for human review.
- Report owner can review a saved source and explicitly label its relation. The API accepts only evidence IDs already stored for that claim.
- Session-scoped extraction, source-search, and review routes.
- 24-hour local search cache under `data/claim-search-cache/`; cache hits make zero provider requests and JSON cache files are ignored by Git.
- Per-request provider audit including endpoint, parameters, status, credits, cache-hit state, and rate-limit metadata.
- Immutable `claim_verification_runs` rows and analysis result persistence.
- Per-request provider audit records Search and classification endpoints, HTTP status, token usage when returned, and cache state. DeepSeek does not return a reported credit amount in the tested responses, so credit usage remains unknown rather than estimated.

## Routes

- `POST /api/reports/{reportId}/claims/extract`
- `POST /api/reports/{reportId}/claims/{claimId}/search`
- `POST /api/reports/{reportId}/claims/{claimId}/evaluate`

Search body options include a query override (up to 128 characters) and candidate count (`1..50`). Search is a deliberate POST action; it is not run during page load or on cache-only extraction.

## Provider findings

DeepSeek's official Search API documentation describes `POST /v1/tools/search`, a `count` range of 1–50, and a `need_content` option that returns page content where available ([Search API](https://api-docs.deepseek.com/api/search/)). One controlled request returned HTTP 200 with four results and content; one small Chat Completions check returned HTTP 200 with a structured relation and quote. Provider pricing was not returned by these requests, so the app reports cost as unknown. No additional live calls are made by automated tests.

Makerend was not selected because earlier Responses API probes returned HTTP 503. Its public search/citation contract remains unverified; the app does not rely on generated prose or uncited URLs from Makerend.

## Interpretation limits

- Search and model-classification output are evidence-assistance signals, not adjudicated truth.
- The independent-source count uses normalized hostnames and does not establish organizational independence or editorial independence.
- Relation labels come from one model, even when the referenced pages have different domains. Review each cited page before relying on the majority.
- Result dates are left unknown when the endpoint does not provide a publication date.
- A missing search result is not evidence that a claim is false.
- Contradictory evidence does not establish that the post was fabricated intentionally.
- Automated claim extraction is deterministic and intentionally simple; it splits sentences and can miss or merge claims.

## Validation

```text
TypeScript noEmit: passed
Vitest: 49 tests passed across 16 files
git diff --check: passed
Automated ScrapeBadger calls: 0
```
