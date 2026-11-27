# Phase 5 — Narrative Trend Authenticity, Coordinated Amplification, and Post Boost Assessment

Status: Revised plan; supersedes the earlier Phase 5 plan
Baseline estimate: 9–12 focused hours for the solo prototype, plus 2 hours contingency
Depends on: Phase 2 contracts and persistence, Phase 3 normalized ScrapeBadger ingestion, Phase 4 account-behavior assessments
Primary outputs:

1. a narrative assessment that separates evidence of an actual broad trend from evidence of coordinated amplification;
2. a post-level assessment of whether the submitted post appears to have received coordinated boosting;
3. an explainable graph, evidence ledger, coverage report, and cached source snapshot for both assessments.

This phase is still an evidence assessment. It must not claim that a narrative is definitely organic, that a group is definitely coordinated, or that a post is definitely artificially boosted. The product should say that the observed public sample is more consistent with one explanation than another and show the evidence supporting that comparison.

## 1. Why the Phase 5 scope changed

The earlier plan treated coordination as a graph-only problem. A graph of retweeters can show who amplified a post, but it cannot answer the more useful question: “Is this a broad trend or a coordinated amplification pattern?” It also cannot answer whether the submitted post itself received a concentrated, synchronized boost.

The revised phase separates three related but different objects:

### A. Narrative trend authenticity

This compares the observed narrative against two competing explanations:

- **broad trend signals:** many independent authors, varied wording, persistence across snapshots, multiple engagement surfaces, and presence in the selected global or local trends snapshot;
- **coordinated amplification signals:** synchronized activity, repeated wording or assets, concentrated account participation, shared network context, and elevated automation-likelihood context.

The result is a balance of evidence, not a truth label.

### B. Coordinated amplification graph

This is the account and post graph used to explain the narrative assessment. It identifies structural author-to-retweeter relationships and scored similarity edges between accounts that posted related content.

### C. Post boost assessment

This focuses on the submitted post itself. It combines engagement composition, temporal evidence, overlap between retweeters/favoriters/repliers/quoters, account-quality diversity, content similarity, and repeated metric snapshots when available. It asks whether the observed engagement pattern looks broad and independent or concentrated and synchronized.

Phase 6 remains responsible for longitudinal narrative evolution over a seven-day timeline. Phase 5 uses a current-window snapshot plus any cached snapshots available; it must not pretend that one request proves growth over time.

## 2. Product language and safety rules

Use these user-facing statuses:

### Narrative status

- `likely_broad_trend_signals`
- `mixed_evidence`
- `likely_coordinated_amplification_signals`
- `insufficient_data`

### Post boost status

- `low_boost_signals`
- `mixed_boost_signals`
- `elevated_boost_signals`
- `insufficient_data`

The UI may use “more consistent with” language. It must not use “bot campaign,” “propaganda,” “fake trend,” “paid engagement,” or “definitely coordinated” unless a future human-reviewed workflow adds independent evidence and policy review. A red graph node remains an automation-likelihood visualization from Phase 4; it is never proof of coordination or intent.

## 3. Endpoint audit and selection

The endpoint inventory below was checked against the ScrapeBadger Twitter catalog and OpenAPI on 28 November 2026:

- `https://docs.scrapebadger.com/_llms/twitter.txt`
- `https://scrapebadger.com/api/twitter-openapi.json`
- endpoint pages under `https://docs.scrapebadger.com/api-reference/endpoint/`

Every selected endpoint is server-side only, authenticated with `x-api-key`, and must have its full request parameters, response body, credit header, rate-limit headers, and cache key recorded. The provider's `X-Credits-Used` response header is authoritative. The application must not replace a missing header with a fabricated credit estimate.

### 3.1 Core endpoints for a post investigation

