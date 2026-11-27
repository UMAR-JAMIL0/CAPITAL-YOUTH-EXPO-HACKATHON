# Phase 5 — Coordinated Amplification Detection (Superseded)

> This document is retained as the original graph-only plan. The active plan is [Phase 5 — Narrative Trend Authenticity, Coordinated Amplification, and Post Boost Assessment](phase-5-narrative-trend-and-post-boost.md), which adds actual-trend comparison, endpoint coverage, immutable snapshots, and a separate coordinated post-boost assessment.

Status: Planned
Baseline estimate: 5–7 focused hours for the solo prototype, plus 1 hour contingency
Depends on: Phase 2 contracts and persistence, Phase 3 normalized post ingestion, Phase 4 account-behavior assessments
Primary output: explainable coordination-likelihood result and UI-ready author/reposter graph

## 1. Purpose

Phase 5 identifies observable patterns that may indicate coordinated amplification around one public X post. It builds a graph from the post author, returned reposting accounts, and authors of related posts. It then compares timing, text, URLs, media, and Phase 4 automation-likelihood context.

The result is a likelihood assessment about the observed sample. It must never state that accounts are definitely coordinated, malicious, propagandists, or controlled by one actor. A shared target post is a graph relationship; by itself it is not evidence of coordination.

The implementation must produce enough evidence for a reviewer to understand why a cluster was highlighted:

- which accounts were included and why;
- which account pairs were connected;
- which independent signals created each edge;
- how much of the available sample was actually observed;
- which provider calls, cache entries, and credits support the result;
- what the algorithm could not observe.

## 2. Scope

### In scope

- Post-input reports with one focal post.
- The focal post author as the root graph node.
- Retweeters returned by the ScrapeBadger retweeter endpoint.
- Authors of normalized related tweets when available.
- Exact and near-duplicate text comparisons.
- Shared expanded URL and media-key comparisons.
- Timestamp proximity when timestamps are present.
- Repeated phrase and hashtag comparisons as weak context.
- Phase 4 automation-likelihood scores as supporting context.
- Deterministic pair edges, clusters, aggregate score, confidence, and limitations.
- A validated graph payload suitable for the later animated UI.
- Reuse of Phase 3 source cache and Phase 4 account-analysis cache.

### Out of scope

- Definitive coordination, bot, propaganda, or intent labels.
- Private data, IP addresses, device fingerprints, deleted posts, or platform-internal moderation signals.
- Follower/following graph crawls.
- Cross-platform identity matching.
- Background monitoring or stream processing.
- Automatic account reporting or moderation.
- Full historical reconstruction beyond the data returned by the selected ScrapeBadger pages.
- Training a machine-learning model.
- A polished animated graph interaction; Phase 9 owns the final presentation. Phase 5 supplies the graph data and a basic API response.

## 3. Provider and data assumptions

Phase 5 should normally make **zero additional ScrapeBadger requests** when a Phase 3 normalized post result is available. This keeps the feature cheap and makes cached reruns deterministic.

The existing verified provider operations are:

| Operation | ScrapeBadger path | Phase 5 use | Billing evidence |
|---|---|---|---|
| Post detail | `GET /v1/twitter/tweets/tweet/{tweet_id}` | Focal post and author | `X-Credits-Used` saved by Phase 3 |
| Retweeters | `GET /v1/twitter/tweets/tweet/{tweet_id}/retweeters` | Root-to-amplifier membership edges | `1 + returned items` is the documented estimate; header is authoritative |
| Related search | `GET /v1/twitter/tweets/advanced_search` | Related authors, text, URLs, and timestamps | `1 + returned items` is the documented estimate; header is authoritative |

The current normalized contracts expose retweeter account metadata but do not guarantee a retweet timestamp. The analyzer must therefore label retweeter membership as structural context and must not invent a retweet time. Timing signals can only use `createdAt` from normalized tweets.

No application-side request or item ceiling should be added to this phase. Caller-supplied cursor, count, and `_max_items` values must remain visible in the cache key and request audit. Provider rate limits, credit availability, malformed responses, and errors remain visible as coverage limitations. Automated tests use fixtures and mocks, so they make zero paid calls.

