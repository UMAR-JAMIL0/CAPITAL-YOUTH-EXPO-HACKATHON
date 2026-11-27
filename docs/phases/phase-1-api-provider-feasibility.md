# Phase 1 — ScrapeBadger and Provider Feasibility Spike

Status: Ready to execute
Timebox: 2 focused hours
Owner: Solo developer
Data source: ScrapeBadger REST API
Output: verified client setup, provider matrix, sanitized fixtures, credit/rate-limit budget, and go/no-go decision

## 1. Purpose

Confirm that ScrapeBadger can supply the minimum Twitter/X data required by the prototype, then lock a low-cost request policy before implementing the UI and analysis modules.

This phase verifies:

1. API-key authentication.
2. Account balance and plan information.
3. Tweet detail retrieval.
4. Retweeter retrieval.
5. User profile retrieval.
6. User latest-tweets retrieval.
7. Advanced search for related tweets.
8. Pagination behavior.
9. Response and credit headers.
10. Error behavior.
11. Makerend capability for claim, web, and image analysis.
12. Image-search provider availability.

The phase deliberately avoids unnecessary calls. The first setup check uses the free account endpoint. Each paid Twitter endpoint is called at most once for a controlled public example, and the response is saved as a sanitized fixture.

## 2. ScrapeBadger documentation used

- Skill catalog: https://scrapebadger.com/SKILL.md
- Quick start: https://docs.scrapebadger.com/quickstart.md
- Authentication: https://docs.scrapebadger.com/authentication.md
- Credits and pricing: https://docs.scrapebadger.com/credits-and-pricing.md
- Rate limits: https://docs.scrapebadger.com/rate-limits.md
- Twitter endpoint index: https://docs.scrapebadger.com/_llms/twitter.txt
- Tweet detail: https://docs.scrapebadger.com/api-reference/endpoint/tweets/get-tweet-detail.md
- Tweet retweeters: https://docs.scrapebadger.com/api-reference/endpoint/tweets/get-tweet-retweeters.md
- Advanced search: https://docs.scrapebadger.com/api-reference/endpoint/tweets/advanced-search.md
- User by username: https://docs.scrapebadger.com/api-reference/endpoint/users/get-user-by-username.md
- User tweets: https://docs.scrapebadger.com/api-reference/endpoint/users/get-user-tweets.md
- Account information: https://docs.scrapebadger.com/api-reference/endpoint/account/get-account-info.md

Confirmed from the documentation:

- Base URL: https://scrapebadger.com
- Authentication header: x-api-key
- /v1/account/me does not deduct credits.
- Twitter calls cost one base credit plus one credit per returned item.
- Every call is fresh; ScrapeBadger does not cache identical requests.
- Successful responses expose X-Credits-Used.
- Rate-limit headers include X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset.
- Free tier documentation states five requests per minute.
- 402 means insufficient credits.
- 429 means rate limit exceeded.
- Paginated Twitter results use a top-level next_cursor.
- _max_items and _fields views are documented for keeping large results small; use them only when the endpoint accepts them and verify the response.

## 3. Required environment

Create or keep these values in .env.local:

    SCRAPEBADGER_BASE_URL=https://scrapebadger.com
    SCRAPEBADGER_API_KEY=replace-locally
    SCRAPEBADGER_MAX_PAID_CALLS_PER_JOB=4
    SCRAPEBADGER_MAX_ITEMS_PER_LIST=10
    SCRAPEBADGER_CACHE_TTL_HOURS=24
    SCRAPEBADGER_MIN_CREDITS_REQUIRED=50
    MAKEREND_BASE_URL=replace-locally
    MAKEREND_API_KEY=replace-locally
    IMAGE_SEARCH_BASE_URL=optional
    IMAGE_SEARCH_API_KEY=optional

Rules:

- API keys are server-only.
- Never put the key in browser code, query parameters, logs, fixtures, screenshots, or Git.
- Keep .env.local ignored.
- Use .env.example with placeholders.
- Do not create another ScrapeBadger key to bypass limits.
- Do not retry a paid call automatically.
- Do not call pagination automatically during Phase 1.
- Never use stream monitors, filter rules, followers, or followings during this setup phase.

## 4. Endpoint plan and cost-control policy

### Free account check

Call once:

    GET /v1/account/me

Purpose:

- Confirm key validity.
- Read tier.
- Read total credits.
- Read requests-per-minute limit.
- Read current rate-limit headers.

This call is free according to the documentation, but it still counts against the request rate limit.

### Tweet detail

Call at most once for one public tweet ID:

    GET /v1/twitter/tweets/tweet/{tweet_id}

Use for:

- Text.
- Author.
- Created time.
- Engagement metrics.
- Media.
- URLs, mentions, hashtags.
- Community-note and edit-history indicators when included.

Save the response as a fixture. Do not call the same tweet again during development unless explicitly refreshing after the cache TTL.

Estimated charge: one base credit plus one credit per returned tweet item.

### Retweeters