| Endpoint | Output used | Narrative trend use | Post boost use | Phase 5 decision |
|---|---|---|---|---|
| `GET /v1/account/me` | Account tier, credit/balance and request status | Safety gate before a paid plan | Safety gate before a paid plan | Use as a free preflight when configured; never expose the key or raw account payload |
| `GET /v1/twitter/tweets/tweet/{tweet_id}` | Focal tweet, author, timestamps, metrics, text, URLs, hashtags, mentions, media, quote/reply IDs | Establishes the seed narrative and baseline metrics | Required for baseline engagement ratios and post identity | Required and already implemented |
| `GET /v1/twitter/tweets/tweet/{tweet_id}/retweeters?cursor=` | User list plus `next_cursor` | Structural amplification membership and account diversity | Retweeter composition and overlap | Required first page; no automatic pagination |
| `GET /v1/twitter/tweets/tweet/{tweet_id}/replies?cursor=` | Reply tweets plus `next_cursor` | Independent reactions and repeated narrative language | Reply author diversity, timing, and response similarity | Recommended one page; cache separately |
| `GET /v1/twitter/tweets/tweet/{tweet_id}/quotes?cursor=` | Quote tweets plus `next_cursor` | Independent commentary versus copied framing | Quote author overlap, timing, and repeated framing | Recommended one page; cache separately |
| `GET /v1/twitter/tweets/tweet/{tweet_id}/favoriters?cursor=` | User list plus `next_cursor` | Audience breadth context | Retweeter/favoriter overlap and account-quality mix | Optional enrichment; use only when the caller requests boost detail or a cached page exists |
| `GET /v1/twitter/tweets/tweet/{tweet_id}/similar` | Provider-ranked similar tweets | Candidate discovery for the same narrative | Finds related posts when text search misses paraphrases | Optional discovery; never treat provider similarity as coordination evidence |
| `GET /v1/twitter/tweets/advanced_search?query=&query_type=&count=&cursor=` | Matching tweets plus `next_cursor` | Main narrative sample using `Latest` and `Top` | Finds copied text, shared URLs, hashtags, and author spread | Required; use separate cache keys for each query type |
| `GET /v1/twitter/tweets/` with `tweets=id1,id2,...` | Bulk tweet hydration | Rehydrates quote/reply/search IDs in one call | Retrieves missing authors, entities, and metrics efficiently | Recommended batching when result items are incomplete; avoid one call per item |
| `GET /v1/twitter/users/{username}/by_username` | Full profile metadata | Account age, follower/following context, verification, profile completeness | Account-quality and diversity factors | Use for missing or incomplete profiles |
| `GET /v1/twitter/users/batch_by_ids?user_ids=` | Multiple user profiles | Hydrates candidate accounts without N individual calls | Same for boost participant set | Preferred enrichment path when numeric IDs are available |
| `GET /v1/twitter/users/batch_by_usernames?usernames=` | Multiple user profiles | Same as above when only handles are available | Same as above | Fallback when IDs are absent |
| `GET /v1/twitter/users/{username}/latest_tweets?cursor=` | Recent authored tweets plus `next_cursor` | Baseline narrative participation and repeated phrasing | Whether the author regularly posts similar material | Use for focal author and selected high-impact participants only; never crawl every account automatically |
| `GET /v1/twitter/users/{username}/mentions?count=&cursor=` | Tweets mentioning an account | Cross-account targeting and repeated mention patterns | Mention-network concentration | Optional enrichment for a small selected participant set |
| `GET /v1/twitter/trends/?category=&count=` | Current global trend topics | Whether the narrative appears in a current trend snapshot | Context for interpreting large engagement | Optional but strongly recommended for the “actual trend” panel |
| `GET /v1/twitter/trends/place/{woeid}` | Current location-specific trend topics | Local trend comparison when the user supplies a WOEID | Location context only | Optional; require explicit location input and record the WOEID |

### 3.2 Network endpoints: useful but expensive and not first-pass defaults

| Endpoint | Evidence | Limitation | Decision |
|---|---|---|---|
| `GET /v1/twitter/users/{username}/followers?cursor=` | Sampled follower-neighborhood overlap | A one-page sample is not the full network; no historical relationship time | Optional “network context” mode for up to a few selected accounts |
| `GET /v1/twitter/users/{username}/followings?cursor=` | Shared-following neighborhood overlap | Same sampling and interpretation limits | Optional; do not call for every retweeter |
| `GET /v1/twitter/users/{username}/latest_followers?cursor=` | Recently followed accounts | Listed in the docs index, but absent from the current OpenAPI path inventory | Do not make this a dependency until a single controlled contract test confirms availability |
| `GET /v1/twitter/users/{username}/latest_following?cursor=` | Recently followed accounts by the user | Same documentation/OpenAPI mismatch | Hold for a later monitored mode |

### 3.3 Streaming endpoints: not a one-off analysis dependency

The catalog also exposes stream monitors, filter rules, WebSocket delivery, webhooks, and billing logs. These can provide repeated observations for a true trend-velocity product, but they require lifecycle management, callback security, storage, and ongoing credits. Phase 5 should not create or delete monitors during a normal post analysis.

Future monitoring mode may use:

- `POST /v1/twitter/stream/filter-rules` to define a narrative query;
- `POST /v1/twitter/stream/monitors` to monitor selected accounts;
- WebSocket or webhook delivery for repeated observations;
- billing logs to audit monitor cost.

For this prototype, repeated scheduled snapshots stored by the application are safer and easier to explain. The plan below therefore supports a snapshot history without depending on streaming.

### 3.4 Endpoints explicitly excluded from the first implementation

Community details, lists, Spaces, geo search, articles, edit history, community notes, subscriptions, and stream lifecycle endpoints are not required to distinguish current narrative breadth from a coordinated post boost. They may become evidence panels in later phases. Community Notes can be displayed by claim verification, but their presence must not be used as a coordination signal.

