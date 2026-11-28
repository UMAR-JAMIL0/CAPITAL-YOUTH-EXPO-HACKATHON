# Remaining Features — Integrated Implementation Plan

Status: Planning baseline after Phase 7 prototype
Owner: Solo developer
Last reviewed: 28 November 2026
Estimated remaining effort: 34–51 focused hours, plus 2–4 hours if Phase 6 query-builder/refresh UX is included

This plan joins the remaining Phase 6–10 work into an executable order. It reflects the current repository: Phase 7 has a server-side claim extraction/search/review prototype, but its user workflow still needs the investigation UI; Phase 8 now targets SerpApi Google Lens and Sightengine; Phase 6, Phase 9, and Phase 10 are not implemented.

## 1. Current State

| Work area | Current state | Remaining work |
|---|---|---|
| Phase 6 — Narrative evolution | Detailed plan exists; no analyzer, API, or UI implementation | Snapshot-based timeline, topic clusters, route, cache coverage, tests |
| Phase 7 — Claim verification | Contracts, deterministic extraction, ScrapeBadger Bing source discovery, manual relation review, persistence, routes, migration, and tests exist | Integrate into report UI; verify migration in the target Supabase project; keep generated/automated claim entailment out until a provider contract is verified |
| Phase 8 — Deepfake and image reuse | Provider-specific plan exists; no implementation | Sightengine `deepfake,genai`, SerpApi Google Lens, secure media fetch, caching, audit, tests; obtain missing Sightengine `api_user` |
| Phase 9 — Investigation UI and history | Home page remains a placeholder; report APIs exist | Real post/profile workflows, feature panels, accessible graph/timeline, claim review, media results, history |
| Phase 10 — Deployment and demo validation | Plan only | Hosting/Supabase setup, migrations, secrets, policy/retention review, staged demo and rollback rehearsal |

## 2. Implementation Order

Build the report shell and shared client contracts before feature-specific views. Complete Phase 6's provider-independent analyzer first, wire Phase 7 into the report client next, then implement Phase 8 services and adapters. Finish by integrating the feature views in Phase 9 and validating the deployed workflow in Phase 10.

```text
Phase 6 analysis + snapshots ─┐
Phase 7 claim API ────────────┼─> Phase 9 report workspace/history ─> Phase 10 deployment/demo
Phase 8 media services ──────┘
```

Phase 9 can build its shell and reusable panels while Phases 6 and 8 are underway, but feature panels should bind to the finalized Zod contracts. Do not block the report shell on an unverified model provider: unavailable feature states are valid results.

## 3. Cross-Phase Rules

### Provider requests and costs

- Use normalized Phase 3/5 caches first. Cache-only analysis must make zero paid calls.
- A ScrapeBadger Twitter request must be designed to remain below 100 credits. For documented base-plus-returned-item operations, request no more than 98 items when the endpoint has a documented `count` parameter, yielding a documented estimate no higher than 99 credits. Do not auto-paginate or retry. Preserve actual `X-Credits-Used`; if it reports more than 99, reject the result for analysis and record an anomaly. The response guard cannot reverse a completed provider charge.
- Where ScrapeBadger has no documented result bound, do not assume undocumented `_max_items` behavior. Prefer cached data, a documented bounded endpoint, or an explicit unavailable state until the endpoint behavior is verified.
- SerpApi usage is counted in searches/month, not ScrapeBadger credits. Google Lens uses one search per uncached selected image; cached identical results are documented as free for one hour. Check the actual account plan/quota before live use.
- Sightengine usage is counted in operations. One image request may request both `deepfake` and `genai`, but the operation count is not assumed; persist actual `request.operations`.
- Every paid call must be user-triggered, cache-aware, and individually audited. No page render, component mount, history selection, or animation may initiate a paid request.
- Do not place SerpApi `api_key`, Sightengine `api_secret`, or any provider credential in browser code, fixtures, logs, URLs returned to the client, or Git.

### Assessment language and evidence

- Account, coordination, truth, and media outputs are evidence assessments, not definitive labels.
- Search results begin as candidate/context evidence. Source relations require review unless a separately verified classifier is introduced and reviewed.
- Missing coverage, failed calls, or no search results are limitations; they are not negative evidence.
- Every timeline item, claim citation, graph edge, and media match must carry a source ID or provider provenance.
- Never claim a first appearance earlier than the observed/captured window. Never infer image origin, account intent, propaganda, or paid boosting from one signal.

## 4. Phase 6 — Narrative Evolution Tracking

Detailed phase plan: [phase-6-narrative-evolution.md](phases/phase-6-narrative-evolution.md)

Estimated effort: 6–9 hours; add 2–4 hours for query-builder/refresh UX.

### Implementation tasks

