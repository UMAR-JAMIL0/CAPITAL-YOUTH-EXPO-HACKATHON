# Provider Capability Matrix — ScrapeBadger Setup

| Capability | ScrapeBadger status | Credits/testing status | Evidence |
|---|---|---|---|
| Account and quota check | Verified | Free account call; tested once | fixtures/scrapebadger-account.json |
| Tweet detail | Verified | 1 credit; tested once | fixtures/scrapebadger-tweet-detail.json |
| Tweet retweeters | Verified | 21 credits for 10 returned users; tested once | fixtures/scrapebadger-retweeters.json |
| User by username | Verified | 1 credit; tested once | fixtures/scrapebadger-user.json |
| User latest tweets | Verified | 21 credits for 10 returned tweets; tested once | fixtures/scrapebadger-related-tweets.json |
| Advanced tweet search | Verified | 11 credits for 10 returned tweets; tested once with count=10 | fixtures/scrapebadger-search.json |
| Pagination | Verified | next_cursor returned; not followed | Phase 1 results |
| Credit reporting | Verified | X-Credits-Used captured | Phase 1 results |
| Rate-limit reporting | Verified | X-RateLimit-* headers captured | Phase 1 results |
| Claim extraction | Pending | Makerend verification required | Phase 1 pending task |
| Web evidence retrieval | Pending | Makerend verification required | Phase 1 pending task |
| Image deepfake assessment | Pending | Makerend verification required | Phase 1 pending task |
| Public-web image reuse | Pending | Image-search provider verification required | Phase 1 pending task |

## Provider rules now enforced

- Server-side x-api-key only.
- No automatic paid retries.
- No automatic cursor pagination.
- Maximum four paid calls per analysis job.
- Maximum 10 list items requested/used in the prototype.
- 24-hour local cache.
- Fixtures are the default input for UI and analysis development.
- Use count=10 for advanced search because it is explicitly documented.
- _max_items=10 was verified once for retweeters and latest_tweets; keep it behind a controlled provider option if used in production.