## 4. Data model and cache strategy

### 4.1 Observation window

Every Phase 5 run must declare:

- `windowStart` and `windowEnd` in UTC;
- `observationCapturedAt`;
- the source cache keys and provider request audit IDs;
- whether the result used one snapshot or multiple snapshots;
- the selected trend scope: global or `woeid` location;
- the ruleset version.

The default one-off window is the earliest and latest valid timestamp in the fetched sample. A run with no comparable timestamps must say `timing_unavailable`.

### 4.2 Snapshot records

Add an application cache record for every normalized Phase 5 observation. A snapshot contains:

- canonical post ID;
- query text and normalized query terms;
- query type (`Latest`, `Top`, or `Media`);
- trend scope and WOEID when used;
- normalized focal post, replies, quotes, retweeters, favoriters, related search tweets, and hydrated accounts;
- provider request audits and credits;
- fetched and analyzed timestamps;
- ruleset version;
- expiry and source coverage.

Snapshots are immutable. A recomputation writes a new analysis result linked to the same snapshot rather than mutating the raw observation. Local JSON cache files remain ignored by Git. Supabase JSONB may hold the compact normalized snapshot; very large raw provider responses should stay in local/provider storage according to the existing cache policy.

### 4.3 Cache keys

Cache keys must include every parameter that can change a response:

- canonical tweet ID;
- endpoint operation;
- query text;
- `query_type`;
- `count`;
- cursor;
- account username or IDs;
- WOEID and trend category/count;
- participant selection;
- Phase 5 ruleset version.

Never reuse a `Top` result as a `Latest` result. Never reuse global trend data as local trend data. Never silently widen a cached one-page sample into a full-network claim.

## 5. Normalized evidence model

The analyzer must remain provider-independent after normalization. Extend the normalized source contract only for fields the provider returns and the feature needs:

- engagement metrics: favorites, reposts, replies, quotes, views, bookmarks when available;
- `isRetweet`, `isQuoteStatus`, `retweetedStatusId`, and `quotedStatusId`;
- source client label when present;
- media keys, media URLs, dimensions, and alt text;
- expanded and unwound URLs;
- reply/quote author and timestamp;
- trend topic text, rank, volume/change fields when returned;
- snapshot provenance and provider coverage.

Missing fields remain `null`. Missing timestamps are not replaced with fetch time. Missing retweet timestamps are explicitly represented as unavailable because the retweeter user list does not establish when each account acted.

## 6. Feature 1 — Narrative trend authenticity

### 6.1 Question answered

“Does the observed narrative look like a broad, independently expressed trend, or does the available public sample look more like coordinated amplification?”

This feature does not decide whether the underlying claim is true. Claim verification remains a separate feature.

### 6.2 Candidate narrative sample

Build the sample from:

1. the focal post;
2. one page of `Latest` advanced search results for normalized key phrases, URLs, and distinctive hashtags;
3. one page of `Top` results for the same query to measure popularity/relevance selection bias;
4. replies and quotes to the focal post when requested or cached;
5. similar tweets only as candidate discovery, then rehydrate selected IDs with the batch tweet endpoint;
6. the focal author's recent tweets when the input is a profile or when the author context is incomplete.

Deduplicate by tweet ID, then by normalized text plus author and timestamp. Preserve source membership so the UI can explain whether an item came from replies, quotes, search, or similar-tweet discovery.

### 6.3 Broad-trend signals

Compute independent signals only when the sample is large enough:

- **author breadth:** unique authors divided by sampled tweets;
- **author concentration:** share of tweets contributed by the largest one, three, and ten authors;
- **wording diversity:** cluster normalized texts and measure how many distinct wording families exist;
- **asset diversity:** count independent URLs and media keys rather than treating one viral asset as many independent narratives;
- **engagement-surface diversity:** presence across replies, quotes, retweets, and search results;
- **temporal persistence:** the topic remains present across at least two snapshots or across a sufficiently wide timestamp range;
- **trend-list presence:** exact or close topic match in global or user-selected local trends;
- **account diversity:** varied account age, profile completeness, follower scale, and Phase 4 scores without treating verification as proof;
- **conversation independence:** replies and quotes contain independent commentary rather than one template;
- **search-mode consistency:** the narrative appears in both `Latest` and `Top` samples, with the limitation that `Top` is algorithmically ranked.

### 6.4 Coordinated-amplification signals

Compute separate signals:

- **synchronized timestamps:** many related tweets appear in a narrow window;
- **near-duplicate text:** multiple authors publish the same or highly similar normalized wording;
- **shared URL/media:** the same expanded URL or media key appears across accounts;
- **author concentration:** a small group contributes a large share of the observed narrative sample;
- **participant overlap:** the same accounts appear in retweeters, quotes, replies, favoriters, mentions, or related-search results;
- **network overlap:** optional sampled follower/following overlap among selected participants;
- **automation context:** high Phase 4 automation-likelihood scores are present in a meaningful share of the cluster;
- **source-client repetition:** identical posting-client metadata, when available, is context only and never decisive;
- **burst shape:** a sharp synchronized burst without persistence in later snapshots;
- **query fragility:** the topic appears only in one narrow search formulation and not in related phrases or trend snapshots.