1. Add a versioned `NarrativeEvolutionResult` Zod contract containing the seed post, observed time window, exact query definitions, source coverage, topic clusters, milestones, snapshot comparisons, and limitations.
2. Add provider-independent normalization and deterministic topic clustering. Reuse Phase 5 text and URL normalization where appropriate. Preserve tweet ID, `createdAt`, `capturedAt`, and source-surface membership independently.
3. Build narrative samples from cached Phase 5 snapshots first. When explicit refresh is requested, execute only the caller-selected search. Keep `Latest`, `Top`, and `Media` results separate and preserve their parameters.
4. Apply the ScrapeBadger per-request rule: for the documented advanced-search `count`, clamp/reject requested counts above 98 in this feature so the documented base-plus-items estimate remains below 100; record actual credits. Do not auto-follow cursors.
5. Persist immutable snapshots and update the existing `narrative_evolution` result row idempotently. The cache key must include seed ID, exact query, query type, count, cursor, capture scope, and analyzer version.
6. Add `POST /api/reports/:reportId/narrative-evolution` with `cached_analysis` and explicit `refresh` actions. Enforce report session ownership and keep the cache-only action provider-free.
7. Return chronological milestones, topic counts, representative tweet IDs, query/sample coverage, costs, and limitations. Label a single-run sequence as an observed window, not a seven-day historical timeline.

### Phase 6 test cases

| ID | Scenario | Expected behavior |
|---|---|---|
| NAR-01 | Topic wording changes across ordered posts | Milestones are chronological and cite source tweet IDs |
| NAR-02 | One seed post only | Insufficient historical coverage; no evolution claim |
| NAR-03 | Two comparable saved snapshots | Snapshot comparison reports additions/drops and matching query definitions |
| NAR-04 | `Latest` and `Top` differ | They remain separate samples and expose ranking bias |
| NAR-05 | Duplicate tweet appears on multiple surfaces | One tweet record keeps all source memberships |
| NAR-06 | Same words from different authors/times | Posts are not merged as one tweet |
| NAR-07 | Missing timestamps | No fetch-time substitution; timing limitation returned |
| NAR-08 | Cache-only route | Zero ScrapeBadger calls and unchanged credits |
| NAR-09 | Caller requests count above 98 | Request rejected before provider call |
| NAR-10 | Provider returns actual usage above 99 | Result rejected for analysis and anomaly recorded |

## 5. Phase 7 — Finish the Claim Workflow

Prototype implementation is present. The remaining product work is to expose the existing routes in the investigation UI and validate the migration and source review flow. Do not add automatic source entailment while Makerend's API contract is unverified.

### Implementation tasks

1. Apply and verify `0005_claim_verification.sql` in a disposable database, then staging; confirm RLS and server-only service-role access.
2. Add claim extraction to the report action flow using `POST /api/reports/:reportId/claims/extract`; show exact extracted text and source span.
3. Add per-claim source search using `POST /api/reports/:reportId/claims/:claimId/search`. Present documented Bing Search cost as 5 ScrapeBadger credits/request, count range 1–50, and actual usage from `X-Credits-Used`. Existing server-side guard caps the request at 50 returned items and rejects actual use above 99 credits.
4. Display Bing results as `context`, including publisher, URL, snippet, domain, and unknown publication date. Do not display them as support/contradiction until reviewed.
5. Add the evidence relationship review action using `POST /api/reports/:reportId/claims/:claimId/evaluate`. It accepts only evidence IDs already stored for that report/claim.
6. Display `supported_by_available_evidence`, `contradicted_by_available_evidence`, `mixed_evidence`, `unverified`, `not_checkable`, and `insufficient_sources` with direct citations and limitations.
7. Keep every search button explicit. Show cached state, query, request cost, and whether a new paid request will occur.
8. Continue the Makerend feasibility gate separately. Do not configure it until exact endpoints, authentication, citations, pricing, rate limits, and retention semantics are documented.

### Phase 7 completion cases

| ID | Scenario | Expected behavior |
|---|---|---|
| CL-UI-01 | Report contains extracted claims | Exact claim text and source span shown |
| CL-UI-02 | Search result is retrieved | Result begins as context with source URL and provider provenance |
| CL-UI-03 | Reviewer marks support and contradiction | Mixed evidence status retains both citations |
| CL-UI-04 | Search returns no results | Unverified/insufficient status, never contradicted by absence |
| CL-UI-05 | Cache hit | No additional ScrapeBadger credits; cache state shown |
| CL-UI-06 | Count outside documented range | Rejected before provider request |
| CL-UI-07 | Session does not own report | 404; no claim/evidence details leak |
| CL-UI-08 | Makerend remains unconfigured | Existing deterministic extraction/search/review still works; no invented model output |

## 6. Phase 8 — SerpApi and Sightengine Media Analysis

