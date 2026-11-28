# Phase 8 — Deepfake Assessment and Image Reuse

Status: Planned; image-assessment and public image-search provider capabilities are unverified
Estimated effort: 10–16 focused hours after provider and media-access feasibility checks
Depends on: Phase 3 normalized media references, Phase 7 evidence/provenance conventions, Phase 9 media panel integration
Primary outputs: uncertainty-aware image manipulation assessment and provenance/reuse evidence panel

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

## 6. API and UX behavior

- `POST /api/reports/:reportId/media/analyze` accepts an explicit `cached` or `refresh` action and media index/ID.
- Session scope is mandatory; the endpoint reads media only from the session-owned normalized report.
- Before a refresh, show the selected media and the provider/cost information available from the configured adapter.
- `GET /api/reports/:reportId` returns the two media assessments and source-linked matches.
- UI distinguishes “AI manipulation assessment” from “where this image appeared.”
- Show original image with alt text and a visible “assessment is uncertain” explanation.
- Each reuse result opens the source page; show date quality and whether the date came from page metadata, provider index, or unknown.
- If the same media is in several posts, show a reuse relationship without assigning intent.

## 7. Cache, cost, retention, and failure behavior

- Cache hashes by image content hash and analyzer version.
- Cache provider assessments by image content hash, provider/model, and relevant settings.
- Cache reverse-image-search responses separately from deepfake assessment.
- Record actual provider usage/cost headers. Missing cost remains unknown.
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

Complete when each media feature has a verified provider or an explicit unavailable state, all external matches are source-linked, no result overstates originality/authenticity, upload/fetch security passes, and tests make zero paid provider calls.