### 6.5 Trend-versus-coordination score

Do not collapse all evidence into one opaque number. Persist two normalized subscores:

```text
broadTrendScore: 0–100
coordinatedAmplificationScore: 0–100
```

Initial broad-trend weights:

| Signal family | Maximum |
|---|---:|
| Author and source diversity | 25 |
| Wording and asset diversity | 20 |
| Temporal persistence | 20 |
| Multiple engagement surfaces | 15 |
| Trend-list and search-mode consistency | 15 |
| Network independence context | 5 |

Initial coordination weights:

| Signal family | Maximum |
|---|---:|
| Near-duplicate or templated text | 25 |
| Shared URL/media | 20 |
| Synchronized timing | 20 |
| Participant concentration/overlap | 15 |
| Network overlap | 10 |
| Phase 4 automation context | 10 |

The scores must be capped and confidence-weighted. A high score from one category cannot produce a high-confidence result. Require at least two independent categories for `likely_coordinated_amplification_signals`.

### 6.6 Trend status rules

Recommended initial rules:

- `insufficient_data`: fewer than 8 distinct narrative tweets, fewer than 4 distinct authors, or no comparable timestamps and no trend snapshot;
- `likely_broad_trend_signals`: broad-trend score at least 60, coordination score below 50, confidence at least 0.55, and at least three independent authorship/source signals;
- `likely_coordinated_amplification_signals`: coordination score at least 60, broad-trend score below 60 or clearly dominated by one cluster, confidence at least 0.55, and at least three non-author accounts with two independent coordination categories;
- `mixed_evidence`: both scores are high, both are moderate, or the evidence is partial and contradictory.

If broad-trend and coordination scores are both high, report `mixed_evidence` and show the competing evidence. A popular trend can contain a coordinated subcluster; the product should show both facts.

## 7. Feature 2 — Coordinated post boost assessment

### 7.1 Question answered

“Does the submitted post's observed engagement look like broad independent participation, or does it contain multiple signs of a concentrated and synchronized boost?”

This feature does not estimate money spent, identify an operator, or convert an account's automation likelihood into a definitive label.

### 7.2 Boost evidence factors

Use the following factors, each with an observed value, normalized contribution, confidence, and limitation:

#### A. Engagement composition

Compare the focal post's total metrics with sampled participant sets:

- sampled retweeters versus reported repost count;
- sampled quotes versus reported quote count;
- sampled replies versus reported reply count;
- sampled favoriters versus reported favorite count.

These are coverage ratios, not exact population estimates. A small sampled page must not be interpreted as the complete audience.

#### B. Participant concentration

Measure how many unique accounts contribute to each observed surface and how much overlap exists across surfaces. A high overlap among a small group is a stronger boost signal than a broad, mostly disjoint audience.

#### C. Temporal synchronization

Use timestamps from replies, quotes, related search tweets, and repeated focal-post snapshots. Do not infer retweeter times from a retweeter list. One timestamp snapshot cannot establish velocity.

#### D. Content templating

Compare quote/reply/related text to detect exact or near-duplicate framing, repeated URL/media, and repeated unusual phrase combinations. Common hashtags and short slogans are weak context only.

#### E. Account diversity and Phase 4 context

Compare account age, profile completeness, follower scale, verification context, and automation-likelihood distribution. These features reduce or increase confidence but do not prove authenticity or manipulation alone.

#### F. Cross-surface network overlap

When optional follower/following pages are available, calculate sampled overlap among the highest-impact participants. Treat this as contextual and page-scoped.

#### G. Independent-response ratio

Measure the fraction of replies and quotes that add distinct wording, counterpoints, questions, or new sources. This is a text-diversity measure, not a sentiment or truth classifier.

#### H. Metric trajectory

If at least two cached detail snapshots exist, calculate change in reposts, replies, quotes, likes, and views per elapsed minute. Without two snapshots, mark velocity unavailable and do not infer a burst.

#### I. Trend alignment

Use Feature 1's trend status as context. A post that is part of a broad, diverse trend should not be called boosted solely because it has large metrics. A post with concentrated engagement inside a narrow narrative cluster can receive a higher boost score, but only when independent boost factors agree.

### 7.3 Boost score and guardrails

Initial weights:

| Factor | Maximum |
|---|---:|
| Temporal synchronization or metric velocity | 20 |
| Participant concentration and cross-surface overlap | 20 |
| Near-duplicate/templated content | 20 |
| Account diversity and automation context | 15 |
| Independent-response ratio | 10 |
| Shared URL/media and query-cluster overlap | 10 |
| Trend alignment/context | 5 |

