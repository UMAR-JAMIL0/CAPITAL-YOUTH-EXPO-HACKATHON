# Phase 1 Results — ScrapeBadger Setup

Date: 28 November 2026
Provider: ScrapeBadger
Base URL: https://scrapebadger.com
Data path: ScrapeBadger Twitter/X REST API

## Completed

- Read https://scrapebadger.com/SKILL.md and the ScrapeBadger Twitter/API documentation.
- Confirmed x-api-key authentication.
- Confirmed /v1/account/me is a no-credit account check.
- Called /v1/account/me once using the existing server-side key.
- Account tier: free.
- Credits before paid testing: 5,990.
- Rate limit observed: 5 requests/minute.
- Remaining request quota after the account check: 4.
- No automatic pagination or paid retry was used.
- No stream monitor, filter rule, follower, or following endpoint was called.

## Controlled live calls

| Endpoint | Result | Credits used | Items/notes | Fixture |
|---|---:|---:|---|---|
| /v1/twitter/tweets/tweet/1354143047324299264 | 200 | 1 | Tweet detail, author, text, metadata | fixtures/scrapebadger-tweet-detail.json |
| /v1/twitter/tweets/tweet/1354143047324299264/retweeters?_max_items=10 | 200 | 21 | 10 users returned; next_cursor present; no pagination followed | fixtures/scrapebadger-retweeters.json |
| /v1/twitter/users/XDevelopers/by_username | 200 | 1 | User profile returned | fixtures/scrapebadger-user.json |
| /v1/twitter/users/XDevelopers/latest_tweets?_max_items=10 | 200 | 21 | 10 tweets returned; next_cursor present; no pagination followed | fixtures/scrapebadger-related-tweets.json |
| /v1/twitter/tweets/advanced_search?query=Academic%20Research&query_type=Latest&count=10 | 200 | 11 | Search response returned data and next_cursor | fixtures/scrapebadger-search.json |

Total observed paid credits used: 55.
Estimated balance after these calls: 5,935, assuming no other account activity.
Last observed rate-limit headers on the controlled calls: limit 5, remaining 3.

## Verified behavior

- Tweet detail endpoint works and returns text, author, timestamps, metrics, and media-capable fields.
- Retweeter endpoint works with the generic _max_items=10 view; it returned 10 users and a next_cursor.
- User profile endpoint works.
- User latest-tweets endpoint works with the generic _max_items=10 view; it returned 10 tweets and a next_cursor.
- Advanced search works with the documented count=10 parameter.
- ScrapeBadger returns X-Credits-Used on successful paid calls.
- ScrapeBadger returns X-RateLimit-Limit and X-RateLimit-Remaining headers.
- Pagination is available but was deliberately not followed.
- Local caching is necessary because ScrapeBadger documents that identical requests are fresh and billed again.

## Configuration

- Maximum paid calls per analysis job: 4.
- Maximum items per list call: 10.
- Local cache TTL: 24 hours.
- Minimum credit safety floor: 50.
- Automatic paid retries: disabled.
- Automatic pagination: disabled.
- Client-side API-key exposure: prohibited.

## Safety and quality checks

- ScrapeBadger safe-client self-test passed using a mock fetch with zero network calls.
- Secret/config audit passed: .env.local and .env.* are ignored; no likely secrets found outside excluded files.
- URL parser and provider client are kept separate from analysis logic.

## Pending provider checks

- Makerend text and image capabilities.
- Image-search provider capability.
- Formal normalization of all response envelopes.

## Decision

Go with controlled ScrapeBadger integration. Phase 1 X-data feasibility is complete. Continue to Phase 2 with local caching, one-page limits, no automatic retries, and no automatic pagination.

## Important constraint

Do not repeat these paid calls during development. Use the saved fixtures until Phase 3 integration requires a deliberately authorized refresh.
