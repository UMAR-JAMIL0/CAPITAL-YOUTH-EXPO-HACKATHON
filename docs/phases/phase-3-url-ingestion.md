# Phase 3 — URL Parsing and Low-Volume ScrapeBadger Ingestion

Status: Implemented
Baseline estimate: 4 focused hours plus 1 hour contingency
Owner: Solo developer
Depends on: Phase 2 foundation implemented; contracts, Supabase admin client, session helper, report repository, and migration 0001 exist
Paid ScrapeBadger calls in automated tests: 0
Application-side ScrapeBadger request/item caps: none; caller/provider controls parameters
Primary outputs: URL parser, normalized ScrapeBadger source adapter, persistent source cache, post/profile orchestration route, partial-data handling, and fixture-based tests

## 0. Current Phase 2 integration baseline

Implement against the files that now exist:

- `lib/contracts/source.ts` owns Zod schemas for normalized source data.
- `lib/contracts/reports.ts` owns report input/status types and maps database rows to camelCase at the repository boundary.
- `lib/contracts/analysis.ts` owns the six feature names and result statuses.
- `lib/server/env.ts` is the only environment access boundary.
- `lib/server/session.ts` resolves the HttpOnly `analysis_session_id` cookie.
- `lib/server/supabase-admin.ts` provides the server-only Supabase client.
- `lib/repositories/reports.ts` creates reports, six feature placeholders, session-scoped reads, and scoped events.
- `lib/scrapebadger.ts` is the low-level provider client.
- `lib/scrapebadger-safe.ts` provides in-memory cache and paid-call budget protection for tests and small jobs.

Phase 3 must not bypass these boundaries. Add the persistent source cache beside the report repository; do not put source-cache rows inside `analysis_reports` JSONB.

Important normalization rule: ScrapeBadger fixtures contain empty strings for some profile URLs and banners. Convert empty strings to `null` before parsing `normalizedMediaSchema` or `normalizedAccountSchema`; do not loosen the shared Phase 2 schemas just to accept provider noise.

Important URL rule: the existing `parseXUrl` helper in `lib/scrapebadger.ts` is a provider helper and is not sufficient as the public request validator. Create a stricter `lib/ingestion/url.ts` parser for request validation, length limits, reserved-route rejection, credentials rejection, and canonicalization.

## 1. Purpose

Phase 3 connects the application to the first real user workflow. A user submits one X/Twitter post or profile URL, the server validates and canonicalizes it, obtains the minimum required data from ScrapeBadger, normalizes the provider response into Phase 2 contracts, caches the normalized result, and creates a session-scoped report shell.

This phase does not calculate bot likelihood, coordination scores, claim truth, narrative clusters, deepfake scores, or image-reuse scores. It only supplies reliable normalized input to later phases.

Phase 3 is complete when the application can:

1. Accept valid x.com, twitter.com, and www post/profile URLs.
2. Reject unsupported hosts, malformed URLs, unsupported routes, and oversized input.
3. Resolve a post with tweet detail, retweeter, and optional advanced-search calls using caller-supplied provider parameters.
4. Resolve a profile with user-profile and latest-tweets calls using caller-supplied provider parameters.
5. Use Phase 1 fixtures without network access.
6. Cache normalized results so repeated analyses do not repeat paid calls.
7. Preserve caller-supplied pagination and item/count parameters without imposing an application-side paid-call or item-count ceiling.
8. Return explicit coverage, provider metadata, and limitations.
9. Preserve partial results when optional calls fail.
10. Never expose ScrapeBadger or Supabase service credentials to the browser.

## 2. Fixed ingestion policy

### Provider

Use the server-side ScrapeBadger client and safe wrapper from Phase 1. Do not call the official X API directly and do not scrape X pages in this phase.

Before wiring live mode, add a `createScrapeBadgerSource()` factory that reads `getServerEnv()` and returns an adapter with the same methods used by fixture mode. Tests inject a fake source; they do not set a real provider key or call the network.

### Post request sequence