If a cache miss requires fresh ingestion, the actual `X-Credits-Used` response headers remain authoritative. The phase must record the source cache key, request parameters, HTTP status, returned item count, credits, and rate-limit headers through the existing audit path.

## 4. Input eligibility and coverage

### Post input

Run the coordination analyzer when the report contains a normalized post result. Build the candidate set as follows:

1. Add the focal author with role `author`.
2. Add each retweeter with role `retweeter`, deduplicated by provider account ID.
3. Add each related-tweet author with role `related`, preserving the strongest role if an account appears in more than one source. Use the priority `author > retweeter > related`.
4. Attach the related tweet IDs to each related author so evidence can cite the exact posts.
5. Attach Phase 4 assessments by provider account ID when available. Missing assessments are a limitation, not positive coordination evidence.

The focal author alone is not enough for coordination analysis. The result should be `insufficient_data` when fewer than three unique non-author accounts are available or when no comparable pair evidence can be computed.

### Profile input

A profile submission has no focal post and no retweeter membership graph. Phase 5 must persist an explicit `unavailable` result with `profile_input_requires_post` rather than treating the profile's latest tweets as a campaign graph. Phase 4 remains the profile-level behavior feature.

### Coverage fields

Record these values in the result and report coverage:

- focal post present;
- author present;
- retweeter list present and count;
- related tweet list present and count;
- unique accounts and unique non-author accounts;
- accounts with timestamps;
- comparable tweet pairs;
- accounts with Phase 4 assessments;
- number of computed pair edges;
- number of clusters.

## 5. Output contract

Create `lib/contracts/coordination.ts` and validate every result with Zod before persistence.

Suggested contract:

```ts
CoordinationStatus =
  | "low_signals"
  | "mixed_signals"
  | "elevated_coordination_signals"
  | "insufficient_data";

CoordinationSignal = {
  code: string;
  category: "content" | "timing" | "url_media" | "network" | "automation_context" | "coverage";
  direction: "raises" | "lowers" | "context";
  strength: number; // 0–1
  title: string;
  explanation: string;
  evidence: {
    accountIds?: string[];
    tweetIds?: string[];
    values?: Record<string, string | number | boolean | null>;
  };
};

CoordinationNode = {
  id: string;
  providerAccountId: string;
  username: string;
  displayName: string;
  role: "author" | "retweeter" | "related";
  profileImageUrl: string | null;
  automationScore: number | null;
  automationLabel: string | null;
  relatedTweetIds: string[];
};

CoordinationEdge = {
  id: string;
  sourceAccountId: string;
  targetAccountId: string;
  relation: "amplifies" | "similar_content" | "shared_url" | "shared_media" | "temporal_similarity";
  score: number; // 0–100
  signals: CoordinationSignal[];
  evidenceTweetIds: string[];
};

CoordinationCluster = {
  id: string;
  memberAccountIds: string[];
  edgeIds: string[];
  score: number; // 0–100
  density: number; // 0–1
  signals: CoordinationSignal[];
  summary: string;
};

CoordinationResult = {
  version: 1;
  inputType: "post" | "profile";
  focalPostId: string | null;
  status: CoordinationStatus;
  score: number | null;
  confidence: number;
  nodes: CoordinationNode[];
  edges: CoordinationEdge[];
  clusters: CoordinationCluster[];
  coverage: {
    retweeters: number;
    relatedTweets: number;
    uniqueAccounts: number;
    nonAuthorAccounts: number;
    accountsWithTimestamps: number;
    comparablePairs: number;
    scoredEdges: number;
    phase4Assessments: number;
  };
  aggregate: {
    largestClusterSize: number;
    largestClusterDensity: number | null;
    highAutomationAccountCount: number;
    highAutomationRatio: number | null;
    summary: string;
  };
  limitations: string[];
};
```

The existing `analysis_results` row for `feature_name = "coordination"` stores:

- `status = completed` when a valid result has enough evidence;
- `status = unavailable` for profile input or no eligible graph;
- `status = failed` only for an internal contract or persistence failure;
- `score` as the aggregate coordination score, or `null` for insufficient data;
- `confidence` as a value from 0 to 1;
- `visual_payload` as the validated `CoordinationResult`;
- `signals`, `summary`, and `limitations` as compact, user-facing fields.

## 6. Normalization and evidence rules

### Text normalization

Reuse the Phase 4 text normalization utilities where possible. For coordination comparisons:

- lowercase text;
- decode HTML entities;
- normalize whitespace;
- remove or canonicalize URLs, mentions, and tracking query parameters;
- normalize repeated punctuation;
- preserve meaningful hashtags as tokens;
- reject text shorter than 20 non-space characters for near-duplicate scoring unless it is an exact match with a longer source;
- retain the original text and tweet IDs for evidence display.

Do not call two posts coordinated because they share only a common hashtag, a short greeting, a news headline, or a platform-generated URL.

### URL and media normalization

- Compare expanded URLs after removing known tracking parameters such as `utm_*`.
- Treat URL hosts and paths as evidence fields so the UI can explain the match.
- Compare normalized media keys when available.
- Fall back to canonical media URLs only when media keys are absent.
- Do not claim image reuse or image identity; that belongs to Phase 8.

### Time normalization

- Parse all valid timestamps as ISO UTC.
- Use a configurable default close-time window of 30 minutes for a strong timing signal and 2 hours for a weak timing signal.
- Compute timing only for tweet pairs with valid timestamps.
- Record the exact time difference in minutes.
- Never infer a retweet timestamp from the time the retweeter endpoint was fetched.

## 7. Pair signal design

Each pair is compared once. Self-pairs are excluded. Signals are independent evidence categories; repeated observations of the same category must not inflate the score without bound.

### Structural amplification edge

Connect the focal author to each returned retweeter using relation `amplifies`. This edge explains graph membership and is shown even when it has no coordination score. It receives no positive coordination weight by itself.

### Near-duplicate text

Compute token Jaccard similarity and a character similarity for eligible text. Use the stronger result only when both posts meet the minimum length. Suggested defaults:

- exact normalized text: strength `1.0`;
- token similarity at least `0.85`: strength `0.9`;
- token similarity `0.70–0.84`: strength `0.6`;
- below `0.70`: no near-duplicate signal.

Record the normalized comparison, similarity value, and tweet IDs. Do not expose private or discarded raw fields.

### Shared URL or media

Use one signal per shared canonical URL and one per shared media key. A shared URL/media match is stronger when the posts also have different surrounding text, because it identifies a common asset without claiming identical authorship.

### Temporal similarity

For related tweets with valid timestamps, assign:

- strong timing evidence at 30 minutes or less;
- moderate timing evidence from 31 to 120 minutes;
- no timing evidence beyond 120 minutes.

Timing alone is never sufficient for elevated coordination status. The result must retain the observed pair times and difference.

### Repeated phrase and hashtag context

Use repeated multi-token phrases or uncommon hashtag combinations as weak context. Common hashtags are ignored through a stop-list and frequency threshold within the observed sample.

### Phase 4 automation context

Use high automation-likelihood assessments as supporting context only. The initial configurable rule is:

```text
highAutomationCount >= 3
AND highAutomationCount / analyzedNonAuthorAccounts >= 0.20
```

This rule can increase confidence in an already supported coordination cluster. It cannot create a coordination cluster without content, URL/media, or timing evidence.

## 8. Scoring and cluster rules

Keep the rules deterministic, versioned, and configurable in a server-side constant. Persist the configuration version in `configSnapshot` so a future tuning change does not make old reports uninterpretable.

### Pair score

Use the following initial weights, which sum to 100:

| Evidence category | Maximum contribution |
|---|---:|
| Near-duplicate text | 30 |
| Shared URL or media | 25 |
| Close timestamps | 20 |
| Repeated phrase/hashtag context | 10 |
| Phase 4 automation context | 15 |

