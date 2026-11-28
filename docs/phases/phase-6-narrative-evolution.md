# Phase 6 — Narrative Evolution Tracking

Status: Implemented — prototype v1 (28 November 2026)
Estimated effort: 6–9 focused hours, excluding long-running provider research or monitoring subscriptions
Depends on: Phase 3 normalized ingestion, Phase 5 narrative sample and immutable snapshots
Primary output: a timestamped account of how a narrative's wording, sources, themes, and framing changed across observed snapshots

## 1. Purpose and boundary

Phase 6 explains how a narrative changes over time. Phase 5 compares trend breadth and coordination signals for a current sample. Phase 6 adds chronological evolution: first observed phrasing, later variants, new claims or topics, shifts in source links, and changes in which accounts or communities are participating.

One search response is not a timeline. A single run may show an observed-window sequence based on tweet creation times, but it cannot claim that it captured the narrative's first appearance or full evolution. Historical claims require multiple saved snapshots or a provider search that explicitly covers the selected time range.

Do not conflate changes in narrative framing with proof of coordination, truth, intent, or causation. Claim verification remains Phase 7.

## 2. Inputs and provider endpoints

Use normalized Phase 3/5 snapshots first. On an explicit refresh or a missing-data request, the server may use these documented ScrapeBadger endpoints:

| Endpoint | Role | Parameters to preserve | Limitations |
|---|---|---|---|
| `GET /v1/twitter/tweets/advanced_search` | Search narrative phrases and variants | `query`, `query_type`, `count`, `cursor` | `Latest`, `Top`, and `Media` are different samples; `Top` is ranking-biased |
| `GET /v1/twitter/tweets/tweet/{tweet_id}/replies` | Conversation response text and time | `cursor` and caller item parameters | Replies are a sampled surface |
| `GET /v1/twitter/tweets/tweet/{tweet_id}/quotes` | Reframing and commentary | `cursor` and caller item parameters | Quote availability/order are provider-scoped |
| `GET /v1/twitter/tweets/tweet/{tweet_id}/similar` | Discover candidate posts | tweet ID | Similarity ranking is a discovery hint, not an analytical conclusion |
| `GET /v1/twitter/tweets/` | Hydrate selected candidate IDs | `tweets` | Use batch hydration when fields are missing; do not make per-tweet calls by default |
| `GET /v1/twitter/trends/` or `/trends/place/{woeid}` | Capture current global or selected local trend context | `category`, `count`, or `woeid` | A trend list is a current snapshot, not historical growth data |
| `GET /v1/twitter/users/{username}/latest_tweets` | Selected account participation context | `cursor` and caller item parameters | Do not fetch every participant automatically |

Do not make stream monitors or filter rules a dependency. A future continuous-monitoring mode may use them after billing, callback security, terms, and retention have a separate plan.

## 3. Narrative identity and sample construction

Create a versioned `NarrativeDefinition` containing:

- seed post ID and canonical URL;
- seed phrases, entities, URLs, hashtags, and language;
- user-confirmed aliases or exclusions, if supplied;
- query variants and query type;
- date/window semantics and timezone, stored in UTC;
- source snapshot IDs and coverage.

The system may suggest query variants from the seed text, but it must preserve the exact queries and let the user inspect them. Avoid broad query expansion that silently changes the topic. Exclude a result only with a recorded, deterministic reason such as a duplicate tweet ID or a query term appearing only as an unrelated substring.

Deduplicate first by provider tweet ID. If no ID is available, do not merge based on text alone unless normalized text, author, and timestamp all match. Track source membership for each tweet (`seed`, `latest_search`, `top_search`, `reply`, `quote`, `similar_discovery`, or `trend_snapshot`).

## 4. Evolution analysis

Implement provider-independent functions under `lib/analysis/narrative-evolution/`:

1. Normalize text, URLs, hashtags, and dates using shared Phase 5 utilities where appropriate.
2. Build phrase/topic clusters. Begin with deterministic lexical and n-gram similarity; retain examples and terms responsible for membership.
3. Order observations by `createdAt`, retaining `capturedAt` separately.
4. Detect first/last **observed** time for each cluster, phrase, link, and source category.
5. Identify additions, drops, and shifts in framing using measurable signals: changed phrase frequency, new URL/domain, new hashtag, changed actor mix, and reply/quote framing.
6. Produce milestones only when a cluster is supported by multiple posts or clearly label single-post milestones.
7. Compare snapshots only when capture windows and query definitions are comparable.
8. If no historical snapshot exists, return an observed-window timeline and the limitation `historical_baseline_unavailable`.

No generated summary may introduce a claim or causal explanation absent from the source tweets. Any optional model summary must link each sentence to tweet IDs, preserve source text, and be presented as a generated interpretation.

## 5. Contract and persistence

Add `lib/contracts/narrative-evolution.ts` with a versioned Zod schema:

```ts
NarrativeEvolutionResult = {
  version: 1;
  status: "completed" | "partial" | "insufficient_data";
  seedPostId: string | null;
  window: { start: string | null; end: string | null; capturedAt: string[] };
  queryDefinitions: Array<{ query: string; queryType: "Latest" | "Top" | "Media"; snapshotId: string; resultCount: number }>;
  sample: { tweetCount: number; authorCount: number; sourceCounts: Record<string, number>; languageCounts: Record<string, number> };
  milestones: Array<{
    id: string; observedAt: string | null; title: string; description: string;
    topicIds: string[]; tweetIds: string[]; sourceDomains: string[];
    evidence: Array<{ code: string; value: string | number; tweetIds: string[] }>;
  }>;
  topics: Array<{
    id: string; label: string; firstObservedAt: string | null; lastObservedAt: string | null;
    tweetCount: number; authorCount: number; representativeTweetIds: string[];
    terms: string[]; sourceDomains: string[];
  }>;
  comparisons: Array<{ earlierSnapshotId: string; laterSnapshotId: string; comparable: boolean; differences: string[] }>;
  limitations: string[];
};
```

Persist under the existing `narrative_evolution` feature. Save immutable source snapshots separately from derived results. The cache key includes seed ID, exact query definitions, cursors/counts, capture scope, source cache keys, and analyzer version. Reanalysis of a stored snapshot must not fetch new provider data.

## 6. API and user workflow

- `POST /api/reports/:reportId/narrative-evolution` accepts `cached_analysis` or an explicit `refresh` with query variants, query type, cursor, and count.
- Session ownership is mandatory.
- A cache-only run must never initiate paid provider requests.
- A refresh makes at most one `advanced_search` call per submitted query, sequentially. It does not retry or paginate automatically.
- Query count defaults to 20 and must be between 1 and 98. There is no application-side query-count limit. The count ceiling is a request-size guard, not a guarantee of provider billing; actual credits are recorded from `X-Credits-Used`.
- Actual credits and rate-limit headers are recorded for successful and failed HTTP responses when returned by ScrapeBadger. If a response reports more than 99 credits, the run records an anomaly, stops further paid calls, and returns partial coverage. A successful response is retained for provenance.
- The route returns the timeline, topic clusters, sample coverage, source provenance, credits, and limitations.
- The later Phase 9 UI renders a horizontal timeline with expandable milestone evidence and a comparison view for changed topics/domains.

Preserve caller query, type, cursor, and count values. The implementation defaults omitted query types to `Latest` and omitted counts to 20, validates the per-request count ceiling, and does not auto-paginate or retry paid calls.

## 7. Test plan

Automated tests use deterministic fixtures and mocked providers only.

| ID | Setup | Expected result |
|---|---|---|
| NAR-01 | Chronological posts with topic phrase transition | Ordered milestones cite tweet IDs and observed timestamps |
| NAR-02 | One seed post only | Insufficient historical coverage, no evolution claim |
| NAR-03 | Multiple captured snapshots with same query | Comparable snapshot delta is calculated |
| NAR-04 | `Top` and `Latest` samples differ | Separate query definitions and ranking-bias limitation retained |
| NAR-05 | Same post appears in search, quote, and reply surfaces | One tweet node with all source memberships |
| NAR-06 | Same wording from different authors and timestamps | Not deduplicated into one tweet |
| NAR-07 | URL parameters differ only by tracking fields | Canonical URL grouping follows shared normalizer |
| NAR-08 | Missing dates | Ordering uses no fetch-time substitution; timestamp limitation appears |
| NAR-09 | Language-mixed narrative | Per-language coverage retained; no unsupported cross-language cluster claim |
| NAR-10 | Cache hit | Zero ScrapeBadger calls and unchanged credits |
| NAR-11 | 429/402/404/timeout | Partial/unavailable state with safe provider metadata |
| NAR-12 | Malformed result schema | Invalid result is not persisted |

## 8. Acceptance criteria and estimate

Complete when comparable snapshots produce a reproducible timeline; every milestone cites source tweet IDs; incomplete coverage is visible; no narrative first-seen claim exceeds the observed period; query and credit provenance are stored; and tests make zero paid requests.

Estimate: 6–9 focused hours for cached analysis, persistence, route, and tests. Add 2–4 hours if the user-facing refresh/query builder or additional provider normalization is included in this phase.

## 9. Implementation status

Implemented in prototype v1:

- `lib/analysis/narrative-evolution/` contains deterministic topic clustering, observed-time milestones, snapshot comparisons, and result validation.
- `lib/repositories/narrative-evolution-snapshots.ts` and `supabase/migrations/0006_narrative_evolution.sql` persist normalized immutable search snapshots with query, cursor/count, source-cache provenance, actual credits, HTTP status, rate-limit metadata, and expiry.
- `POST /api/reports/:reportId/narrative-evolution` is session-scoped. Cached analysis reads the Phase 3 source cache and saved Phase 6 snapshots without creating a provider client. Refresh reuses fresh matching snapshots and makes one provider request per uncached query.
- `lib/scrapebadger.ts` preserves `X-Credits-Used` on non-2xx errors so those requests can be audited too. Audit writes are best-effort; the returned run also includes per-query usage and limitations.
- Provider calls are tested with mocks only. The implementation does not make a live ScrapeBadger request in automated tests.

Verification on 28 November 2026: TypeScript passed and the full Vitest suite passed (19 files, 62 tests). The Phase 6 route, orchestration, and analysis tests cover cache-only behavior, session ownership, count validation, parameter preservation, partial provider failures, fresh-cache credit accounting, and over-ceiling credit reporting. The migration still needs to be applied to the target Supabase database before the persisted route can run there.