1. Parse the tweet ID.
2. Load a fresh normalized post result from the source cache if available.
3. If not cached, call tweet detail once.
4. Normalize the tweet and embedded author.
5. Call retweeters once, with the verified ten-item bound.
6. Call advanced search once with query_type Latest and count 10 when the post has a usable phrase.
7. Call user-by-username only as an author fallback when the detail response lacks a complete author. If the detail response already contains `user_id` and `username`, do not spend this call merely to refresh counts.
8. Never follow next_cursor automatically.
9. Truncate over-returned lists locally to ten items after recording the provider count.
10. Store the complete validated normalized result in the source cache.

The application does not impose a maximum paid-call count. It reports the number of calls made and leaves provider quota/credit enforcement to ScrapeBadger. Optional operations remain sequential and are not retried automatically.

### Profile request sequence

1. Parse the username.
2. Load a fresh normalized profile result from the cache.
3. If not cached, call user-by-username once.
4. Call latest-tweets once with the verified ten-item bound.
5. Never follow next_cursor.
6. Store the validated normalized profile result.

The application does not impose a maximum paid-call count for profile jobs.

### Account preflight

Use /v1/account/me only through a five-minute server cache. It is free but still consumes request-rate capacity. Pass the normalized account payload to `ScrapeBadgerClient.assertCreditSafety()` before starting paid work; stop new paid work when total balance is below `SCRAPEBADGER_MIN_CREDITS_REQUIRED`.

If account status is unavailable but source cache can satisfy the request, serve the cache. If neither account status nor source data exists, return a safe provider-unavailable result.

### No retries or pagination

- No automatic paid retry.
- No cursor pagination.
- No automatic parallel fan-out; execute the selected operations sequentially so caller/provider accounting remains clear.
- A cached result remains usable during provider outages.
- Phase 3 does not expose a refresh button.

## 3. URL parsing contract

Create lib/ingestion/url.ts.

Output type:

    ParsedSocialUrl =
      | { inputType: post; tweetId: string; canonicalUrl: string; usernameHint: string | null }
      | { inputType: profile; username: string; canonicalUrl: string }

Accepted post forms:

- https://x.com/<username>/status/<digits>
- https://www.x.com/<username>/status/<digits>
- https://twitter.com/<username>/status/<digits>
- https://www.twitter.com/<username>/status/<digits>
- https://x.com/i/web/status/<digits>

Accepted profile forms:

- https://x.com/<username>
- https://www.x.com/<username>
- https://twitter.com/<username>
- https://www.twitter.com/<username>

Canonical post URL: https://x.com/i/status/<tweetId>
Canonical profile URL: https://x.com/<username>

Reject non-HTTP(S) schemes, non-X hosts, reserved routes such as home/search/explore/i, missing or non-numeric IDs, invalid usernames, credential-bearing URLs, input longer than 2,048 characters, extra profile segments, and malformed post paths.

Strip tracking query parameters and fragments from the canonical cache key. Preserve the submitted URL separately for display.

URL test cases:

- All accepted post variants produce the same tweet ID and canonical URL.
- All accepted profile variants produce the same username and canonical URL.
- Query strings and fragments do not change the cache key.
- Reserved routes and unsupported hosts fail before any provider call.
- Credential-bearing, javascript, malformed-ID, malformed-username, and oversized inputs fail.

## 4. ScrapeBadger normalization boundary

Create lib/server/scrapebadger-source.ts. Only this module knows provider field names.

Tweet detail mapping:

- id to providerId.
- text and full_text to text/fullText.
- created_at and lang to createdAt/language.
- user_id, username, user_name, user_description, user_profile_image_url, user_followers_count, user_following_count, user_tweet_count, user_verified, user_is_blue_verified, user_created_at to the embedded author.
- favorite_count, retweet_count, reply_count, quote_count, view_count to metrics.
- media to normalized media.
- urls expanded_url with url fallback to URLs.
- hashtags text to hashtag strings.
- user_mentions screen_name or username to mention strings.
- conversation_id, quoted_status_id, in_reply_to_status_id to relationship IDs.

Convert provider date strings such as `Tue Jan 26 19:03:55 +0000 2021` to ISO-8601 before Zod parsing. If a date cannot be parsed, set it to `null` and add a limitation; do not pass provider-local date strings into the Phase 2 `.datetime()` schemas.

Decode HTML entities in text once. Preserve source URLs. Do not invent timestamps, counts, labels, or media URLs.