Detailed provider plan: [phase-8-media-assessment.md](phases/phase-8-media-assessment.md)

Estimated effort: 12–18 hours after account/credential checks.

### Prerequisites

- Rotate the credentials that were pasted into chat.
- Configure `SERPAPI_API_KEY` server-side.
- Obtain and configure both `SIGHTENGINE_API_USER` and `SIGHTENGINE_API_SECRET`; the API user ID is still missing.
- Confirm the user's current SerpApi search plan and Sightengine remaining operations in each dashboard; documented free quotas are not assumed to equal account quota remaining.
- Confirm permitted retention and processing of X public media with both providers.

### Implementation tasks

1. Extend contracts with distinct deepfake/manipulation and image-reuse results. Store raw provider values and semantics rather than a universal true/false label.
2. Add a media resolver that accepts only a media key/index from a session-owned cached post. Never accept an arbitrary caller URL.
3. Fetch only supported public X photo URLs (initially `pbs.twimg.com`) using a restricted server-side downloader. Validate every redirect and resolved IP, MIME, 12 MB ceiling, pixel dimensions, and decode time.
4. Submit each selected image to Sightengine through a multipart POST with `models=deepfake,genai`; credentials stay in the POST body. Store separate `type.deepfake` and `type.ai_generated` values, request ID, timestamp, and actual `request.operations`.
5. Submit the existing public image URL to SerpApi Google Lens with `engine=google_lens`, `type=all`, and selected locale. Keep SerpApi credentials server-side and redact `api_key` from logs.
6. Preserve exact/visual match type, source page, source domain, image URL, dimensions, provider search ID, and any observed dates. A provider exact-match flag is not a cryptographic byte match or proof of original authorship.
7. Cache Sightengine and SerpApi responses independently. SerpApi exact-query cache is documented as free for one hour; use an application cache of 24 hours and show capture time.
8. Persist `deepfake` and `image_reuse` separately and add a per-provider request audit. The default Phase 8 run uses Phase 3 cached source media and zero ScrapeBadger calls.
9. Add explicit `POST /api/reports/:reportId/media/analyze` operations for cached results or user-selected provider refresh. One selected photo normally means one SerpApi search and one Sightengine request; combined Sightengine operations are measured from response, not assumed.
10. Keep unsupported video/GIF, unavailable providers, over-quota errors, and missing credentials as explicit unavailable states.

### Phase 8 completion cases

| ID | Scenario | Expected behavior |
|---|---|---|
| IMG-01 | Valid cached photo | No ScrapeBadger refetch; media identity resolves from report cache |
| IMG-02 | Image URL redirects to private/local address | Fetch rejected before private network access |
| IMG-03 | Supported photo under 12 MB | MIME and dimensions validated before Sightengine request |
| IMG-04 | Sightengine returns both models | Separate face-deepfake and full-image-generation scores plus actual operations |
| IMG-05 | Sightengine returns only one model field | Retain valid model, mark other unavailable |
| IMG-06 | SerpApi returns exact and visual matches | Show each match category, source page, dimensions, and search provenance |
| IMG-07 | SerpApi returns no results or quota error | Limited-coverage/unavailable state; never claim image originality |
| IMG-08 | SerpApi cache hit | No new search usage and cached capture time is visible |
| IMG-09 | Sightengine usage limit reached | No retry; retain other report features and show provider limit state |
| IMG-10 | Video/GIF submitted | Unsupported state unless a separately verified video flow is added |
| IMG-11 | API credential missing | Fail before provider request; do not log credential values |
| IMG-12 | ScrapeBadger source refresh is needed | Any ScrapeBadger request remains below 100 credits and actual usage is audited |

## 7. Phase 9 — Investigation Workspace and Report History

Detailed plan: [phase-9-investigation-ui.md](phases/phase-9-investigation-ui.md)

Estimated effort: 10–14 hours for a coherent responsive prototype.

### Implementation tasks

1. Replace the placeholder home page with a post/profile investigation form and runtime-validated API client.
2. Add explicit cached versus refresh modes. Show expected provider operations/searches/credits before any paid call; do not trigger calls on page mount or tab switch.
3. Add clear progress and partial/failure states for validation, cache, data collection, analysis, and persistence.
4. Build report sections in this order: header/coverage, claim verification, narrative evolution, Phase 5 trend comparison, coordination graph, post boost, account behavior, media assessments, limitations and usage.
5. Bind claim UI to Phase 7 routes. Show source URL and snippets, let the report owner assign relation, and display conflicting evidence side-by-side.
6. Build an accessible narrative timeline and coordination graph. Include list/table alternatives; don't depend on color for account or cluster status; support reduced-motion preferences.
7. Build separate Sightengine assessment and SerpApi reuse panels, including raw scores, provider semantics, source matches, date provenance, and cache/usage state.
8. Add session-scoped report history. Implement a lightweight `GET /api/reports` list endpoint if absent; return summaries, not full payloads. Ensure ownership filtering.
9. Verify mobile layout, keyboard flow, high zoom, long text/usernames, empty states, and error states.

