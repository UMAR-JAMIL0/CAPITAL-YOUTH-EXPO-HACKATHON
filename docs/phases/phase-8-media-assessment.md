# Phase 8 — Deepfake Assessment and Image Reuse

Status: Implemented — prototype v1 (provider adapters mocked; no live paid calls)
Last reviewed: 28 November 2026
Estimated effort: 12–18 focused hours after credentials, provider-plan, and media-access checks
Depends on: Phase 3 normalized media references and Phase 7 evidence/provenance conventions; Phase 9 consumes the result contract for presentation
Primary outputs: uncertainty-aware image manipulation assessment and provenance/reuse evidence panel

## 0. Verified provider capabilities and scope decisions

Official SerpApi, Sightengine, and ScrapeBadger documentation was reviewed for Phase 8. Current verified findings:

| Endpoint/capability | Documented input/output | Cost and limits | Phase 8 use |
|---|---|---|---|
| Existing normalized post media | Phase 3 maps media key, type, URL, preview URL, dimensions, duration, and alt text | Reuse cached post data; Phase 8 makes no ScrapeBadger request by default | Focal media reference and source metadata |
| SerpApi Google Lens: `GET https://serpapi.com/search.json?engine=google_lens&url=&type=` | Input image URL; returns `visual_matches`, source links, thumbnails, dimensions, and provider exact-match indicators | Free plan: 250 searches/month and 50/hour; exact-parameter provider cache is free for 1 hour. Plan/account quotas must be checked at implementation. | Primary visual reverse-image discovery |
| SerpApi uploaded-image flow | Upload through SerpApi Image API, pass returned `image_id` to Google Lens | Adds an upload step and sends image bytes to SerpApi; use only if URL-based search fails and consent/retention are approved | Optional fallback; not default |
| Sightengine: `POST https://api.sightengine.com/1.0/check.json` | Multipart image file, `models=deepfake,genai`, `api_user`, `api_secret`; response has `type.deepfake`, `type.ai_generated`, and `request.operations` | Free plan documents 2,000 operations/month, max 500/day. Actual `request.operations` is authoritative; combined-model cost must not be assumed. Pricing/account plan must be verified at implementation. | One combined assessment for face manipulation and full-image generation |
| Sightengine URL mode | `GET /1.0/check.json` with remote `url` and credentials | Docs put `api_user` and `api_secret` in request parameters; avoid this mode because secrets can appear in URL logs | Do not use in the app; use multipart upload after safe media retrieval |
| ScrapeBadger post detail/media metadata | Existing `/v1/twitter/tweets/tweet/{tweet_id}` cached result | Do not refetch for Phase 8 unless the report lacks media; any ScrapeBadger request must remain below the user's 100-credit per-request limit | Input source only |
| ScrapeBadger Bing Images | `/v1/bing/images?query=...` keyword search | Fixed 5 credits/request; does not accept an input image | Not used for reuse detection now that SerpApi Lens is selected |

Official references:

- [SerpApi Google Lens API](https://serpapi.com/google-lens-api)
- [SerpApi pricing](https://serpapi.com/pricing)
- [Sightengine Deepfake Detection](https://sightengine.com/docs/deepfake-detection)
- [Sightengine AI-generated Image Detection](https://sightengine.com/docs/ai-generated-image-detection)
- [Sightengine pricing](https://sightengine.com/pricing)
- [ScrapeBadger Bing Image Search](https://docs.scrapebadger.com/api-reference/endpoint/bing/images.md)

Sightengine distinguishes swapped/manipulated faces inside otherwise-real imagery (`deepfake`) from images generated in full (`genai`). The docs permit combining both models in one request. The `deepfake` result is `type.deepfake`; the generated-image result is `type.ai_generated`; provider operations are returned in `request.operations`. Provider guidance says scores above 0.5 generally indicate a positive result, but the UI must present raw scores and their meanings as model assessments, not certainty.

The under-100-credit requirement is for ScrapeBadger. Phase 8 normally reuses Phase 3 cache and makes zero ScrapeBadger calls. SerpApi usage is counted against monthly searches; Sightengine usage is counted in provider operations. Record each provider's own usage separately. Never convert SerpApi searches or Sightengine operations into ScrapeBadger credits.

Credential readiness: the local `.env.local` contains both Sightengine variable names with values; no value was printed or copied. `SERPAPI_API_KEY` is not configured in the local environment. Previously shared provider credentials should be rotated before any live use. No live provider request was made during implementation or tests. Secret values must never be written into docs, fixtures, browser code, request logs, or Git.

Prototype default: use cached media metadata first; explicitly select each photo to analyze; send the stored public image URL to SerpApi Lens; fetch eligible `pbs.twimg.com` image bytes through a restricted server-side downloader and submit them to Sightengine via multipart form; do not use ScrapeBadger Bing Images as a reverse-image substitute. The prototype computes SHA-256 for exact-file identity after safe retrieval. It does not calculate perceptual hashes or claim near-duplicate similarity; that remains deferred until a library and fixture-validated threshold are selected.

## 1. Separate the two media questions

### Deepfake or manipulation assessment

Estimate whether the supplied image has signals associated with synthetic generation or manipulation. A classifier output is a model assessment, not proof. A photo may be edited, compressed, cropped, generated, or miscaptioned; those are separate conditions.

### Image reuse and provenance

Find whether the same or visually similar image appeared in other indexed public sources, then compare dates, captions, crops, and context. A match proves reuse or similarity only to the degree of the matching method; it does not prove who created the image or whether the current caption is false.

Perceptual hashing is useful for duplicate/near-duplicate matching. It is not a deepfake detector.

## 2. Provider feasibility and data rights gate

Before provider integration:

1. Obtain and rotate `SERPAPI_API_KEY`, `SIGHTENGINE_API_USER`, and `SIGHTENGINE_API_SECRET`. Do not place them in client code, query logs, fixtures, chat exports, or Git.
2. Confirm the SerpApi account plan/quota in its dashboard. Public docs show a free plan with 250 searches/month and 50 successful searches/hour; exact-parameter cache results are free for one hour. Do not assume the user's account has this plan or remaining quota.
3. Confirm Sightengine account plan and API user ID. Public pricing documents 2,000 free operations/month, up to 500/day, and a 12 MB image limit; the response `request.operations` field is authoritative, especially when combining `deepfake,genai`.
4. Check X/ScrapeBadger, SerpApi, and Sightengine terms for media access, processing, result display, provider caching, deletion, and retention.
5. Verify the public image URL method with a sanitized fixture or provider sample. Use SerpApi's upload/image ID flow only if the public URL method fails and upload retention is acceptable.
6. Keep a no-provider fixture mode so automated tests make no external calls.
7. Confirm the user's current SerpApi search allowance and Sightengine operation allowance in the provider dashboards; published free-tier totals are reference values, not proof of remaining quota.

The feasibility record must answer these questions before implementation enters provider-dependent work:

- Does SerpApi resolve the stored `pbs.twimg.com` URL, and does its result contain source page, match kind, and dimensions for this image?
- Does Sightengine accept the downloaded file through multipart form with both models in one request, and what `request.operations` does that combined call consume on this account plan?
- Are the exact account quota, concurrency, daily/monthly remaining usage, pricing, and provider cache policy known before enabling refresh?
- Are originals or derived crops retained by the providers, for how long, and in which region?
- Does provider use permit processing this public post media and displaying provider results in this application?
- Is a SerpApi result marked `exact_matches` a search classification only, or can the source image itself be compared byte-for-byte? Treat it as provider-reported exact similarity, never as a cryptographic exact-file match.
- What does the user's current SerpApi plan show for Google Lens searches remaining this month, and is Google Lens enabled for the key?
- What does the user's current Sightengine plan show for operations remaining, and how many operations does a combined `deepfake,genai` image request consume?

Store the documentation URL, checked date, test method, request/response fixture, and unresolved items in `docs/provider-capability-matrix.md`. Never use an API key against an unverified endpoint.

If either external capability is unavailable, return `unavailable` for that subfeature and still provide the deterministic local duplicate-hash path where media bytes can lawfully be accessed.

## 3. Image acquisition and safe processing

Inputs are normalized media references from the focal post. The app must:

- accept only `https` URLs from explicitly supported public media hosts or use a provider fetch adapter;
- reject localhost, private IP ranges, link-local addresses, non-HTTP schemes, redirects to disallowed hosts, and unbounded content lengths;
- validate MIME type from bytes, not only the URL extension;
- enforce configurable byte, pixel, and decode-time limits to prevent decompression bombs;
- avoid forwarding X/ScrapeBadger credentials to media URLs;
- redact SerpApi `api_key` from request URLs in application logs, error messages, and traces;
- avoid persisting image bytes unless the user flow and provider terms require it;
- store a content hash and minimal media metadata; delete temporary files/objects after the configured TTL;
- never place raw image bytes or signed storage URLs in logs.

These are security and retention controls, not inference signals.

### Acquisition decision tree

1. For SerpApi Google Lens, pass the stored public media URL as the image `url` parameter. SerpApi's key is a query parameter; redact the full URL from logs and traces.
2. For Sightengine, use documented multipart upload with media bytes, `models=deepfake,genai`, and credentials in the POST body. Do not use the documented GET remote-URL mode because it places credentials in URL parameters.
3. Fetch only the existing normalized media URL from the supported X image host via an isolated server-side media-fetcher with redirect checks, DNS/IP validation at every hop, byte/pixel/time limits, and MIME validation.
4. If safe and permitted acquisition is unavailable, keep the metadata-only panels and return `unavailable`; do not weaken network protections to make the demo work.
5. Never fetch an arbitrary URL supplied by a user. The only eligible media reference is one already present in the session-owned normalized post.

Sightengine's published image limit is 12 MB. Reject larger inputs before transmission. The normalized post's media URL may contain query parameters; never include it in application logs or error messages.

### Media scope

- Phase 8 prototype supports `photo` media only.
- `video`, `animated_gif`, and unknown media types return an explicit unsupported-media result unless a verified provider supports them.
- No frame extraction is included in the initial implementation; video assessment would require its own provider contract, frame sampling policy, cost budget, and tests.
- Keep media URL, preview URL, and page URL as distinct fields. A thumbnail match must not be called an original-image match.

## 4. Analysis pipeline

Implement provider-independent media contracts and orchestration under `lib/analysis/media/`:

1. Resolve image dimensions, MIME type, byte length, EXIF metadata where safe, and a cryptographic content hash.
2. Compute a perceptual hash and optional crop/resize variants for exact/near duplicate candidate matching.
3. Call Sightengine once per selected image with `models=deepfake,genai`; retain separate raw `deepfake` and `ai_generated` values and the actual `request.operations` count.
4. Call SerpApi Google Lens once per selected image URL with `engine=google_lens`, `url`, and `type=all`; use `visual_matches` and provider exact-match indicators to find candidate pages.
5. Canonicalize candidate URLs/domains, deduplicate results, and collect source title, image URL, page URL, visible publication date, and retrieval time.
6. Compare candidate visual similarity only using SerpApi's explicit match fields or validated local perceptual hash; keep the provider's `exact_matches` indicator separate from local SHA-256 equality.
7. Show earliest **observed indexed result**, not “original image date,” unless primary source metadata independently supports that conclusion.
8. Separate `deepfake_assessment` from `image_reuse` results and keep the provenance evidence shared through stable media/evidence IDs.

Never use one classifier's score as the sole outcome. If the provider cannot explain calibration or output meaning, show it as an uncalibrated provider score and suppress categorical language.

Sightengine documents `deepfake` as face manipulation within otherwise-real content and `genai` as full-image generation; store both separately. Its provider guidance says values over 0.5 generally indicate positive signals, but the application should show model scores and caveats rather than treating that threshold as a definitive truth boundary.

### Reuse match classes

Use precise labels based on actual evidence:

- `exact_file_match`: cryptographic content hashes match;
- `provider_exact_match`: SerpApi Google Lens marks the candidate as an exact match; this is a provider label and not local byte-for-byte verification;
- `visual_match`: SerpApi Google Lens returns the candidate as a visual match;
- `near_duplicate_match`: local perceptual hashes meet a threshold validated against fixtures;
- `no_match_in_provider_coverage`: provider returned no candidate for the supplied query/input;
- `unavailable`: image bytes or provider access was unavailable.

Only exact-file, provider-exact, visual-match, or fixture-validated near-duplicate statuses appear as image matches, each clearly identifying its evidence method. Search position is not a confidence score. Bing/DuckDuckGo keyword search is not part of the selected reuse workflow.

### No fabricated similarity threshold

Before exposing a perceptual-hash distance as a match, establish it against resized, compressed, cropped, color-adjusted, and unrelated fixture images. Record algorithm and version. If no threshold has a meaningful false-match profile, expose a raw distance as experimental information and leave match status `insufficient_search_coverage` rather than claiming a match.

## 5. Result contracts and persistence

Add versioned schemas in `lib/contracts/media-assessment.ts`.

`DeepfakeAssessment`:

- status: `assessment_available`, `mixed_signals`, `insufficient_data`, `unavailable`;
- provider/model and version;
- `deepfakeScore` and `aiGeneratedScore` as separate nullable values;
- Sightengine request ID, actual `request.operations`, and response timestamp;
- confidence/semantics documented separately for each model;
- assessed condition labels, if explicitly supported by provider;
- input media hash and dimensions;
- evidence references and limitations;
- no definitive true/false authenticity boolean.

`ImageReuseAssessment`:

- status: `matches_found`, `no_matches_found`, `insufficient_search_coverage`, `unavailable`;
- exact/near-match count;
- match method and similarity score;
- each match's page URL, image URL when allowed, domain, observed publication date, retrieval time, and caption/context excerpt;
- SerpApi match method/type, position, source, source URL, image URL, dimensions, thumbnail URL, and exact-match indicator;
- SerpApi search ID and cached/fresh state, with no API key in provenance;
- earliest observed indexed date with a label that it is not necessarily the original creation date;
- source coverage and search provider provenance.

Persist to existing `deepfake` and `image_reuse` feature rows plus evidence records. Add a migration only for required columns/tables, not for optional image bytes. Use Supabase Storage only if the verified workflow requires uploads and retention/deletion rules are implemented.

Add an optional shared `media_assessment_runs` row only if feature JSONB cannot preserve the required audit. Its record should contain report/media IDs, media content hash, provider/method/version, endpoint, request parameters, status, actual credit/cost, cache key/hit, fetched time, expiry, and limitations. Store no bytes or signed media URL in the run row. The two analysis feature rows remain separate so the UI can show manipulation assessment and reuse/provenance independently.

## 6. API and UX behavior

- `POST /api/reports/:reportId/media/analyze` accepts an explicit `cached` or `refresh` action and media index/ID.
- Session scope is mandatory; the endpoint reads media only from the session-owned normalized report.
- Before a refresh, show the selected media and the provider/cost information available from the configured adapter.
- `GET /api/reports/:reportId` returns the two media assessments and source-linked matches.
- UI distinguishes “AI manipulation assessment” from “where this image appeared.”
- Show original image with alt text and a visible “assessment is uncertain” explanation.
- Each reuse result opens the source page; show date quality and whether the date came from page metadata, provider index, or unknown.
- If the same media is in several posts, show a reuse relationship without assigning intent.
- Distinguish SerpApi `exact_matches` and `visual_matches` labels from local cryptographic/perceptual-hash match results.
- Keep `No matches in this provider's indexed coverage` separate from `No reverse-image search was available`.
- If the post contains multiple photos, require an explicit selection or a clear user-confirmed `analyze all` action with a preflight cost summary.

## 7. Cache, cost, retention, and failure behavior

- Cache hashes by image content hash and analyzer version.
- Cache Sightengine assessments by content hash, models list, provider/model version, and settings.
- Cache SerpApi Lens responses by media URL/hash and every Lens parameter (`type`, locale/country, crop options). Keep local cache for 24 hours; allow SerpApi's identical-query cache for one hour; do not set `no_cache=true` by default.
- Record Sightengine `request.operations` and SerpApi search count/plan usage separately. Do not convert either into ScrapeBadger credits.
- Check per-provider quota before each action where the provider offers a remaining-usage signal. When no live remaining quota is available, show the documented plan limits and the expected number of requests before proceeding.
- Before analyzing N selected photos, disclose up to N SerpApi searches and N Sightengine requests; reduce those counts for provider/app cache hits. Sightengine's combined-model operation charge is not assumed; record actual `request.operations`.
- If SerpApi's image upload/image ID fallback is used, disclose and audit the upload step separately from the subsequent Google Lens search; it is not part of the default one-search estimate.
- SerpApi's documented free-tier limit is 250 searches/month and 50/hour; exact cached searches may be free for one hour. Check actual account quota before deployment and do not force `no_cache=true` by default.
- Sightengine's documented free tier is 2,000 operations/month, max 500/day, with an image maximum of 12 MB; check actual account allowance and use returned operation counts.
- Phase 8 should make no ScrapeBadger request when the source post/media is cached. If a missing post refetch is explicitly requested, keep each ScrapeBadger request under 100 credits, record `X-Credits-Used`, and reject/anomaly-report actual values above 99; do not convert SerpApi searches or Sightengine operations into ScrapeBadger credits.
- Do not run several provider calls behind a single user action without showing the number of requests and the corresponding provider-specific usage first.
- Store provider request audits without image bytes or auth headers.
- Use a user-selected refresh. Repeated cached analysis must not call the provider again.
- If media is inaccessible, unsupported, or expired, return unavailable and retain post analysis.
- If a provider fails, do not convert failure into “not manipulated” or “no reuse found.”
- If no public image results are returned, say “No matches found in this provider's indexed coverage,” not “image never appeared before.”

## 8. Test plan and acceptance

Fixtures include JPEG/PNG/WebP samples with known hashes, duplicate/cropped variants, EXIF/no-EXIF cases, and mocked provider matches. Do not include sensitive or non-consensual material.

| ID | Setup | Expected result |
|---|---|---|
| IMG-01 | Same file with renamed URL | Same cryptographic/perceptual hashes |
| IMG-02 | Resized/compressed copy | Near-duplicate candidate, not exact hash match |
| IMG-03 | Different image with same file extension | MIME sniffing detects actual content |
| IMG-04 | URL redirects to localhost/private range | Fetch rejected before any request to private target |
| IMG-05 | Image has huge dimensions or invalid decode | Safe failure with resource limitation |
| IMG-06 | Sightengine returns scores with request operation count | Store `type.deepfake`, `type.ai_generated`, and actual `request.operations` separately |
| IMG-06a | One model field is missing in a successful Sightengine response | Preserve the other score; mark missing model result unavailable |
| IMG-07 | Provider timeout/402/429 | Unavailable/mixed state, never “authentic” |
| IMG-08 | SerpApi returns exact and visual matches | Preserve match type, source URL, image URL, dimensions, and search ID |
| IMG-09 | SerpApi returns no matches | State limited search coverage, not proof of originality |
| IMG-10 | SerpApi returns repeated source page | Deduplicate by canonical page URL and image URL while preserving all match evidence |
| IMG-11 | Cache hit | Zero provider calls and no new credits |
| IMG-12 | Temporary upload expires | Bytes deleted; hash and permitted assessment metadata retained |
| IMG-13 | SerpApi returns exact/visual match page | Match remains provider-reported; no claim that publication date is original creation |
| IMG-14 | Sightengine combined-model call succeeds | One call; actual operation count persisted and both model scores retained |
| IMG-15 | SerpApi quota exhausted or 429 | No retry loop; show cached result and remaining provider status if available |
| IMG-16 | Video/GIF input with photo-only provider | Feature reports unsupported type without a paid call |
| IMG-17 | Multiple images on one post | No image is sent until one image or explicit all-media action is selected |
| IMG-18 | SerpApi result has `exact_matches=false` and no meaningful visual evidence | Do not label exact reuse; retain as a low-confidence visual candidate or omit by ruleset |
| IMG-19 | API key is present in query string during request | Redaction prevents key from appearing in app logs, traces, errors, or persisted audits |
| IMG-20 | Sightengine credentials are missing either API user or secret | Integration is unavailable before any provider request |

Complete when Sightengine and SerpApi integrations use their verified schemas; Sightengine's two credentials are configured server-side; actual operations/search usage is recorded; results are cached and source-linked; no result overstates originality/authenticity; any ScrapeBadger request remains below 100 credits (Phase 8 normally makes none); upload/fetch security passes; and automated tests make zero paid calls.

## 9. Implementation sequence

### Step 1 — Verify account readiness and rotate credentials

Rotate credentials previously shared in chat before live use. Sightengine's `SIGHTENGINE_API_USER` and `SIGHTENGINE_API_SECRET` are configured in the local server environment. Configure a rotated `SERPAPI_API_KEY` server-side. Confirm current SerpApi monthly search quota and Sightengine operation quota in their dashboards before any live test. Never print credentials or full SerpApi URLs in logs.

### Step 2 — Freeze contracts and fixture corpus

Add versioned Zod contracts and small, licensed/synthetic fixtures for exact duplicates, resized/compressed copies, crops, color shifts, and unrelated images. Include source URL/date provenance examples. Verify fixtures can be used in CI and contain no user media.

### Step 3 — Implement safe media descriptor, restricted fetch, and hashing

Create a server-only media adapter that receives media only from a session-owned normalized report. Fetch from `pbs.twimg.com` only, validate redirects and resolved IPs, enforce the 12 MB Sightengine limit, sniff supported image MIME, and validate decoded pixel dimensions before processing. Use SHA-256 for local exact-file identity. Add perceptual hashes only after selecting and pinning the processing library and validating thresholds on fixtures.

### Step 4 — Implement provider-specific cache and usage audit

Cache by media content hash/URL + operation + provider/model + settings version. Use distinct caches for Sightengine assessments and SerpApi Lens results. Record Sightengine operations and SerpApi search counts separately. Confirm cache hits cause zero provider usage and that logs/audits redact credentials and signed media URL query strings.

### Step 5 — Add SerpApi Google Lens reverse-image discovery

Call SerpApi `engine=google_lens` with the stored media URL, `type=all`, and chosen locale. Preserve `visual_matches`, source metadata, dimensions, and provider exact-match flags. Do not force refresh; provider exact-query cache is free for one hour. Each distinct search consumes one search from the account plan, so provide a user-visible one-image preflight and explicit analyze action.

### Step 6 — Add Sightengine combined deepfake and AI-generated assessment

POST multipart bytes to `/1.0/check.json` with `models=deepfake,genai` and server-only API user/secret. Validate response shape and persist `type.deepfake`, `type.ai_generated`, `request.id`, timestamp, and actual `request.operations`. If one model fails/missing, keep the other and mark the missing sub-result unavailable. Display the two model outputs separately.

### Step 7 — Persistence and session-scoped route

Implement `POST /api/reports/:reportId/media/analyze` with the operation and media key. Read only media from the session-owned cached report; never accept a caller-provided arbitrary URL. Persist separate `deepfake` and `image_reuse` features, one per-provider request audit, source provenance, cache key, usage data, and limitations.

### Step 8 — Failure handling and quota UX

Before execution, show how many SerpApi searches and Sightengine operations are expected, based on selected photos; use exact usage from previous calls/cache when available. Explain plan quotas when exact remaining usage cannot be read. No provider refresh happens on page load. Handle SerpApi quota errors and Sightengine error codes without automatic retries.

### Step 9 — UI-ready response and tests

Return two Sightengine scores, SerpApi visual/exact matches, source citations, coverage, both provider usage measures, cache state, and limitations. Test with mocks and fixtures; do not make live paid requests in CI. Manually inspect that provider matches are not worded as original-image creation or claim-truth evidence.

## 10. Implementation status

Implemented in prototype v1:

- `lib/contracts/media-assessment.ts` defines versioned Sightengine, Google Lens, media processing, match, cache, and provider-usage contracts.
- `lib/server/media-fetcher.ts` accepts only HTTPS `pbs.twimg.com` image URLs from normalized, session-owned media; resolves and pins public IP addresses, rejects redirects, enforces the 12 MiB and 40-million-pixel limits, sniffs JPEG/PNG/WebP signatures, and hashes bytes in memory. It does not persist image bytes or perform full local decoding.
- `lib/server/media-providers.ts` implements Sightengine multipart `deepfake,genai` assessment and SerpApi Google Lens lookup. Credentials are sent only to provider endpoints and are not included in result objects, error strings, database rows, or logs.
- `POST /api/reports/:reportId/media/analyze` accepts only `cached` or `refresh` plus a media index. It reads selected media from the session-owned Phase 3 cache and never accepts an arbitrary URL. Each provider is called at most once for one selected photo; provider failures are independent and do not become negative results.
- `media_assessment_runs` (migration `0007_media_assessment.sql`) stores provider-specific normalized results, IDs, actual operation/search counts, status, hashes, and expiry. It stores no media bytes or original signed media URL. Fresh provider results are reused for 24 hours; failures are cached for five minutes; cached analysis can load saved results without a provider call.
- The report workspace shows per-photo selection, explicit refresh disclosure, separate deepfake and AI-generated scores, Google Lens source matches and date quality, cache state, provider usage, and uncertainty/coverage limitations. Video/GIF items are marked unsupported without paid calls.
- Exact local file reuse is limited to SHA-256 equality between media items previously assessed in the same report. No perceptual hash, near-duplicate, originality, or authenticity conclusion is implemented.

Direct uploads are supported at `POST /api/media/analyze` from the Visual forensics page. The endpoint initializes or reuses an analysis session, enforces same-origin requests, validates JPEG/PNG/WebP signatures and dimensions, and caps the body at 12 MiB plus multipart overhead. It processes bytes in memory without storing the file. Sightengine can assess images up to its documented 12 MB limit. SerpApi's Image API accepts uploads up to 500 KB; larger files still receive Sightengine analysis but report reverse-image search as unavailable. A successful SerpApi upload creates a provider-side image ID that expires after 10 minutes, followed by one Google Lens search. The UI discloses these provider transfers before the user submits and labels the earliest returned date as an indexed result date, not image creation history. Upload results are not persisted by the app; another Analyze action makes new provider requests.

Sightengine and SerpApi credentials are read from server environment variables and are no longer embedded in tracked runtime config. Do not use previously committed provider credentials for live verification; rotate them and configure the replacements in the server environment first. Direct-upload verification currently uses the bundled JPEG image with mocked provider responses; no live provider calls were made.

Verification on 28 November 2026: focused Phase 8 tests passed (17 tests) and TypeScript passed. Tests mock provider requests and use synthetic image bytes. No live Sightengine, SerpApi, or ScrapeBadger request was made. The SerpApi adapter remains unavailable until a rotated `SERPAPI_API_KEY` is configured. The migration must be applied to Supabase before provider results can be persisted.