User profile mapping:

- id, username, name, description.
- profile_image_url and profile_banner_url.
- created_at_datetime with created_at fallback.
- followers_count, following_count, tweet_count, listed_count.
- verified, verified_type, is_blue_verified, protected.

Prefer `created_at_datetime` when present because it is already ISO-like. Normalize both provider date formats through one `toIsoOrNull` helper.

Mapping helpers must be pure functions with no network access:

    mapUser(raw, sourceRole): NormalizedAccount
    mapMedia(raw): NormalizedMedia
    mapTweet(raw, sourceRoleForAuthor): NormalizedTweet
    mapTweetDetail(raw, meta): NormalizedPostResult
    mapProfile(raw, latestTweets, meta): NormalizedProfileResult

Use finite-number checks before mapping numeric fields. Preserve `0` as a real value and treat only `null`, `undefined`, and empty strings as missing. Convert empty provider URLs/banners to `null` before Zod parsing.

Retweeter mapping:

- Read the data array.
- Map each user with sourceRole retweeter.
- Record returned count, provider total when _truncated.total exists, next_cursor presence, and local count after the ten-item cap.

Latest-tweets and advanced-search mapping:

- Accept the documented data envelope and a tweets envelope if returned by a provider version.
- Normalize every tweet with the same mapper.
- Assign sourceRole related to embedded related-tweet authors.

Missing-field policy:

- Missing scalar fields become null.
- Missing lists become empty arrays.
- Add limitations such as author_unavailable, media_unavailable, retweeters_unavailable, related_tweets_unavailable, profile_tweets_unavailable, provider_returned_partial_user, or provider_returned_partial_tweet.
- Invalid normalized output is not cached.
- Raw provider payloads are never returned to the browser.

After mapping, parse every result through the Phase 2 Zod contract.

## 5. Persistent source cache

Add supabase/migrations/0002_source_cache.sql.

Create source_cache with:

    id uuid primary key default gen_random_uuid()
    cache_key text not null unique
    source_provider text not null default scrapebadger
    contract_version integer not null default 1
    input_type text not null
    canonical_request text not null
    normalized_result jsonb not null
    source_meta jsonb not null
    coverage jsonb not null
    limitations jsonb not null default []
    credits_used integer not null default 0
    fetched_at timestamptz not null
    expires_at timestamptz not null
    last_used_at timestamptz not null default now()
    created_at timestamptz not null default now()

Add checks for input_type in post/profile/account/search, indexes for expires_at and canonical_request/source_provider, and RLS with no anonymous policies.

Create lib/repositories/source-cache.ts:

    getFreshSourceCache(cacheKey)
    putSourceCache(input)
    touchSourceCache(cacheKey)
    deleteExpiredSourceCache(limit)

The repository must map database rows to a typed cache record and parse `normalized_result`, `source_meta`, and `coverage` with the Phase 2 schemas before returning them. A malformed or contract-version-mismatched cache row is a cache miss and must not be sent to the browser.

Rules:

- Cache only validated normalized results.
- Include contract version, provider, operation, canonical identifier, and bounded query parameters in the key.
- Cache is shared for public source data; reports remain session-scoped.
- Cache hits do not consume paid-call budget.
- Expired entries are misses.
- Never store API keys, cookies, raw authorization headers, or full raw errors.
- Store only normalized result JSON, safe source metadata, coverage, limitations, and numeric credit usage. Do not store provider headers as an unfiltered object.

Recommended keys:

    scrapebadger:v1:post:<tweetId>:detail
    scrapebadger:v1:post:<tweetId>:retweeters:max10
    scrapebadger:v1:post:<tweetId>:search:<normalizedQuery>:latest:count10
    scrapebadger:v1:profile:<username>:profile
    scrapebadger:v1:profile:<username>:latest:max10
    scrapebadger:v1:account:me

## 6. Ingestion orchestration

Create lib/ingestion/orchestrator.ts.

Input:

    { sessionId: string; url: string; useFixtures?: boolean }