The pair score is the capped sum of the strongest signal in each category. A structural `amplifies` edge has no score unless another category is present.

### Graph construction

1. Create a node for every unique account.
2. Create structural author-to-retweeter edges.
3. Compare eligible related-tweet authors pairwise.
4. Add a scored edge only when the pair score is at least 30 or when it has at least two independent evidence categories.
5. Keep all evidence on the edge, including the values that did not cross a threshold when they explain a near miss.

### Clustering

Use deterministic union-find or connected components over scored edges. A cluster must contain at least three non-author accounts to be highlighted as a coordination cluster. Pair edges involving the focal author may explain the graph but cannot make a two-account cluster appear coordinated.

For each cluster:

```text
density = observed_internal_edges / possible_internal_edges
meanEdge = mean(scored internal edge scores)
clusterScore = min(100, round(0.70 * meanEdge + 30 * density))
```

Record the member count, density, edge IDs, strongest signals, and a plain-language summary.

### Aggregate status

Use the largest qualifying cluster and the available coverage:

- `insufficient_data`: fewer than three non-author accounts, fewer than two comparable pairs, or no scored edge;
- `low_signals`: adequate sample with no qualifying cluster and score below 30;
- `mixed_signals`: a partial or small cluster, or score from 30 to 59;
- `elevated_coordination_signals`: a cluster of at least three non-author accounts, at least two independent evidence categories, cluster score at least 60, and confidence at least 0.55.

The aggregate score is the largest qualifying cluster score. Do not sum every edge in a large graph, because a large active audience would otherwise look coordinated by volume alone.

### Confidence

Start confidence from coverage and increase it only for independent evidence:

- enough non-author accounts and comparable pairs;
- valid timestamps for the timing portion;
- multiple related tweets with authors;
- independent text plus URL/media or timing evidence;
- Phase 4 assessments available for a meaningful fraction of the cluster.

Reduce confidence for missing timestamps, missing related tweets, provider partial failures, one-page samples, or accounts with no normalized author metadata. Confidence below `0.55` must prevent `elevated_coordination_signals`.

## 9. Implementation sequence

### Step 1 — Freeze the contract and configuration

Add the Zod schemas and TypeScript types in `lib/contracts/coordination.ts`. Add a versioned configuration object containing similarity thresholds, timing windows, minimum cluster size, score weights, and the high-automation context rule. Add contract tests for valid, insufficient, and malformed payloads.

### Step 2 — Build provider-independent comparison utilities

Add pure modules under `lib/analysis/coordination/`:

- `normalize-text.ts` adapter or shared utility;
- `normalize-url.ts`;
- `similarity.ts`;
- `time-windows.ts`;
- `pair-signals.ts`;
- `graph.ts`;
- `cluster.ts`;
- `score.ts`;
- `analyze.ts`;
- `index.ts`.

These modules must accept normalized contracts and never import ScrapeBadger, Supabase, Next.js, or environment variables.

### Step 3 — Assemble the candidate graph

Create a service such as `lib/analysis/coordination/run-coordination-check.ts`. It should:

1. accept a normalized post result and optional Phase 4 assessments;
2. deduplicate accounts and preserve source roles;
3. create structural amplification edges;
4. compare related tweet authors;
5. calculate pair signals, clusters, aggregate score, confidence, and limitations;
6. validate the complete result with `coordinationResultSchema`;
7. return a result without performing persistence.

### Step 4 — Integrate report persistence

Extend the report repository with an idempotent `updateAnalysisResult` method. It should update the existing `coordination` placeholder and preserve `started_at`, `completed_at`, score, confidence, visual payload, and limitations.

Persist account rows or update them with the Phase 4 account repository path. The coordination payload remains the source of truth for graph edges and clusters in this prototype; a separate edge table is unnecessary until history queries or large graph volumes require it.

Store the ruleset version and source/cache keys in the report configuration snapshot. Never store API keys or authorization headers.

### Step 5 — Integrate the analysis flow

After a post ingestion result is available, call the coordination service and persist the result. A cached normalized result must be sufficient to rerun the analysis without a provider request.

