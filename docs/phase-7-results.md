# Phase 7 Results — Claim Verification

Date: 28 November 2026
Status: Implemented with source discovery and human-reviewed evidence relations

## Implemented

- Deterministic claim candidate extraction from cached post text with source tweet ID and text offsets.
- Checkability labels for factual candidates, opinions/predictions, and ambiguous sentences.
- Versioned Zod contracts for claim, evidence, provider usage, and assessment results.
- ScrapeBadger Bing web search adapter using the documented `GET /v1/bing/search` endpoint.
- Search result normalization with canonical HTTPS URL, domain, title, publisher, snippet, retrieval time, query provenance, and stable evidence ID.
- Search result evidence starts as `context`; no model or keyword heuristic claims it supports or contradicts a factual statement.
- Report owner can review a saved source and explicitly label its relation. The API accepts only evidence IDs already stored for that claim.
- Session-scoped extraction, source-search, and review routes.
- 24-hour local search cache under `data/claim-search-cache/`; JSON cache files are ignored by Git.
- Per-request provider audit including endpoint, parameters, status, credits, cache-hit state, and rate-limit metadata.
- Immutable `claim_verification_runs` rows and analysis result persistence.
- ScrapeBadger per-request credit guard: the Bing endpoint is documented as a fixed 5-credit request. Requests return at most 50 items per documented contract. Actual `X-Credits-Used` is persisted; values above 99 are rejected and surfaced as a provider limit error.

## Routes

- `POST /api/reports/{reportId}/claims/extract`
- `POST /api/reports/{reportId}/claims/{claimId}/search`
- `POST /api/reports/{reportId}/claims/{claimId}/evaluate`

Search body options include a query override, market, count (`1..50`), offset, and safe-search setting. Search is a deliberate POST action; it is not run during page load or on cache-only extraction.

## Provider findings

Makerend's public documentation/API response contract was not verified, so it is not called. ScrapeBadger's Bing Search endpoint documentation states a fixed 5-credit cost, supports `count` from 1 to 50, and returns organic result URLs, titles, site names, and snippets. No live paid request was made during implementation or automated tests.

## Interpretation limits

- Bing search results are candidate sources, not adjudicated evidence.
- Result dates are left unknown when the endpoint does not provide a publication date.
- A missing search result is not evidence that a claim is false.
- Evidence relation labels require human review; automated claim extraction is deterministic and intentionally simple.
- Makerend extraction, page extraction, source-independence analysis, and automated entailment remain follow-up work after a provider contract is verified.
- If actual ScrapeBadger billing unexpectedly reports more than 99 credits, the result is rejected and the provider request is audited; the provider charge itself cannot be reversed.

## Validation

```text
TypeScript noEmit: passed
Vitest: 49 tests passed across 16 files
git diff --check: passed
Automated ScrapeBadger calls: 0
```