Output:

    {
      reportId: string;
      inputType: post | profile;
      status: completed | partial | failed;
      sourceMeta: SourceMeta;
      coverage: Coverage;
      limitations: string[];
      paidCallsMade: number;
      cachedOperations: string[];
      completedOperations: string[];
      failedOperations: { operation: string; code: string; retryAfterSeconds: number | null }[];
    }

Steps:

1. Validate input and parse the URL.
2. Use the server-created session ID.
3. Deduplicate an existing pending/running report for the same session and canonical URL.
4. Create a report shell and six feature placeholders.
5. Append ingestion_started.
6. Read the source cache.
7. If no cache exists, run the bounded post or profile sequence.
8. Append a safe progress event after each operation.
9. Store the validated normalized result.
10. Update report source metadata, coverage, status, and limitations.
11. Leave all six feature placeholders pending.
12. Append ingestion_completed or ingestion_partial.
13. Return only the safe orchestration summary.

Post status rules:

- completed when tweet ID and text validate and the provider did not return a fatal schema error.
- partial when detail succeeds but retweeters, search, media, or optional author data is missing.
- failed when URL validation fails, detail fails with no cache, or the normalized tweet is invalid.

Profile status rules:

- completed when username/profile ID validate; empty latest tweets are allowed.
- partial when profile succeeds but latest tweets fail or optional metadata is missing.
- failed when the profile cannot be resolved and no cache exists.

## 7. API route

Create app/api/analyze/route.ts.

Add `app/api/reports/[reportId]/route.ts` in the same phase. It reads the report through `getReportForSession(reportId, sessionId)` and returns only the stored report summary, feature placeholder statuses, source metadata, coverage, limitations, and safe progress events. It must return 404 for another session's report and must never serialize raw `analysis_reports.source_meta` fields that contain provider-specific payloads.

Request body:

    { url: string }

Rules:

- Accept JSON only and reject bodies larger than 16 KB.
- Do not accept session IDs, API keys, provider options, cursors, arbitrary endpoints, or raw query parameters.
- Return 400 for invalid input.
- Return 409 for an identical in-flight session job when the existing report ID is returned.
- Return 402 for safe credit errors only when no cache exists.
- Return 429 for rate limiting only when no cache exists, with a safe retry-after value.
- Return 503 for provider-unavailable or schema-invalid states.
- Return 200 with status partial when core data exists but optional operations fail.

Response contains reportId, inputType, status, coverage, limitations, paidCallsMade, cachedOperations, completedOperations, and failedOperations. It never contains raw ScrapeBadger responses, headers, keys, service-role values, or stack traces.

## 8. Fixture mode

Add a server-only INGESTION_MODE with live and fixture values.

- fixture reads Phase 1 JSON files and makes zero network calls.
- live uses ScrapeBadger.
- Production rejects fixture unless an explicit deployment flag enables it.
- Both modes use the same normalization path.
- Fixture mode records source fixture in SourceMeta.

Fixture mapping:

- tweet detail: fixtures/scrapebadger-tweet-detail.json
- retweeters: fixtures/scrapebadger-retweeters.json
- user: fixtures/scrapebadger-user.json
- latest tweets: fixtures/scrapebadger-related-tweets.json
- search: fixtures/scrapebadger-search.json

## 9. Tests and verification

No paid ScrapeBadger call is allowed in automated tests. Live verification remains a manual authorized operation.

Use `vitest.config.ts` server shims for `server-only` and `next/server`; do not import a real provider key in tests. Add a fake `SocialDataSource`/fake cache rather than mocking the network at every test site.

URL tests cover accepted variants, canonicalization, reserved-route rejection, unsupported hosts, invalid IDs/usernames, and input-size limits.

Normalization tests cover tweet, user, retweeter, latest-tweets, and search fixtures; HTML entity decoding; URL/hashtag/mention mapping; missing media/author limitations; and invalid-shape rejection.

Cache tests cover first write, identical cache hit with zero provider calls, expiry miss, operation/query key separation, no paid budget consumption on hits, and rejection of invalid cached data.

Orchestration tests cover post/profile call order, author fallback, search skip when no phrase exists, optional failures producing partial status, 402/429 cache fallback, duplicate in-flight jobs, pending feature placeholders, and secret-free progress events.

API tests cover valid post/profile requests, invalid bodies, server-owned session IDs, raw-data exclusion, and safe error mapping.