Call at most once:

    GET /v1/twitter/tweets/tweet/{tweet_id}/retweeters?_max_items=10

If _max_items is not accepted, omit it and stop after the first returned page. Do not follow next_cursor during Phase 1.

Use for:

- Account graph nodes.
- Public profile signals.
- Bounded account-behavior analysis.

Estimated charge: one base credit plus one credit per returned user.

### User profile

Call at most once:

    GET /v1/twitter/users/{username}/by_username

Use for profile URL input and for normalizing the original author.

### User latest tweets

Call at most once:

    GET /v1/twitter/users/{username}/latest_tweets?_max_items=10

If _max_items is not accepted, accept the provider default and save only the first page. Do not paginate.

### Advanced search

Call at most once:

    GET /v1/twitter/tweets/advanced_search?query=<encoded-query>&query_type=Latest&_max_items=10

Use a single distinctive query derived from the selected tweet. Do not run four separate exploratory queries during Phase 1.

Use this endpoint only after tweet detail succeeds and only if the account balance and rate-limit headers are safe.

### Maximum Phase 1 paid calls

Default maximum:

    1 tweet detail
    1 retweeter page
    1 user profile
    1 user latest-tweets/search call

Maximum: 4 paid calls per analysis test.

For a profile-only test, use:

    1 user profile
    1 user latest-tweets call

Do not run both advanced search and latest-tweets if the credit budget is low. Choose one and record the decision.

## 5. Normalized source contract

Create a provider-neutral result shape:

    {
      source: "scrapebadger",
      canonicalRequest: string,
      fetchedAt: string,
      cacheKey: string,
      creditsUsed: number | null,
      rateLimit: {
        limit: number | null,
        remaining: number | null,
        resetAt: string | null
      },
      coverage: {
        post: boolean,
        author: boolean,
        media: boolean,
        retweeters: boolean,
        relatedTweets: boolean,
        profileTweets: boolean
      },
      data: unknown,
      limitations: string[]
    }

Normalize provider-specific keys such as user_name, created_at_datetime, media, next_cursor, and response envelopes in one adapter. Analysis modules must not read raw ScrapeBadger fields directly.

## 6. Required files and fixtures

Create:

    docs/phase-1-results.md
    docs/provider-capability-matrix.md
    docs/scrapebadger-setup.md
    fixtures/scrapebadger-account.json
    fixtures/scrapebadger-tweet-detail.json
    fixtures/scrapebadger-retweeters.json
    fixtures/scrapebadger-user.json
    fixtures/scrapebadger-related-tweets.json

Sanitize:

- API keys.
- Request headers.
- Cookies.
- Internal request IDs if they expose sensitive information.
- Unnecessary private or personal data.

Preserve:

- IDs.
- Text required for analysis.
- Public profile fields needed by the scorer.
- Timestamps.
- Media metadata.
- Credit and rate-limit observations.
- next_cursor only if it is needed for an explicit later pagination test; otherwise remove it.

## 7. Detailed two-hour execution

### Task 1 — Confirm local key without spending Twitter credits

Call /v1/account/me once.

Record:

- HTTP status.
- Tier.
- Total balance.
- Requests per minute.
- Rate-limit headers.

Do not print the key or full account payload.

Acceptance:

- 200 response.
- Key works.
- Balance and request limit are recorded privately in docs/phase-1-results.md.
- fixtures/scrapebadger-account.json contains only non-secret account data.

### Task 2 — Make one tweet-detail call

Use one known public tweet ID.

Record:

- Status.
- X-Credits-Used.
- Rate-limit headers.
- Response fields.
- Media availability.
- Author availability.

Save the sanitized response.

Acceptance:

- One paid call only.
- Response is parseable.
- The client records credit usage.
- The same request is not repeated.

### Task 3 — Make one retweeter call

Use the same tweet ID.

Request only one page and cap returned users at 10 where supported.

Record:

- Returned user count.
- Presence of next_cursor.
- User fields available.
- Credit usage.
- Rate-limit headers.

Acceptance:

- No automatic pagination.
- No follower/following endpoint called.
- If no retweeters are returned, coordination coverage is marked partial.

### Task 4 — Make one profile call and one profile-tweets call only if needed

Resolve the author username with the profile endpoint. Then fetch one bounded latest-tweets page.

For a profile URL test, use the submitted username instead.

Acceptance:

- No duplicate profile call when the author profile from tweet detail is complete.
- One latest-tweets page maximum.
- No user timeline pagination.

### Task 5 — Optional single advanced-search call

Run only if:

- Tweet detail succeeded.
- The account balance remains above SCRAPEBADGER_MIN_CREDITS_REQUIRED.
- The rate-limit remaining count is safe.
- The query is one concise distinctive phrase.

Record whether query_type=Latest and _max_items=10 are accepted.

Acceptance:

- One search call maximum.
- No search query loop.
- If unavailable, narrative tracking is marked partial.

### Task 6 — Verify local cache policy

Do not repeat a paid call against ScrapeBadger.

Instead:

- Load the saved fixture through the adapter.
- Verify the cache key is deterministic.
- Verify a repeated application request reads local cached data.
- Verify forceRefresh requires an explicit user action and budget check.

Acceptance:

- Fixture/cache test makes zero network calls.
- Paid request count remains unchanged.

### Task 7 — Verify error handling without paid retries

Use local mocks or documented error fixtures for:

- 401 invalid key.
- 402 insufficient credits.
- 403 permission/scope failure.
- 404 missing resource.
- 429 rate limit.
- 5xx provider failure.
- Malformed JSON.

Acceptance:

- No automatic retry for paid calls.
- 429 displays retry time from Retry-After.
- 402 blocks further paid calls.
- Existing cached data remains usable.
- Error logs contain status and endpoint but not the key.

### Task 8 — Verify Makerend and image-search providers

Use one harmless text request and one harmless image request, if supported.

Record capabilities for:

- Claim extraction.
- Web evidence retrieval.
- Structured JSON.
- Image manipulation/deepfake assessment.
- Image similarity/reverse-image search.

Do not run an image-search call during Phase 1 unless credentials are already available and the remaining budget is safe.

## 8. Phase 1 test cases

| ID | Scenario | Expected result |
|---|---|---|
| P1-01 | /v1/account/me with configured key | 200, no credit deduction, account data recorded |
| P1-02 | Missing key in local config | Startup check fails without a network call |
| P1-03 | Tweet detail | One paid call, normalized tweet fixture |
| P1-04 | Retweeter page | One bounded page, no automatic pagination |
| P1-05 | User profile | One profile response, normalized user fixture |
| P1-06 | User latest tweets | One page only, no timeline crawl |
| P1-07 | Optional advanced search | At most one query and one page |
| P1-08 | Repeat same application request | Local cache/fixture hit, zero ScrapeBadger calls |
| P1-09 | 401 | Authentication error, no retry |
| P1-10 | 402 | Credit exhaustion state, paid calls blocked |
| P1-11 | 403 | Scope/permission state shown |
| P1-12 | 404 | Missing resource state shown |
| P1-13 | 429 | Retry time shown, no retry storm |
| P1-14 | 5xx | Provider failure, cached data preserved |
| P1-15 | Malformed JSON | Schema failure, no crash |
| P1-16 | Missing media | Media module becomes unavailable/partial |
| P1-17 | No retweeters | Coordination marked partial |
| P1-18 | next_cursor present | Cursor recorded but not followed automatically |
| P1-19 | Makerend text capability | Structured result or unavailable |
| P1-20 | Image provider capability | Result or unavailable, no fabricated score |

## 9. Go/no-go decision

### Go

Proceed if:

- /v1/account/me works.
- Tweet detail works.
- At least one of retweeters, user profile, latest tweets, or advanced search works.
- Credit and rate-limit headers are captured.
- Local caching prevents repeat paid calls.
- The key remains server-only.

### Go with reduced scope

Proceed if tweet detail works but network endpoints are unavailable:

- Keep the original post and author modules live.
- Use saved retweeter/search fixtures for the graph and narrative UI.
- Label coverage as partial.

Proceed if media providers are unavailable:

- Show deepfake and image reuse as unavailable.
- Continue with text and account analysis.

### Blocked

Stop live integration if:

- The key is invalid or expired.
- The key lacks Twitter scope.
- The account has insufficient credits.
- The provider returns persistent 429s.
- The required endpoint behavior is incompatible with the normalized contract.

## 10. Completion checklist

- [ ] ScrapeBadger documentation reviewed.
- [ ] SCRAPEBADGER_API_KEY exists only in .env.local.
- [ ] /v1/account/me tested once.
- [ ] Tweet detail tested once.
- [ ] Retweeter page tested at most once.
- [ ] Profile endpoint tested at most once.
- [ ] Latest tweets or advanced search tested at most once.
- [ ] No automatic pagination.
- [ ] No automatic paid retry.
- [ ] Credit headers captured.
- [ ] Rate-limit headers captured.
- [ ] Sanitized fixtures saved.
- [ ] Local cache/fixture hit tested with zero network calls.
- [ ] Provider capability matrix completed.
- [ ] docs/phase-1-results.md completed.
- [ ] Go, reduced-scope, or blocked decision recorded.

## 11. Exit report template

    # Phase 1 Results

    Date:
    ScrapeBadger base URL:
    Account tier:
    Credits before testing:
    Requests per minute:

    ## Paid calls made
    - Tweet detail:
    - Retweeters:
    - User profile:
    - User latest tweets or advanced search:

    ## Credit and rate-limit observations
    - Credits used:
    - Remaining request quota:
    - Reset time:

    ## Verified fields
    -

    ## Partial or blocked capabilities
    -

    ## Fixtures
    -

    ## Decision
    Go / Go with reduced scope / Blocked

    ## Changes required to the master plan
    -

Do not begin Phase 2 until this report exists. Phase 2 schemas and adapters depend on the verified ScrapeBadger response shapes and the confirmed credit budget.

