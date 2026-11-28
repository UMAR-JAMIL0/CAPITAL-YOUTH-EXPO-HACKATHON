# Phase 8 — Deepfake Assessment and Image Reuse

Status: Detailed implementation plan; Bing keyword-image-search capability verified, reverse-image and deepfake capabilities unverified
Last reviewed: 28 November 2026
Estimated effort: 12–18 focused hours after provider and media-access feasibility checks
Depends on: Phase 3 normalized media references and Phase 7 evidence/provenance conventions; Phase 9 consumes the result contract for presentation
Primary outputs: uncertainty-aware image manipulation assessment and provenance/reuse evidence panel

## 0. Verified provider capabilities and scope decisions

ScrapeBadger's official endpoint documentation was reviewed for Phase 8. Current verified findings:

| Endpoint/capability | Documented input/output | Cost and limits | Phase 8 use |
|---|---|---|---|
| Existing normalized post media | Phase 3 already maps media key, type, URL, preview URL, width, height, duration, and alt text from tweet detail | Reuse the cached post result; no new ScrapeBadger call | Primary media reference and metadata |
| `GET /v1/bing/images?query=&market=&count=&safe_search=` | Text query; full image URL, thumbnail URL, source page URL/domain, dimensions | Documentation states a fixed 5 credits/request. `count` is documented but no explicit range was found. Actual `X-Credits-Used` remains authoritative. | Keyword-based candidate discovery only; not visual reverse-image matching |
| `GET /v1/duckduckgo/images?query=&...` | Text query; image and source-page results with filters | Documentation states 5 credits/request and 100 results/page; optional fallback only after response contract review | Keyword candidate discovery only |
| `POST /v1/ebay/search/by-image` | Image-based product search | Retail catalog scope, not general public-web provenance | Exclude from evidence about public image reuse |
| Deepfake/manipulation classifier | No verified Makerend image API contract in this repository | Pricing, input, calibration, retention, and output semantics unknown | Do not call until provider feasibility passes |
| General reverse-image search | No verified ScrapeBadger visual reverse-search endpoint found in the reviewed docs | Provider and pricing unknown | Do not describe Bing/DuckDuckGo keyword matches as reverse-image matches |