Use an evidence cap:

- no single factor may contribute more than its listed maximum;
- no status above `mixed_boost_signals` with only one evidence family;
- no `elevated_boost_signals` without three independent factors and confidence at least 0.60;
- no boost conclusion when all participant lists are unavailable;
- large engagement volume alone cannot raise the boost status;
- high automation scores without post-specific timing/content/overlap evidence cannot raise the boost status.

Recommended status thresholds:

- `insufficient_data`: fewer than two participant surfaces or fewer than 5 valid participants;
- `low_boost_signals`: score below 35 with adequate coverage;
- `mixed_boost_signals`: score 35–64, conflicting evidence, or confidence below 0.60;
- `elevated_boost_signals`: score at least 65, three independent factors, confidence at least 0.60, and no severe coverage limitation.

## 8. Revised output contracts

Add `lib/contracts/phase5-coordination.ts` with Zod schemas. Keep the existing `coordination` feature for backward compatibility and add a separate `post_boost` feature placeholder in the next implementation migration.

### 8.1 Shared evidence item

```ts
Phase5Evidence = {
  code: string;
  category: "trend" | "content" | "timing" | "engagement" | "network" | "account" | "provider" | "coverage";
  direction: "supports_broad_trend" | "supports_coordination" | "supports_boost" | "context" | "limitation";
  strength: number; // 0–1
  title: string;
  explanation: string;
  values: Record<string, string | number | boolean | null>;
  accountIds: string[];
  tweetIds: string[];
  sourceEndpoint: string | null;
  snapshotId: string | null;
};
```

### 8.2 Narrative assessment

```ts
NarrativeTrendAssessment = {
  status: "likely_broad_trend_signals" | "mixed_evidence" | "likely_coordinated_amplification_signals" | "insufficient_data";
  broadTrendScore: number | null;
  coordinatedAmplificationScore: number | null;
  confidence: number;
  sample: {
    tweetCount: number;
    uniqueAuthorCount: number;
    sourceCounts: Record<string, number>;
    snapshotCount: number;
    trendMatches: number;
    wordingClusterCount: number;
  };
  evidence: Phase5Evidence[];
  limitations: string[];
};
```

### 8.3 Post boost assessment

```ts
PostBoostAssessment = {
  status: "low_boost_signals" | "mixed_boost_signals" | "elevated_boost_signals" | "insufficient_data";
  score: number | null;
  confidence: number;
  factorScores: {
    timing: number | null;
    concentration: number | null;
    contentTemplating: number | null;
    accountContext: number | null;
    independentResponses: number | null;
    crossSurfaceOverlap: number | null;
    trendAlignment: number | null;
  };
  observed: {
    focalMetrics: Record<string, number | null>;
    participantCounts: Record<string, number>;
    snapshotCount: number;
    velocityAvailable: boolean;
  };
  evidence: Phase5Evidence[];
  limitations: string[];
};
```

### 8.4 Graph payload

Reuse the previous graph model, adding edge provenance and source surfaces:

```ts
CoordinationGraph = {
  nodes: CoordinationNode[];
  edges: CoordinationEdge[];
  clusters: CoordinationCluster[];
  rootPostId: string;
  evidenceSurfaceCounts: Record<string, number>;
};
```

### 8.5 Top-level Phase 5 result

```ts
Phase5Result = {
  version: 2;
  inputType: "post" | "profile";
  focalPostId: string | null;
  narrative: NarrativeTrendAssessment;
  postBoost: PostBoostAssessment;
  graph: CoordinationGraph;
  coverage: {
    endpointsAttempted: string[];
    endpointsSucceeded: string[];
    endpointsFailed: string[];
    retweeterCount: number;
    replyCount: number;
    quoteCount: number;
    favoriterCount: number;
    relatedTweetCount: number;
    uniqueAuthorCount: number;
    phase4AssessmentCount: number;
    trendSnapshotCount: number;
    metricSnapshotCount: number;
  };
  source: {
    provider: "scrapebadger" | "fixture";
    cacheKeys: string[];
    creditsUsed: number;
    capturedAt: string;
    rulesetVersion: string;
  };
  limitations: string[];
};
```

For persistence, use:

- `analysis_results.feature_name = "coordination"` for the narrative assessment and graph;
- a new `analysis_results.feature_name = "post_boost"` for the post-level assessment;
- `visual_payload` containing the validated sub-result;
- compact `signals`, `evidence`, `summary`, and `limitations` fields for list views.

The implementation must update the database check constraint, `FEATURE_NAMES`, TypeScript feature-name schema, placeholder creation, repository tests, and report API shape when `post_boost` is introduced.

## 9. Revised provider orchestration

### 9.1 Default one-off post analysis

Use cached data first. On a cache miss, the default sequence is:

1. account/quota preflight when enabled;
2. focal tweet detail;
3. one retweeter page;
4. one replies page;
5. one quotes page;
6. one `Latest` advanced-search page for an extracted query;
7. optional `Top` or trend request only when the user selects “trend context” and the credit budget permits it;
8. bulk tweet/user hydration only when the returned items lack authors or required fields.

Because the current free-tier limit is five requests per minute and list endpoints are billed per returned item, the live prototype should choose an evidence profile rather than call every endpoint on every run. This is a user-visible cost choice, not an application-side universal request or item ceiling. The UI should offer an evidence depth selector:

- **Cached/basic:** no new provider requests; use existing Phase 3/4 data;
- **Standard:** detail, retweeters, replies or quotes, and one latest search;
- **Trend context:** standard plus one trend snapshot and one `Top` search if allowed;
- **Boost detail:** standard plus the missing participant surface (favoriters or quotes/replies) and, only when explicitly requested, selected account enrichment.

The user can choose depth. The server records the selected depth and never silently spends credits to add enrichment. If the caller explicitly requests more pages or items, the provider parameters pass through and the audit records the resulting credits and rate-limit state.

### 9.2 Profile input

A profile URL has no focal post. Return:

- narrative assessment: `insufficient_data` with `profile_input_requires_post`;
- post boost assessment: `insufficient_data` with the same limitation;
- Phase 4 account behavior remains available.

Do not manufacture a post boost graph from a profile's latest tweets.

### 9.3 Pagination and retries

Do not auto-follow cursors or auto-retry paid requests. Preserve the cursor in the cache key and let the caller request a second page explicitly. A 429 response must expose provider retry metadata and preserve any usable cached result.

The generic `_max_items` view is not in the current endpoint OpenAPI for the paginated Twitter paths. Use documented `count` where available. Gate `_max_items` behind the existing provider feature flag only after a separate controlled test; never rely on it in the correctness contract.

## 10. Implementation sequence

### Step 1 — Endpoint and response adapters

Extend `ScrapeBadgerClient` and `ScrapeBadgerSourceClient` with methods for replies, quotes, favoriters, similar tweets, batch tweets, batch users, mentions, followers, followings, trends, and trend-by-location. Keep latest followers/following behind an availability flag because of the OpenAPI mismatch.

Normalize each response into the shared source contracts. Preserve top-level `next_cursor`, returned item count, status, credit header, and rate-limit headers.

### Step 2 — Snapshot repository and audit linkage

Add a Phase 5 snapshot record and repository methods:

- `getFreshPhase5Snapshot(cacheKey)`;
- `putPhase5Snapshot(record)`;
- `listPhase5Snapshots(focalPostId, limit)`;
- `recordPhase5EndpointCoverage(snapshotId, auditIds)`.

Snapshots must be immutable and keyed by the complete parameter set. Repeated analysis over the same snapshot must make zero provider calls.

### Step 3 — Candidate sample and graph assembly

Create provider-independent modules under `lib/analysis/phase5/`:

- `candidate-sample.ts`;
- `dedupe.ts`;
- `normalize-query.ts`;
- `text-similarity.ts`;
- `url-media-similarity.ts`;
- `time-similarity.ts`;
- `engagement-surfaces.ts`;
- `network-overlap.ts`;
- `graph.ts`;
- `clusters.ts`.

Ensure deterministic ordering by provider ID and tweet ID so cached reruns produce stable JSON.

### Step 4 — Narrative trend analyzer

Implement `analyzeNarrativeTrend()` with independent broad-trend and coordination scores, confidence, evidence ledger, status rules, and limitations. It must accept normalized snapshots and optional Phase 4 assessments without importing provider code.

### Step 5 — Post boost analyzer

Implement `analyzePostBoost()` with the factor scores, evidence caps, metric-snapshot comparison, overlap analysis, and minimum-coverage rules. It must explicitly mark velocity unavailable when fewer than two metric snapshots exist.

### Step 6 — Persistence and feature contracts

Add the Phase 5 Zod schemas. Add `post_boost` to the shared feature-name schema and database constraint. Add idempotent `updateAnalysisResult()` support for both `coordination` and `post_boost`. Keep result version and ruleset configuration in the report snapshot.

### Step 7 — Report orchestration

After post ingestion, run the selected evidence depth. Write the immutable snapshot, run both analyzers, persist both result rows, and update the report's coverage and credit totals. A partial provider response must produce partial evidence and limitations rather than fail the entire report.

### Step 8 — API response

Extend `GET /api/reports/[reportId]` to include:

- narrative status and two scores;
- post boost status and factor scores;
- graph nodes, edges, and clusters;
- endpoint coverage, source cache keys, credits, snapshots, and limitations.