For profile reports, write a validated unavailable result with the `profile_input_requires_post` limitation. Do not issue an extra search call just to manufacture a coordination graph.

Make the operation idempotent: rerunning the same report with the same normalized input and ruleset version replaces the existing coordination result rather than inserting duplicate rows.

### Step 6 — Expose the result to the client

Extend `GET /api/reports/[reportId]` to include:

- the coordination analysis result;
- graph nodes and edges;
- cluster summaries;
- score, status, confidence, coverage, and limitations;
- source cache and credit metadata.

If a separate recompute route is needed for the UI, use `POST /api/reports/[reportId]/coordination`, scoped to the existing session cookie. It must read the cached normalized source result and must not silently fetch additional pages.

### Step 7 — Add a minimal inspection view

Phase 5 should expose a JSON-safe graph payload and a simple development view or fixture inspection response. The final animated graph, red-node styling, hover cards, keyboard navigation, and responsive layout remain Phase 9 work.

## 10. Test plan

All automated tests use fixtures, fake repositories, and mocked providers. They must make zero live ScrapeBadger calls.

### Contract and normalization tests

| ID | Setup | Expected result |
|---|---|---|
| C-01 | Valid post with author, retweeters, and related tweets | Contract validates; all nodes and roles are present |
| C-02 | Same account appears as author, retweeter, and related author | One node remains with role `author` |
| C-03 | URLs differ only by tracking parameters | One shared URL signal is produced |
| C-04 | Media keys match but surrounding text differs | Shared-media signal is produced with media evidence |
| C-05 | Missing or malformed timestamps | Timing signal is omitted and limitation is recorded |
| C-06 | Short common phrase or common hashtag only | No near-duplicate coordination signal |
| C-07 | Profile input | Valid `unavailable` result with `profile_input_requires_post` |
| C-08 | Malformed normalized payload | Safe validation failure; invalid result is not persisted |

### Pair and graph tests

| ID | Setup | Expected result |
|---|---|---|
| G-01 | Three accounts post near-identical text within 10 minutes | One three-member cluster with text and timing evidence |
| G-02 | Three accounts share a URL across a two-hour window with varied text | Shared URL cluster is present; timing is weak or absent |
| G-03 | Same focal post has 20 unrelated retweeters | Structural edges exist; no coordination cluster from membership alone |
| G-04 | Two accounts have identical text | Pair edge may exist, but no highlighted cluster below three members |
| G-05 | Three accounts share a common hashtag only | No elevated coordination result |
| G-06 | One large organic discussion has varied text and irregular timing | Low or mixed status, never elevated solely due to volume |
| G-07 | High Phase 4 automation scores but no content, URL, media, or timing similarity | Automation context is recorded; no coordination cluster is created |
| G-08 | Provider returns only one page and no timestamps | Confidence is reduced and limitation is visible |
| G-09 | Disconnected pairs with no shared component of three | No qualifying cluster |
| G-10 | Duplicate input order | Output node, edge, and cluster ordering is stable |

### Scoring and guard tests

| ID | Setup | Expected result |
|---|---|---|
| S-01 | Cluster score exactly 60 but confidence below 0.55 | Status remains mixed or insufficient |
| S-02 | Cluster has one evidence category only | Cannot become elevated |
| S-03 | Three-member cluster with two independent categories and score at least 60 | Elevated status is allowed |
| S-04 | Account age, verification, or follower count changes | No direct coordination signal is generated |
| S-05 | More accounts are added without stronger pair evidence | Score does not rise solely because of audience size |
| S-06 | Missing Phase 4 assessments | Result remains valid with lower coverage/confidence |
| S-07 | `X-Credits-Used` is null | Result remains valid; credit metadata is nullable and no estimate replaces the header |

### Route and persistence tests