Official ScrapeBadger reference: [Bing Image Search](https://docs.scrapebadger.com/api-reference/endpoint/bing/images.md). The endpoint does not document an image upload or input-image parameter. Searching using OCR/alt-text/caption words can produce related candidates, but those candidates are not proof that the uploaded image appeared on the source page.

The user's under-100-credit requirement applies per paid ScrapeBadger request. Bing Image Search is documented as 5 credits per request; Phase 8 must still store the actual credit header and reject/anomaly-report any request whose returned `X-Credits-Used` exceeds 99. The charge cannot be undone if a provider unexpectedly reports an overage after completing a request.

Prototype default: use cached media metadata first; make keyword image search an explicit user-selected action; provide exact/near-duplicate local matching only if media bytes can be fetched lawfully and safely; show deepfake assessment and visual reverse search as `unavailable` until providers are verified.

## 1. Separate the two media questions

### Deepfake or manipulation assessment

Estimate whether the supplied image has signals associated with synthetic generation or manipulation. A classifier output is a model assessment, not proof. A photo may be edited, compressed, cropped, generated, or miscaptioned; those are separate conditions.

### Image reuse and provenance

Find whether the same or visually similar image appeared in other indexed public sources, then compare dates, captions, crops, and context. A match proves reuse or similarity only to the degree of the matching method; it does not prove who created the image or whether the current caption is false.

Perceptual hashing is useful for duplicate/near-duplicate matching. It is not a deepfake detector.

## 2. Provider feasibility and data rights gate

Before paid integration:

1. Verify the Makerend official image-assessment API/skill and exact input/output schema, supported file types, size limits, confidence semantics, price/usage headers, data retention, and whether remote URLs or uploaded bytes are accepted.
2. Verify a public-web image search provider and endpoint. Do not assume ScrapeBadger Twitter search indexes arbitrary public images or provides reverse-image search.
3. Check X/ScrapeBadger and image-provider terms for image download, transformation, retention, and display permissions.
4. Prefer provider-hosted URL ingestion or short-lived upload storage where permitted. Document where image bytes travel and when they are deleted.
5. Keep a no-provider fixture mode so all UI and test work avoids paid calls.

The feasibility record must answer these questions before implementation enters provider-dependent work:

- Does the deepfake provider accept a remote media URL, multipart upload, or base64 bytes?
- Which source image variants are supported (photo only, or video/GIF frames too)?
- Does output distinguish AI-generated, face-swap, edited, and otherwise manipulated images, or only return a generic score?
- Is the score calibrated, and what do its threshold/confidence values mean?
- Are originals or derived crops retained by the provider, for how long, and in which region?
- Is any visual reverse-image API available, and does it accept bytes or an image URL rather than query text?
- What are the exact credits, currency charges, per-request caps, rate limits, usage headers, and cache rules?
- Does provider use permit the user's public post image to be processed and the result to be displayed in this app?

Store the documentation URL, checked date, test method, request/response fixture, and unresolved items in `docs/provider-capability-matrix.md`. Never use an API key against an unverified endpoint.

If either external capability is unavailable, return `unavailable` for that subfeature and still provide the deterministic local duplicate-hash path where media bytes can lawfully be accessed.

## 3. Image acquisition and safe processing

Inputs are normalized media references from the focal post. The app must:

- accept only `https` URLs from explicitly supported public media hosts or use a provider fetch adapter;
- reject localhost, private IP ranges, link-local addresses, non-HTTP schemes, redirects to disallowed hosts, and unbounded content lengths;
- validate MIME type from bytes, not only the URL extension;
- enforce configurable byte, pixel, and decode-time limits to prevent decompression bombs;
- avoid forwarding X/ScrapeBadger credentials to media URLs;
- avoid persisting image bytes unless the user flow and provider terms require it;
- store a content hash and minimal media metadata; delete temporary files/objects after the configured TTL;
- never place raw image bytes or signed storage URLs in logs.

These are security and retention controls, not inference signals.

### Acquisition decision tree

1. If the configured deepfake/reverse-search provider accepts a public image URL and its terms allow it, pass the URL through the provider adapter without downloading it in the application.
2. Otherwise, if the provider requires bytes and media-host retrieval is explicitly permitted, use an isolated media-fetch service with an allowlisted hostname, redirect checks, DNS/IP validation at every hop, a strict byte ceiling, and image decode timeouts.
3. If safe and permitted acquisition is unavailable, keep the metadata-only panels and return `unavailable`; do not weaken network protections to make the demo work.
4. Never fetch an arbitrary URL supplied by a user. The only eligible media reference is one already present in the session-owned normalized post.

### Media scope

- Phase 8 prototype supports `photo` media only.
- `video`, `animated_gif`, and unknown media types return an explicit unsupported-media result unless a verified provider supports them.
- No frame extraction is included in the initial implementation; video assessment would require its own provider contract, frame sampling policy, cost budget, and tests.
- Keep media URL, preview URL, and page URL as distinct fields. A thumbnail match must not be called an original-image match.

## 4. Analysis pipeline

Implement provider-independent media contracts and orchestration under `lib/analysis/media/`:

1. Resolve image dimensions, MIME type, byte length, EXIF metadata where safe, and a cryptographic content hash.
2. Compute a perceptual hash and optional crop/resize variants for exact/near duplicate candidate matching.
3. Run the verified deepfake/manipulation provider, preserving provider/model version, raw score, threshold semantics, and supported image conditions.
4. Query the verified image-search provider using the original image or permitted derivative.
5. Canonicalize candidate URLs/domains, deduplicate results, and collect source title, image URL, page URL, visible publication date, and retrieval time.
6. Compare image similarity using the provider match score and local perceptual hash when available.
7. Show earliest **observed indexed result**, not “original image date,” unless primary source metadata independently supports that conclusion.
8. Separate `deepfake_assessment` from `image_reuse` results and keep the provenance evidence shared through stable media/evidence IDs.

Never use one classifier's score as the sole outcome. If the provider cannot explain calibration or output meaning, show it as an uncalibrated provider score and suppress categorical language.

### Reuse match classes

Use precise labels based on actual evidence:

- `exact_file_match`: cryptographic content hashes match;
- `near_duplicate_match`: perceptual hashes or a verified image-search provider match meet a documented threshold;
- `keyword_candidate`: Bing/DuckDuckGo text query returns a page/image candidate but no visual similarity was computed;
- `no_match_in_provider_coverage`: provider returned no candidate for the supplied query/input;
- `unavailable`: image bytes or provider access was unavailable.

Only exact-file or visually verified near-duplicate results appear in the reuse-results list. Keyword candidates appear in a separate contextual-candidates list and must not be described as the same image.

### No fabricated similarity threshold

Before exposing a perceptual-hash distance as a match, establish it against resized, compressed, cropped, color-adjusted, and unrelated fixture images. Record algorithm and version. If no threshold has a meaningful false-match profile, expose a raw distance as experimental information and leave match status `insufficient_search_coverage` rather than claiming a match.

## 5. Result contracts and persistence

Add versioned schemas in `lib/contracts/media-assessment.ts`.

`DeepfakeAssessment`:

- status: `assessment_available`, `mixed_signals`, `insufficient_data`, `unavailable`;
- provider/model and version;
- score nullable, confidence/semantics documented;
- assessed condition labels, if explicitly supported by provider;
- input media hash and dimensions;
- evidence references and limitations;
- no definitive true/false authenticity boolean.

`ImageReuseAssessment`:

- status: `matches_found`, `no_matches_found`, `insufficient_search_coverage`, `unavailable`;
- exact/near-match count;
- match method and similarity score;
- each match's page URL, image URL when allowed, domain, observed publication date, retrieval time, and caption/context excerpt;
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
- Show keyword candidates separately from exact/near-duplicate visual matches; include a short label explaining that text search found the candidate.
- Keep `No matches in this provider's indexed coverage` separate from `No reverse-image search was available`.
- If the post contains multiple photos, require an explicit selection or a clear user-confirmed `analyze all` action with a preflight cost summary.

## 7. Cache, cost, retention, and failure behavior

- Cache hashes by image content hash and analyzer version.
- Cache provider assessments by image content hash, provider/model, and relevant settings.
- Cache reverse-image-search responses separately from deepfake assessment.
- Record actual provider usage/cost headers. Missing cost remains unknown.
- For every ScrapeBadger call, show the documented cost before the request when available, preserve all parameters, record `X-Credits-Used`, and reject/anomaly-report actual values above 99 credits per request. Bing image text search is documented at 5 credits per request; this fixed-price documentation is the basis for staying below 100, not the number of result items.
- Do not run several keyword queries behind a single user action without showing the number of requests and documented total first. A 5-credit endpoint called 20 times is 20 separately billed requests.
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
| IMG-06 | Provider returns score but no calibration semantics | Non-categorical uncalibrated result |
| IMG-07 | Provider timeout/402/429 | Unavailable/mixed state, never “authentic” |
| IMG-08 | Search returns older indexed match | Show “earliest observed indexed result,” cite page and date provenance |
| IMG-09 | Search returns no matches | State limited search coverage, not proof of originality |
| IMG-10 | Search result repeats same underlying page | Deduplicated match record |
| IMG-11 | Cache hit | Zero provider calls and no new credits |
| IMG-12 | Temporary upload expires | Bytes deleted; hash and permitted assessment metadata retained |
| IMG-13 | Bing keyword query returns an image candidate with unrelated visual content | Candidate remains `keyword_candidate`, never `near_duplicate_match` |
| IMG-14 | Bing image call reports documented 5-credit usage | Actual usage is stored as 5 with endpoint and query parameters |
| IMG-15 | Provider reports more than 99 credits | Result is rejected, anomaly is audited, and user sees a safe provider error |
| IMG-16 | Video/GIF input with photo-only provider | Feature reports unsupported type without a paid call |
| IMG-17 | Multiple images on one post | No image is sent until one image or explicit all-media action is selected |
| IMG-18 | Reuse result is based only on a source page text query | UI places it in contextual candidates, not verified visual reuse |

Complete when the deepfake provider and true visual reverse-search provider have verified contracts or their panels explicitly report unavailable; Bing keyword candidates remain distinct from visual matches; all external results are source-linked; no result overstates originality/authenticity; each ScrapeBadger request is documented/observed below 100 credits; upload/fetch security passes; and automated tests make zero paid calls.

## 9. Implementation sequence

### Step 1 — Finish provider capability review

Update the provider matrix with official documentation for deepfake assessment, image-byte handling, visual reverse search, per-request costs, and retention. Record `Bing Images = keyword search only, fixed 5 credits/request`; do not classify it as reverse search. If no true reverse-image provider is selected, plan the feature status as unavailable while implementing local duplicate checks only where lawful.

### Step 2 — Freeze contracts and fixture corpus

Add versioned Zod contracts and small, licensed/synthetic fixtures for exact duplicates, resized/compressed copies, crops, color shifts, and unrelated images. Include source URL/date provenance examples. Verify fixtures can be used in CI and contain no user media.

### Step 3 — Implement safe media descriptor and content hashing

Create a server-only media adapter that receives media only from a session-owned normalized report. Validate provider host/redirects and image MIME/size before decoding. Use SHA-256 for exact-file identity. Add perceptual hashes only after selecting and pinning the processing library and validating thresholds on fixtures.

### Step 4 — Implement local cache and credit audit

Cache by media content hash + operation + provider/model + settings version. Use separate keys for deepfake inference, keyword candidates, and visual reverse search. Record actual credits/cost independently per endpoint. Test that cache hits are zero-new-credit and the under-100 policy rejects an overage response.

### Step 5 — Add documented Bing keyword candidates (optional enrichment)

Add `ScrapeBadgerClient.searchBingImages(query, options)` for `/v1/bing/images` using documented query, market, count, and safe-search parameters. Preserve caller options; document that the official page provides no range for `count`, so use a requested value that has been confirmed against provider docs/account policy and keep fixed documented request price 5 as estimate. Search terms must come from user-confirmed caption, alt text, OCR, or extracted context, and results remain contextual candidates.

### Step 6 — Add deepfake provider adapter only after verification

Define an internal interface with provider, supported input mode, maximum file bytes, model version, raw score, score semantics, actual cost, and retention metadata. Implement a mock adapter first. Add the selected provider only after its documented capabilities, legal/data handling, and credit limits are reviewed.

### Step 7 — Implement reverse-image provider adapter or explicit unavailable state

Create the provider interface and contract. Do not route Bing Images into this interface as visual reverse search. If no compliant provider is selected, return `unavailable` for reverse image search while preserving exact/near duplicate comparisons available from local cached samples.

### Step 8 — Persistence and routes

Implement `POST /api/reports/:reportId/media/analyze` with session ownership and an explicit operation selector: `cached`, `deepfake`, `keyword_candidates`, `reverse_image`, or `all_selected`. Require the body to identify stored media by key/index, not submit an arbitrary external URL. Persist `deepfake` and `image_reuse` separately, plus a per-request audit.

### Step 9 — UI-ready response and tests

Return assessment, matches/candidates, coverage, sources, per-request cost, cache state, and limitations. Test all states with fixtures, run TypeScript/Vitest/security audit, and manually check that keyword candidates are not presented as visual matches.
