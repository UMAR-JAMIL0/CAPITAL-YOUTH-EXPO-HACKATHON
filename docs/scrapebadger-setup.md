# ScrapeBadger setup

This project uses ScrapeBadger as the server-side Twitter/X data provider.

## Verified setup

- Base URL: https://scrapebadger.com
- Authentication: x-api-key header
- Account check: GET /v1/account/me
- Twitter calls: billed at one base credit plus one credit per returned item
- Responses are fresh; local caching is required to avoid duplicate billing
- Free account check was run on 28 November 2026
- Account status: free tier
- Credits observed: 5,990 total
- Rate limit observed: 5 requests/minute
- One request remained after the free account check

## Required rules

- Keep SCRAPEBADGER_API_KEY in .env.local only.
- Never place the key in browser code, query parameters, logs, fixtures, or screenshots.
- Use at most four paid calls per analysis job.
- Cap list responses at 10 items.
- Do not auto-paginate paid endpoints.
- Do not automatically retry paid endpoints.
- Cache successful responses locally for 24 hours.
- Use fixtures for UI and analysis development after the first verified response.
- Stop paid calls when the account balance is below the configured safety floor.
- Handle 401, 402, 403, 404, 429, 5xx, and malformed JSON states.

## First integration calls

1. GET /v1/account/me once before any paid call.
2. GET /v1/twitter/tweets/tweet/{tweet_id} once.
3. GET /v1/twitter/tweets/tweet/{tweet_id}/retweeters with one page and at most 10 users.
4. GET /v1/twitter/users/{username}/by_username only when the profile is not already complete.
5. GET /v1/twitter/users/{username}/latest_tweets or advanced_search once, never both unless the balance and budget allow it.