### Phase 9 completion cases

| ID | Scenario | Expected behavior |
|---|---|---|
| UI-01 | Post URL | Report opens with supported feature panels and coverage |
| UI-02 | Profile URL | Account behavior shown; post-only panels explicitly unavailable |
| UI-03 | Cache-only report opened | No paid requests and cached status shown |
| UI-04 | User selects refresh | Provider calls and usage estimates disclosed before execution |
| UI-05 | Partial provider failure | Successful panels remain visible with precise limitations |
| UI-06 | Coordination node opened | Node evidence and Phase 4 behavior are distinguishable |
| UI-07 | Claim evidence reviewed | Source opens externally; relation is traceable to reviewer action |
| UI-08 | Keyboard and reduced-motion use | Complete workflow without graph-only interaction or unnecessary motion |
| UI-09 | Session A requests Session B report | 404 and no data disclosure |
| UI-10 | Media matches shown | Provider exact/visual match types are labeled, not presented as origin proof |

## 8. Phase 10 — Integration, Deployment, and Demo Validation

Detailed plan: [phase-10-integration-deployment.md](phases/phase-10-integration-deployment.md)

Estimated effort: 6–10 hours, excluding account approvals, legal review, hosting setup, and domain delays.

### Implementation tasks

1. Select hosting provider, deployment region, Supabase project, access model, and retention schedule. Do not infer these choices.
2. Verify a clean install, TypeScript, full Vitest suite, production build, dependency audit, and secret scan.
3. Apply migrations from `0001` through `0005` in a disposable database, then staging. Verify RLS, session scoping, claim-run persistence, Phase 5 snapshots, and evidence visibility.
4. Configure separate staging/production secrets for ScrapeBadger, SerpApi, and Sightengine. Keep service-role and provider credentials server-only; rotate any values exposed in chat.
5. Test one fixture-backed run per feature and only user-authorized live tests. Confirm no tests call paid providers.
6. Validate ScrapeBadger request usage below 100 credits per request, actual provider headers, SerpApi search quotas, and Sightengine operation counts.
7. Review X, ScrapeBadger, SerpApi, and Sightengine terms for media usage, citations, retention, and display. Document the choices.
8. Configure redacted server logs, error reporting, health checks that do not call paid providers, quota monitoring, and cache metrics.
9. Prepare test cases for cached post, profile, partial data, claim conflicts, no image match, deepfake model output, provider 402/429, and quota exhaustion.
10. Rehearse deployment rollback and record deployment commit, migrations, provider versions, and rollback revision.

### Phase 10 completion cases

| ID | Scenario | Expected behavior |
|---|---|---|
| DEP-01 | Clean build and migrations | Build passes and all migrations apply from empty DB |
| DEP-02 | Cached repeat run | No provider request or new usage |
| DEP-03 | ScrapeBadger reports above 99 | Analysis rejects result; anomaly recorded; no retry |
| DEP-04 | SerpApi quota exhausted | Cached results remain visible; no automatic fallback spend |
| DEP-05 | Sightengine operation quota exhausted | Deepfake panel unavailable; other features remain |
| DEP-06 | Supabase unavailable | Persistence degradation clearly shown; no claim of durable save |
| DEP-07 | Session isolation | Other user's report remains inaccessible |
| DEP-08 | User requests analyze-all media | Preflight lists one Lens search and one Sightengine call per uncached photo |
| DEP-09 | Rollback rehearsal | Previous good deployment is restorable without deleting report data |
| DEP-10 | Public demo/provider review | Secrets stay server-side and provider/policy/retention decisions are documented |

## 9. Integrated Acceptance Criteria

The remaining roadmap is complete when:

1. Phase 6 timelines report observed windows and snapshot coverage without invented first-seen claims.
2. Phase 7 claims and citations are accessible in the report UI; source relations remain reviewable and traceable.
3. Phase 8 uses SerpApi and Sightengine with correct model/usage separation, secure media handling, cache support, and explicit uncertainty.
4. Phase 9 supports post and profile investigation, feature detail, cost/coverage displays, history, keyboard alternatives, and mobile layouts.
5. Phase 10 production configuration, migrations, provider terms, retention, monitoring, and rollback are verified.
6. Every paid action is explicit and cache-aware; every provider has separate usage accounting; all ScrapeBadger requests stay below the user's 100-credit per-request ceiling.
7. Missing sources or failed providers produce unavailable/insufficient states, never fabricated negative or positive evidence.
8. TypeScript, automated tests, production build, security audit, and migration checks pass; automated tests make zero paid calls.