If a recompute route is added, use `POST /api/reports/[reportId]/phase5` with an evidence-depth body. It must only read the session-owned report and cached source data unless the caller explicitly requests a fresh provider fetch.

### Step 9 — Development inspection view

Expose a JSON-safe fixture response and a compact debug panel showing the evidence ledger. The animated graph, red participant styling, timeline animation, and final responsive layout remain Phase 9 work.

## 11. Test plan

All automated tests use fixtures, mocks, and fake repositories. No test may call ScrapeBadger.

### 11.1 Endpoint adapter tests

| ID | Setup | Expected result |
|---|---|---|
| E-01 | Replies response with `data` and `next_cursor` | Tweets normalize; cursor and credits are retained |
| E-02 | Quotes response with incomplete author | Valid tweet remains; missing author becomes a limitation |
| E-03 | Favoriters response | Users normalize and surface is labeled `favoriters` |
| E-04 | Similar endpoint response | Candidates are marked discovery-only until rehydrated |
| E-05 | Batch tweets/users | One request hydrates multiple records; IDs remain linked |
| E-06 | Mentions response with count/cursor | Mention tweets normalize and query parameters enter the cache key |
| E-07 | Global and local trends | Trend text/rank/scope/capture time normalize |
| E-08 | Followers/followings response | Sampled network sets normalize with page-scoped limitation |
| E-09 | Latest followers/following absent from OpenAPI | Feature flag leaves methods unavailable without breaking the run |
| E-10 | 401/402/403/404/429/5xx/malformed JSON | Safe error code, retry metadata, and no positive evidence from failure |

### 11.2 Narrative trend tests

| ID | Synthetic setup | Expected result |
|---|---|---|
| N-01 | 12 tweets, 10 authors, varied wording, two snapshots, global trend match | Likely broad-trend signals with high coverage |
| N-02 | 12 tweets from 3 accounts, near-identical text, 10-minute burst, no trend match | Likely coordinated-amplification signals |
| N-03 | Both broad diversity and one copied subcluster | Mixed evidence with both score families visible |
| N-04 | High retweet count but only structural retweeter data | Insufficient or low signals; no coordination conclusion |
| N-05 | Same phrase only in a single query formulation | Query-fragility limitation; not a broad trend conclusion |
| N-06 | Trend appears in one snapshot only | Trend presence is context; persistence remains unavailable |
| N-07 | `Top` results differ from `Latest` | Search-mode inconsistency is recorded, not treated as manipulation |
| N-08 | Common hashtag only | No strong content coordination signal |
| N-09 | High Phase 4 automation context without text/time/asset similarity | No elevated coordination status |
| N-10 | Missing timestamps | Timing omitted; confidence reduced |
| N-11 | Fewer than 8 tweets or 4 authors | `insufficient_data` |
| N-12 | Duplicate order or repeated source membership | Stable deterministic sample and scores |

### 11.3 Post boost tests

| ID | Synthetic setup | Expected result |
|---|---|---|
| B-01 | Broad replies, quotes, and retweeters with varied wording | Low boost signals |
| B-02 | Three surfaces dominated by the same small account set, copied text, close timestamps | Elevated boost signals allowed |
| B-03 | Large metrics but no participant lists | Insufficient data |
| B-04 | One page of retweeters only | No timing/velocity conclusion; mixed or insufficient |
| B-05 | Two focal-post metric snapshots | Velocity factor becomes available with elapsed time |
| B-06 | One metric snapshot | Velocity explicitly unavailable |
| B-07 | High automation scores only | No elevated boost status |
| B-08 | Shared URL but independent commentary | Shared asset is context; not enough alone |
| B-09 | Favoriter/retweeter overlap without content or timing evidence | Mixed at most |
| B-10 | Three independent factors but confidence below 0.60 | Cannot become elevated |
| B-11 | Account age/verification changes | No direct boost signal |
| B-12 | Sampled follower overlap | Page-scoped network context and limitation |

### 11.4 Cache, credit, route, and persistence tests

| ID | Setup | Expected result |
|---|---|---|
| P-01 | Fresh Phase 5 run over cached Phase 3 data | Zero ScrapeBadger calls and zero new credits |
| P-02 | Same snapshot analyzed twice | Same scores and one updated result per feature |
| P-03 | Standard depth | Only selected endpoints are called and audited |
| P-04 | Trend context depth | Trend scope, query type, and credits appear in the audit |
| P-05 | Profile input | Both Phase 5 results are insufficient without paid graph calls |
| P-06 | Provider partial failure | Remaining surfaces are analyzed; limitation is visible |
| P-07 | Session does not own report | API returns 404 and no evidence payload |
| P-08 | Missing `X-Credits-Used` | Credit field remains nullable/unknown; no invented value |
| P-09 | Cache key differs only by `Top` versus `Latest` | Separate snapshots and results |
| P-10 | Malformed output contract | Invalid result is rejected and not persisted |

