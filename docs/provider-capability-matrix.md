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
| DeepSeek web search with page content | Verified from official docs and one controlled request | HTTP 200; four results with page content; cost not reported by response | https://api-docs.deepseek.com/api/search/ |
| DeepSeek source-relation classification | Verified from official Chat Completions docs and one small controlled request | HTTP 200; structured JSON and token usage returned; source excerpt must match search content before voting | https://api-docs.deepseek.com/api/create-chat-completion/ |
| Bing Images keyword search | Verified from endpoint documentation | Fixed 5 credits per request; returns image URL, thumbnail, source page, and dimensions; keyword search only, not reverse-image matching; no live call made | https://docs.scrapebadger.com/api-reference/endpoint/bing/images.md |
| SerpApi Google Lens | Verified from official docs | Free plan lists 250 searches/month and 50/hour; identical cached searches are free for 1 hour; no live call made | https://serpapi.com/google-lens-api and https://serpapi.com/pricing |
| Sightengine image models | Verified from official docs | Requires `api_user` and `api_secret`; response returns actual operation usage; free plan lists 2,000 operations/month and 500/day; no live call made | https://sightengine.com/docs/deepfake-detection and https://sightengine.com/docs/ai-generated-image-detection |
| Pagination | Verified | next_cursor returned; not followed | Phase 1 results |
| Credit reporting | Verified | X-Credits-Used captured | Phase 1 results |
| Rate-limit reporting | Verified | X-RateLimit-* headers captured | Phase 1 results |
| Claim extraction | Pending | Makerend verification required | Phase 1 pending task |
| Makerend Responses API web search | Not selected | Earlier probes returned HTTP 503; search/citation contract remains unverified | `docs/phase-7-results.md` |
| Web evidence retrieval | DeepSeek Search API implemented | DeepSeek does not report a credit total in tested responses; 24-hour local cache | `docs/phase-7-results.md` |
| Image deepfake assessment | Sightengine adapter implemented from verified docs | Both credentials are present locally; actual `request.operations` is stored; no live call made | `lib/server/media-providers.ts`; Sightengine deepfake and AI-generated Image docs |
| Public-web image reuse | SerpApi Google Lens adapter implemented from verified docs | `SERPAPI_API_KEY` is not configured locally; adapter fails closed; no live call made | `lib/server/media-providers.ts`; SerpApi Google Lens docs |

## Provider handling rules

- All provider credentials are server-side. ScrapeBadger uses `x-api-key`; SerpApi and Sightengine use their documented authentication fields.
- No automatic paid retries.
- No automatic cursor pagination.
- 24-hour local cache.
- Fixtures are the default input for UI and analysis development.
- No universal application-side ScrapeBadger request/item ceiling; preserve caller parameters and provider limits. The Phase 7 claim route uses Bing Web's documented count range and fixed cost.
- Phase 7 uses DeepSeek's `/v1/tools/search` with page content, then `/v1/chat/completions` for relation assessment. A relation counts only when the model provides a verbatim excerpt present in that source's returned content. Search returns up to four normalized hostnames; at least three decisive independent domains and a strict majority are required.
- DeepSeek search results are stored as citations, but one model assesses their relations. The graph labels this limitation and keeps the linked sources available for human review. A contradiction does not imply intent to deceive.
- DeepSeek does not report a credit total in the tested response, so the app stores unknown credit usage and records token usage when available. Search+assessment outputs are cached locally for 24 hours.
- Bing Images results are keyword candidates, not visual matches; do not present them as reverse-image search.
- Phase 8 plan uses SerpApi Google Lens for visual image reuse discovery and Sightengine `deepfake` plus `genai` models for image assessment; integrations require credential and account-plan validation.
- Phase 8 records SerpApi search usage and Sightengine `request.operations` independently. These values are not ScrapeBadger credits.
- Phase 8 implementation uses a restricted media downloader, per-provider 24-hour result cache, session-scoped per-photo route, and mock-only tests. It computes exact SHA-256 duplicates only; it does not claim near-duplicate matches.
