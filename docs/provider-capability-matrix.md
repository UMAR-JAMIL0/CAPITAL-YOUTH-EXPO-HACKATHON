# Provider Capability Matrix — ScrapeBadger, SerpApi, and Sightengine

| Capability | ScrapeBadger status | Credits/testing status | Evidence |
|---|---|---|---|
| Account and quota check | Verified | Free account call; tested once | fixtures/scrapebadger-account.json |
| Tweet detail | Verified | 1 credit; tested once | fixtures/scrapebadger-tweet-detail.json |
| Tweet retweeters | Verified | 21 credits for 10 returned users; tested once | fixtures/scrapebadger-retweeters.json |
| User by username | Verified | 1 credit; tested once | fixtures/scrapebadger-user.json |
| User latest tweets | Verified | 21 credits for 10 returned tweets; tested once | fixtures/scrapebadger-related-tweets.json |
| Advanced tweet search | Verified | 11 credits for 10 returned tweets; tested once with count=10 | fixtures/scrapebadger-search.json |
| Bing web search for claim evidence | Verified from endpoint documentation | Fixed 5 credits per request; `count` is 1–50; no live call made for Phase 7 | https://docs.scrapebadger.com/api-reference/endpoint/bing/search.md |
| Bing Images keyword search | Verified from endpoint documentation | Fixed 5 credits per request; returns image URL, thumbnail, source page, and dimensions; keyword search only, not reverse-image matching; no live call made | https://docs.scrapebadger.com/api-reference/endpoint/bing/images.md |
| SerpApi Google Lens | Verified from official docs | Free plan lists 250 searches/month and 50/hour; identical cached searches are free for 1 hour; no live call made | https://serpapi.com/google-lens-api and https://serpapi.com/pricing |
| Sightengine image models | Verified from official docs | Requires `api_user` and `api_secret`; response returns actual operation usage; free plan lists 2,000 operations/month and 500/day; no live call made | https://sightengine.com/docs/deepfake-detection and https://sightengine.com/docs/ai-generated-image-detection |
| Pagination | Verified | next_cursor returned; not followed | Phase 1 results |
| Credit reporting | Verified | X-Credits-Used captured | Phase 1 results |
| Rate-limit reporting | Verified | X-RateLimit-* headers captured | Phase 1 results |
| Claim extraction | Pending | Makerend verification required | Phase 1 pending task |
| Web evidence retrieval | Pending | Makerend verification required | Phase 1 pending task |
| Image deepfake assessment | Sightengine adapter implemented from verified docs | Both credentials are present locally; actual `request.operations` is stored; no live call made | `lib/server/media-providers.ts`; Sightengine deepfake and AI-generated Image docs |
| Public-web image reuse | SerpApi Google Lens adapter implemented from verified docs | `SERPAPI_API_KEY` is not configured locally; adapter fails closed; no live call made | `lib/server/media-providers.ts`; SerpApi Google Lens docs |

## Provider handling rules

- All provider credentials are server-side. ScrapeBadger uses `x-api-key`; SerpApi and Sightengine use their documented authentication fields.
- No automatic paid retries.
- No automatic cursor pagination.
- 24-hour local cache.
- Fixtures are the default input for UI and analysis development.
- No universal application-side ScrapeBadger request/item ceiling; preserve caller parameters and provider limits. The Phase 7 claim route uses Bing Web's documented count range and fixed cost.
- Phase 7 uses `GET /v1/bing/search` for independent web-result discovery. ScrapeBadger documents a fixed 5-credit cost per request. The Phase 7 application guard rejects any observed `X-Credits-Used` value above 99 and preserves the actual header; no fixed cost is substituted for the header in stored usage.
- Bing results are contextual citations only. The app does not automatically decide that they support or contradict a claim. A report owner must inspect the source and select its relationship before the result is classified.
- Bing Images results are keyword candidates, not visual matches; do not present them as reverse-image search.
- Phase 8 plan uses SerpApi Google Lens for visual image reuse discovery and Sightengine `deepfake` plus `genai` models for image assessment; integrations require credential and account-plan validation.
- Phase 8 records SerpApi search usage and Sightengine `request.operations` independently. These values are not ScrapeBadger credits.
- Phase 8 implementation uses a restricted media downloader, per-provider 24-hour result cache, session-scoped per-photo route, and mock-only tests. It computes exact SHA-256 duplicates only; it does not claim near-duplicate matches.