| ID | Setup | Expected result |
|---|---|---|
| R-01 | Cached normalized post | Coordination analysis runs with zero provider calls |
| R-02 | Same report analyzed twice | One coordination row is updated, not duplicated |
| R-03 | Profile report | `unavailable` result is returned without a paid coordination request |
| R-04 | Repository update failure | Result is marked failed and error is sanitized for the client |
| R-05 | Session does not own report | API returns 404 without exposing graph data |
| R-06 | Report has partial retweeter/search coverage | Analysis returns partial limitations, not a false complete result |
| R-07 | Cached rerun | Source cache and audit metadata are reused; credits do not increase |

### Live regression procedure

Use one already cached public post first. Confirm that the Phase 5 run records zero new ScrapeBadger credits. If a fresh live run is intentionally performed, make one controlled run, save the response headers and cache entry, and do not add automatic retries or pagination. Compare:

- provider credits before and after;
- returned retweeter and related-tweet counts;
- computed nodes, edges, and clusters;
- limitations caused by missing retweet timestamps;
- rerun behavior from local cache.

## 11. Cost, cache, and audit behavior

The coordination analyzer itself is computational and should cost zero provider credits when its normalized input is cached. Its cache key must include:

- canonical focal post ID;
- normalized source cache key;
- retweeter cursor and caller item parameters;
- related-search cursor, query type, and count;
- coordination ruleset version;
- Phase 4 assessment version when used.

Store the following with the result:

- source cache key;
- analysis ruleset version;
- source provider;
- fetched-at and analyzed-at times;
- source coverage;
- request audit IDs or compact audit records;
- total provider credits used by the source fetch;
- result score and confidence.

Do not commit live JSON payloads or secrets. Keep `data/account-cache/*.json` ignored as in Phase 4. Fixture data belongs in `fixtures/` and must be sanitized.

## 12. Failure handling

Map provider and persistence failures to explicit user-facing states:

- no retweeter data: continue with related tweets and mark `retweeters_unavailable`;
- no related tweets: continue with structural graph and mark `related_tweets_unavailable`;
- no timestamps: omit timing evidence and lower confidence;
- malformed account or tweet: skip the invalid item, count it in limitations, and preserve valid items;
- 401/402/403: return partial or unavailable with sanitized provider code;
- 404: mark the focal post unavailable;
- 429 or timeout: return partial data already cached and include retry metadata;
- Supabase unavailable: return the local analysis result if local cache is available, while recording persistence failure for server logs;
- invalid contract: do not persist the invalid result.

No failure path may convert missing evidence into a positive coordination signal.

## 13. Acceptance criteria

Phase 5 is complete when:

1. A post report produces a validated coordination result from normalized cached input.
2. A profile report returns an explicit unavailable state without fabricating a graph.
3. The result contains nodes, structural edges, scored evidence edges, clusters, score, confidence, coverage, and limitations.
4. Elevated coordination signals require at least three non-author accounts, two independent evidence categories, a score of at least 60, and confidence of at least 0.55.
5. Shared retweeter membership alone never produces an elevated result.
6. Missing retweet timestamps are never invented.
7. Phase 4 automation scores are supporting context only.
8. Repeated analysis from cache makes zero new ScrapeBadger calls and credits remain unchanged.
9. Provider credit and rate-limit metadata remain visible and auditable.
10. All automated tests pass with zero live provider calls.
11. The report API exposes a stable graph payload ready for Phase 9 UI work.
12. No output uses definitive bot, human, malicious, propaganda, or coordinated-actor language.

## 14. Decisions to confirm before implementation

The following defaults are recommended for the prototype but should be confirmed before coding:

1. **Eligibility:** run Phase 5 only for post URLs; show profile submissions as unavailable.
2. **Minimum cluster:** require three non-author accounts before showing a highlighted cluster.
3. **Timing window:** use 30 minutes for strong evidence and 2 hours for weak evidence.
4. **Shared target:** treat the fact that several accounts retweeted one post as graph context, not coordination evidence.
5. **Persistence:** keep nodes, edges, and clusters inside the existing `analysis_results.visual_payload` JSONB until a history query requires dedicated graph tables.
6. **Scoring:** use the versioned weights and thresholds in this document, then tune only against a separately reviewed fixture set.