### 11.5 Manual regression matrix

Use saved fixtures for all repeated development runs. For one deliberate live check, use an already cached public post and choose one evidence depth. Record:

- starting and ending ScrapeBadger balance;
- endpoint request count and 5-minute rate-limit state;
- exact `X-Credits-Used` headers;
- sample counts and missing fields;
- broad-trend and coordination scores;
- post boost factor coverage;
- rerun credit delta from cache.

Do not perform the full endpoint matrix in a free-tier window. The endpoint adapters can be tested with sanitized fixtures and mock responses.

## 12. Cost and rate-limit plan

The revised feature is more capable but must remain budget-aware without introducing a hidden application-side ScrapeBadger ceiling:

### Basic cached mode

Expected new provider credits: `0`.

Use Phase 3 source cache, Phase 4 account cache, and any existing Phase 5 snapshots.

### Standard live mode

Expected call categories: focal detail, retweeters, replies or quotes, and one `Latest` search. Actual credits depend on returned item counts and the provider response headers.

### Trend context mode

Adds one trend snapshot and optionally one `Top` search. This should be opt-in because it can exceed the five-requests-per-minute free-tier limit when combined with a cold cache.

### Boost detail mode

Adds the missing participant surface or selected account hydration. Favoriters and network pages should be explicitly requested because they can return many items and are not necessary for every demo.

Never promise a fixed credit number. Show estimated call categories before execution, then show authoritative actual credits after execution. Cache every successful response. Do not auto-retry or auto-paginate paid calls. Caller-selected `count`, `cursor`, and other documented parameters remain intact; provider balance and rate limits are the safety boundary.

## 13. Failure and uncertainty handling

- If replies fail, continue with quotes/search and mark `replies_unavailable`.
- If quotes fail, continue with replies/search and mark `quotes_unavailable`.
- If retweeters fail, do not infer a lack of amplification; mark the graph incomplete.
- If trends fail, the narrative feature can still run but must mark trend-list evidence unavailable.
- If only one snapshot exists, do not claim persistence, velocity, or a trend curve.
- If the provider returns algorithmically ranked `Top` results, label them as ranking-biased context.
- If a list endpoint returns only a page, label all diversity and overlap values as sampled.
- If the focal post detail fails, both Phase 5 features are unavailable; do not use search results to fabricate the focal post.
- If Supabase is unavailable but local cache is valid, return the computed result and mark persistence degraded.
- If a schema validation fails, reject the result and keep the previous valid cached analysis.

No missing endpoint, failed provider call, or empty participant list may be converted into positive coordination or boost evidence.

## 14. Acceptance criteria

Phase 5 revised scope is complete when:

1. The system distinguishes a broad-trend evidence score from a coordinated-amplification evidence score.
2. The system produces a separate post-boost assessment with factor-level explanations.
3. Both features use the normalized endpoint coverage and preserve source provenance.
4. Global and optional local trend snapshots are supported without claiming historical growth from one snapshot.
5. Replies, quotes, retweeters, search, and focal metrics can be analyzed independently when other surfaces fail.
6. Favoriters, similar tweets, mentions, batch hydration, and selected network pages are supported as optional enrichment.
7. `latest_followers` and `latest_following` are not required until their OpenAPI availability is confirmed.
8. Broad-trend status requires author/source diversity and adequate sample coverage.
9. Elevated coordination requires at least three non-author accounts, two independent coordination categories, and confidence at least 0.55.
10. Elevated boost requires at least three independent post-specific factors and confidence at least 0.60.
11. Large engagement numbers, account age, verification, or automation scores alone never produce an elevated result.
12. Missing retweet timestamps are never invented.
13. Repeated analysis of cached snapshots makes zero new provider calls and no additional credits.
14. The report API exposes both assessments, graph data, evidence, coverage, cache keys, and limitations.
15. All automated tests pass with zero live ScrapeBadger calls.
16. The implementation stores a versioned ruleset and immutable source snapshot so results remain interpretable after tuning.

## 15. Suggested implementation deliverables

- `lib/contracts/phase5-coordination.ts`
- `lib/analysis/phase5/candidate-sample.ts`
- `lib/analysis/phase5/narrative-trend.ts`
- `lib/analysis/phase5/post-boost.ts`
- `lib/analysis/phase5/graph.ts`
- `lib/analysis/phase5/similarity.ts`
- `lib/analysis/phase5/engagement-surfaces.ts`
- `lib/repositories/phase5-snapshots.ts`
- ScrapeBadger client/source adapter methods for selected endpoints
- Supabase migration adding `post_boost` and Phase 5 snapshot/audit linkage
- Report API response changes
- Fixture files for replies, quotes, favoriters, similar tweets, trends, batch hydration, and partial failures
- Contract, adapter, analysis, route, cache, and cost-audit tests
- Revised `docs/phase-5-results.md` after implementation

