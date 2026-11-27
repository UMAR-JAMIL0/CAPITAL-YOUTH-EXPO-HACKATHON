# Phase 1 Endpoint Audit — ScrapeBadger

Date: 28 November 2026
Scope: documentation and local client review only; no paid ScrapeBadger Twitter calls were made

## Sources checked

- https://scrapebadger.com/SKILL.md
- https://docs.scrapebadger.com/_llms/twitter.txt
- https://scrapebadger.com/api/twitter-openapi.json
- https://docs.scrapebadger.com/api-reference/endpoint/account/get-account-info.md
- https://docs.scrapebadger.com/api-reference/endpoint/tweets/get-tweet-detail.md
- https://docs.scrapebadger.com/api-reference/endpoint/tweets/get-tweet-retweeters.md
- https://docs.scrapebadger.com/api-reference/endpoint/tweets/advanced-search.md
- https://docs.scrapebadger.com/api-reference/endpoint/users/get-user-by-username.md
- https://docs.scrapebadger.com/api-reference/endpoint/users/get-user-tweets.md

## Verified endpoint contracts

| Operation | Method and path | Required inputs | Documented pagination/limits | Local client method | Audit status |
|---|---|---|---|---|---|
| Account info | GET /v1/account/me | x-api-key header | No paid credits; rate-limit still applies | getAccountInfo | Verified in account OpenAPI/docs |
| Tweet detail | GET /v1/twitter/tweets/tweet/{tweet_id} | tweet_id path | cursor is optional; async controls are available | getTweetDetail | Path verified |
| Tweet retweeters | GET /v1/twitter/tweets/tweet/{tweet_id}/retweeters | tweet_id path | cursor is optional; response has data and next_cursor | getTweetRetweeters | Path and cursor verified |
| User profile | GET /v1/twitter/users/{username}/by_username | username path | No cursor; async controls are available | getUserByUsername | Path verified |
| User latest tweets | GET /v1/twitter/users/{username}/latest_tweets | username path; cursor optional | response has data and next_cursor | getUserLatestTweets | Path and cursor verified |
| Advanced search | GET /v1/twitter/tweets/advanced_search | query required; query_type, count, cursor optional | response uses next_cursor; query_type supports Top, Latest, Media | advancedSearch | Path verified; count should be preferred for result bounds |

## Important parameter correction

The downloaded ScrapeBadger Twitter OpenAPI specification lists `cursor` for paginated endpoints and `count` for advanced search. It does not list `_max_items` for tweet detail, retweeters, user latest tweets, or advanced search.

ScrapeBadger's AI-agent documentation describes generic `_max_items` and `_fields` views for keeping large results small, but the endpoint OpenAPI does not declare `_max_items` as a typed endpoint parameter. Treat `_max_items` as provider-view functionality that must be verified before relying on it.

Recommended implementation change for the next client revision:

- Use `count=10` for advanced search because it is explicitly documented in the endpoint contract.
- For retweeters and latest tweets, make the first request without `_max_items` unless a live, single paid test confirms that the generic view is accepted.
- If the generic view is accepted, retain it behind a feature flag such as `SCRAPEBADGER_USE_GENERIC_VIEWS=true`.
- Never auto-follow `next_cursor` in the prototype.
- If a first page returns more than the UI cap, truncate locally after recording the provider result count; do not issue another paid request.

## Request-budget test matrix

Run each paid row at most once using one controlled public example. Run the account row once before paid rows. Save sanitized responses and response headers.

| Test ID | Request | Maximum calls | Expected evidence | Fixture |
|---|---|---:|---|---|
| SB-A01 | GET /v1/account/me | 1 | HTTP 200, tier, credits, rate-limit headers; no credit deduction | scrapebadger-account.json |
| SB-T01 | GET /v1/twitter/tweets/tweet/{tweet_id} | 1 | HTTP 200, id, text, created_at, author, metrics, media if present, X-Credits-Used | scrapebadger-tweet-detail.json |
| SB-R01 | GET /v1/twitter/tweets/tweet/{tweet_id}/retweeters | 1 | HTTP 200, data array, next_cursor presence, user fields, credit header | scrapebadger-retweeters.json |
| SB-U01 | GET /v1/twitter/users/{username}/by_username | 1 | HTTP 200, id, username, name, created_at, profile metrics | scrapebadger-user.json |
| SB-L01 | GET /v1/twitter/users/{username}/latest_tweets | 1 | HTTP 200, data array, next_cursor presence, tweet fields | scrapebadger-user-tweets.json |
| SB-S01 | GET /v1/twitter/tweets/advanced_search?query=...&query_type=Latest&count=10 | 1 | HTTP 200, query_type behavior, data array, next_cursor, credit header | scrapebadger-related-tweets.json |

Maximum paid calls for a post test: four. Recommended order:

1. Tweet detail.
2. Retweeters.
3. User profile only if detail does not contain a complete author object.
4. Either latest tweets or advanced search, never both by default.

Maximum paid calls for a profile test: two.

1. User profile.
2. Latest tweets.

## Response and error checks

Every live request must record, without storing the API key:

- HTTP status.
- Endpoint path without secrets.
- X-Credits-Used when present.
- X-RateLimit-Limit.
- X-RateLimit-Remaining.
- X-RateLimit-Reset.
- Retry-After on 429.
- Parsed error body.

Expected errors to test with local mocks or saved fixtures rather than repeated paid requests:

- 401 missing/invalid key.
- 402 insufficient credits.
- 403 scope or permission failure.
- 404 missing tweet/user.
- 429 rate limit exceeded.
- 5xx provider failure.
- Malformed JSON.

Paid calls must not be automatically retried. A 429 should expose the provider's retry time to the caller and preserve any cached result.

## Local client review

Verified in lib/scrapebadger.ts:

- Base URL defaults to https://scrapebadger.com.
- Authentication uses x-api-key.
- Account info is treated as non-paid.
- Tweet detail, retweeter, profile, latest-tweet, and advanced-search paths match the documented paths.
- Retweeter/latest-tweets/search calls have a local maximum-item setting.
- Paid-call count is enforced locally.
- Rate-limit and credit headers are parsed.
- Non-2xx responses become ScrapeBadgerError.
- X/Twitter post and profile URL parsing is separate from provider calls.

Corrections to make in a later client revision:

- Replace advanced-search `_max_items` with documented `count` or gate `_max_items` behind a verified feature flag.
- Decide whether to remove `_max_items` from retweeter/latest-tweets requests until a single paid test confirms it.
- Make paid-call reservation occur only after local cache lookup and credit-safety checks, so cache hits do not consume the job budget.
- Add an explicit `autoPaginate=false` option or omit cursor calls entirely in Phase 1.
- Store the complete normalized response and headers in the Phase 1 fixture, then truncate only for UI rendering.

## Audit conclusion

ScrapeBadger is a suitable replacement for direct X API calls for this prototype's ingestion layer, subject to the account's credits, five-requests-per-minute free-tier limit, and per-item billing. The first live verification should be deliberately small: one account check, one tweet detail, one retweeter page, one profile lookup if necessary, and one of latest tweets or advanced search.