Add explicit tests for:

- empty provider URL strings becoming `null` before Zod parsing;
- `0` counts surviving normalization;
- snake_case report rows becoming the Phase 2 camelCase `ReportRecord` shape;
- invalid or stale source-cache rows being treated as misses;
- another session receiving 404 from the report route;
- no `x-api-key` or provider headers appearing in report JSON or report events.

Run:

    npm run lint
    npm run typecheck
    npm test
    git diff --check
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/phase1-security-audit.ps1 -Root (Get-Location).Path

If available, run supabase db lint and supabase db reset.

## 10. Detailed execution schedule

### 0:00–0:35 — URL parser and request validation

Implement parser, canonicalization, reserved-route checks, request schema, and route input handling. First confirm Phase 2's environment/session/repository imports compile. Test malformed bodies and URL variants.

### 0:35–1:35 — Normalizers and fixture mode

Implement tweet/account/media/retweeter/related-tweet mappers, fixture source, contract validation, and limitation generation. Test all Phase 1 fixtures with zero network calls.

### 1:35–2:15 — Persistent source cache

Add migration 0002, cache repository, key construction, TTL, and expiry behavior. Test first write, second read, expiry, and operation separation.

### 2:15–3:15 — Live orchestration

Implement the ScrapeBadger source adapter, post/profile call sequences, account-preflight cache, report events, partial states, four-call budget, and no-pagination rule. Test with mocked provider responses.

### 3:15–3:45 — API route and report read

Connect POST /api/analyze and GET /api/reports/[reportId] to the session helper and report repository. Ensure GET report returns only normalized source summaries and maps another session to 404.

### 3:45–4:00 — Verification and checkpoint

Run static checks, security audit, and all fixture tests. Write docs/phase-3-results.md. Commit as phase-3: add low-volume ScrapeBadger ingestion and push to GitHub.

## 11. Required artifacts

- lib/ingestion/url.ts
- lib/ingestion/orchestrator.ts
- lib/server/scrapebadger-source.ts
- lib/repositories/source-cache.ts
- supabase/migrations/0002_source_cache.sql
- app/api/analyze/route.ts
- app/api/reports/[reportId]/route.ts
- Updated GET /api/reports/:reportId
- Fixture-mode source adapter
- Normalization and orchestration tests
- docs/phase-3-results.md

Do not add stream monitors, follower/following crawls, analysis scores, raw provider responses in API output, client-side provider calls, automatic paid retries, background monitoring, or a repeatable refresh control. Pagination and request sizes may be passed explicitly by the caller and are not blocked by an application-side cap.

## 12. Exit criteria

- Accepted URLs canonicalize deterministically.
- Invalid/reserved URLs fail before provider calls.
- Post and profile paths use bounded call sequences.
- ScrapeBadger fields are isolated inside one adapter.
- Phase 1 fixtures and live-shaped responses normalize into Phase 2 contracts.
- Successful normalized results are cached for 24 hours.
- Cache hits make zero provider calls and consume zero paid-call budget.
- No paid request is automatically retried or paginated.
- No application-side paid-call or item-count budget rejects a valid provider request.
- Partial failures produce useful coverage and limitations.
- Report records are session-scoped.
- API responses contain no secrets or raw provider payloads.
- Automated tests make zero paid ScrapeBadger calls.
- Phase 3 results are documented and pushed to GitHub.

## 13. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Provider response envelope changes | High | One normalization boundary, Zod validation, fixtures |
| Retweeter/search calls exceed expected item bounds | High | Provider bound where verified, local truncation, no pagination |
| Fallback logic exceeds four calls | High | Central budget reservation and optional-operation skipping |
| Rate limit reached | High | Five-minute account cache, no retries, source-cache fallback |
| Duplicate submissions | Medium | Session and canonical URL in-flight deduplication |
| Stale public cache | Medium | 24-hour TTL and fetched-at metadata |
| Missing media URL | Medium | Explicit media limitation; later media phase |
| Missing author data | Medium | Profile fallback only when username exists |
| Cache migration unavailable | Medium | Fixture mode and in-memory test cache; record pending hosted migration |
| Raw provider payload leakage | High | Normalize, validate, and sanitize route responses |
