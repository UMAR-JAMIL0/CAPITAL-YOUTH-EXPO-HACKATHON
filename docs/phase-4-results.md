# Phase 4 Results — Account Behavior, Cost Audit, and Local History

Date: 28 November 2026
Implementation checkpoint: pending commit

## What was implemented

- Deterministic account behavior signals and scoring.
- Profile, activity, content, interaction, and network signal modules.
- Versioned account behavior result contract.
- Confidence and unclear-state handling.
- Provider request cost audit fields.
- Account analysis cache with normalized data and assessment results.
- Local JSON account cache under data/account-cache/.
- GET /api/accounts/history?username=<name>&limit=<n>.
- POST /api/accounts/analyze with fixture/live mode, refresh, cursor, and maxItems.
- No application-side ScrapeBadger paid-call or item-count ceiling.
- Automated tests use mocks and fixtures only.

## ScrapeBadger credit model

ScrapeBadger documents Twitter/X billing as:

    1 base credit + 1 credit per returned item

The authoritative value is the X-Credits-Used response header. The implementation records:

- Endpoint.
- Request parameters.
- HTTP status.
- Returned item count.
- X-Credits-Used.
- Rate-limit headers where available.
- Cache key.
- Fetch timestamp.
- Total credits per account analysis.

### Core account-check estimate

A normal live account check currently makes two provider requests:

1. Profile lookup: normally 1 returned user, approximately 2 credits.
2. Latest tweets: N returned tweets, approximately N + 1 credits.

Examples:

| Timeline result size | Estimated total |
|---:|---:|
| 10 tweets | approximately 13 credits |
| 20 tweets | approximately 23 credits |
| 50 tweets | approximately 53 credits |

The exact response header is authoritative and is saved in the local account JSON audit.

## Live regression performed

ScrapeBadger Free-tier rate limit: 5 requests/minute. Calls were run sequentially with pacing and no automatic retries.

| Account | Source | Requests | Returned timeline items | Credits used | Assessment status | Local file |
|---|---|---:|---:|---:|---|---|
| NASA | live ScrapeBadger | 2 | 20 | 22 | low_signals | data/account-cache/nasa.json |
| OpenAI | live ScrapeBadger | 2 | 12 | 14 | low_signals | data/account-cache/openai.json |
| Twitter | live ScrapeBadger | 2 | 0 | 1 | insufficient_data | data/account-cache/twitter.json |
| XDevelopers | fixture fallback | 0 | fixture data | 0 | low_signals | data/account-cache/xdevelopers.json |

Live ScrapeBadger credits consumed in the successful regression: 37 credits.

Twitter returned no timeline items in the controlled run, so the result is correctly marked insufficient data rather than classified as human or automated.

## Local cache behavior

- Raw public provider responses are stored locally in data/account-cache/*.json.
- Each file includes normalized profile/tweets, raw profile/tweets, assessment result, request audit, total credits, request count, fetched-at time, and expiry.
- JSON cache files are ignored by Git to avoid committing public-account payloads and provider history.
- Repeating POST /api/accounts/analyze for an unexpired account returns local_cache without ScrapeBadger calls.
- GET /api/accounts/history lists saved local cached analyses first and falls back to Supabase history when configured.
- Use refresh=true only when a new provider request is intentionally desired.

## Automated validation

    TypeScript noEmit: passed
    Vitest: 31 tests passed across 10 files
    git diff --check: passed
    Secret audit: passed
    Automated ScrapeBadger calls: 0

## Classification limitations

The result is an evidence-based automation likelihood. It cannot prove that an account is human-operated or bot-operated. High likelihood requires multiple independent signal categories and adequate confidence. Small or incomplete samples return unclear or insufficient data.
