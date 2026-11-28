# X Integrity Investigation Website — Master Implementation Plan

Status: Approved planning baseline — ScrapeBadger REST integration
Last updated: 28 November 2026
Primary stack: Next.js + Supabase
Initial delivery constraint: one developer, approximately 36 hours for the original prototype scope; revised Phases 6–10 add a further estimated 40–61 focused hours before contingency
Data acquisition variant: server-side ScrapeBadger Twitter/X REST API with local result caching

## Product objective

Build a website where a user pastes an X post URL or profile URL and receives a visual investigation report covering:

1. Claim verification
2. Narrative evolution tracking
3. Automated account behavior detection
4. Coordinated amplification and actual-trend assessment
5. Coordinated post-boost assessment
6. Image deepfake assessment
7. Image reuse detection

The product must describe account, narrative, coordination, and media results as likelihoods or assessments. It must not claim that an account is definitely a bot, that a narrative is definitely organic or manipulated, that a post is definitely coordinated or artificially boosted, that an image is definitely a deepfake, or that a post is definitely propaganda based only on public behavioral signals.

## Data acquisition decision

Use ScrapeBadger as the server-side Twitter/X data provider instead of calling the X API directly or running a browser scraper. ScrapeBadger documents a REST base URL of `https://scrapebadger.com`, `x-api-key` authentication, Twitter/X endpoints, pagination cursors, rate-limit headers, and per-item credit billing.

The application must keep the ScrapeBadger key server-side. It must cache normalized responses locally because ScrapeBadger states that every request is fresh and identical requests are billed again. The client must not automatically paginate or retry paid Twitter requests.

Prototype limits:

- One user-triggered analysis job at a time.
- One tweet-detail call per canonical post unless a cached result exists.
- Default demo evidence depth starts with one retweeter page and one related-search page, but the caller may request additional documented pages or endpoint families.
- The application does not enforce a universal ScrapeBadger request or item ceiling; caller parameters, provider limits, credits, and rate-limit state remain authoritative and are recorded in the audit.
- A user-profile call and latest-tweets page are the default profile workflow, with optional enrichment when explicitly selected.
- Account and quota checks use the free `/v1/account/me` endpoint.
- Cache successful results by canonical request for 24 hours.
- Development uses saved fixtures after the first successful response.
- No stream monitors, filter rules, webhooks, follower crawls, or background monitoring in the first build.

ScrapeBadger is the ingestion adapter only. Analysis modules consume normalized data and must not depend on provider-specific response fields.

## Confirmed X API feasibility

The official X documentation confirms these building blocks:

| Product need | Official X capability | Planned use |
|---|---|---|
| Retrieve a post | GET /2/tweets/:id | Load submitted post, author, timestamps, text, metrics, and media references |
| Retrieve a profile | User lookup endpoints | Resolve a profile URL and load public account metadata |
| Retrieve profile posts | GET /2/users/:id/tweets | Analyze recent authored posts for profile behavior |
| Retrieve reposting accounts | GET /2/tweets/:id/retweeted_by | Build the author-to-reposter graph |
| Search recent related posts | GET /2/tweets/search/recent | Track narrative and related amplification over the previous seven days |
| Search full archive | GET /2/tweets/search/all | Optional historical mode if the account tier supports it |
| Retrieve media metadata | Media expansions and media fields | Obtain image URLs and media metadata |
| Authentication | App-only bearer token | Read public data from server-side code |
| Rate-limit status | X rate-limit headers | Protect the app from 429 failures and report coverage limits |

X does not provide a definitive bot/human label, claim-truth verdict, deepfake classifier, or reverse-image-search result. Those outputs require application logic and external providers.

Official documentation:

- https://docs.x.com/x-api/posts/get-post-by-id.md
- https://docs.x.com/x-api/users/get-posts.md
- https://docs.x.com/x-api/posts/get-reposted-by.md
- https://docs.x.com/x-api/posts/search-recent-posts.md
- https://docs.x.com/x-api/posts/search-all-posts.md
- https://docs.x.com/x-api/media/introduction.md
- https://docs.x.com/fundamentals/authentication/overview.md
- https://docs.x.com/x-api/fundamentals/rate-limits.md
- https://docs.x.com/developer-guidelines.md

## User workflows

### Post URL

1. Parse the post ID.
2. Retrieve the post, author, media, reposting users, and related public posts.
3. Run all seven analysis modules independently, with explicit unavailable states for unsupported input types or missing evidence.
4. Save the report in Supabase.
5. Present the animated investigation canvas.

### Profile URL

1. Resolve the username to a user ID.
2. Retrieve profile metadata and recent authored posts.
3. Run account behavior analysis.
4. Display post-specific modules as unavailable until a post URL is submitted.

## Visual behavior

- Original author is the central graph node.
- Reposting accounts are connected nodes.
- High automation-likelihood accounts are red and also have a label/icon for accessibility.
- Hover or click cards show the signals behind an account score.
- The graph animates into view while analysis runs.
- Claim evidence appears as source-linked cards.
- Narrative evolution appears as a timeline.
- Narrative authenticity appears as a comparison between broad-trend and coordinated-amplification evidence.
- Coordination appears as clusters and relationship edges.
- Post boost appears as a factor panel showing timing, participant overlap, content templating, account context, and metric coverage.
- Deepfake and image reuse appear as media assessment panels.
- Final status uses careful labels such as Low signals, Mixed signals, Elevated automation signals, Elevated coordination signals, or Insufficient data.

Initial configurable suspicion rule:

    high_automation_accounts >= 3
    AND high_automation_accounts / analyzed_accounts >= 0.20

This indicates elevated automation/coordination signals. It does not prove propaganda.

## Ten-phase roadmap

Integrated execution plan for remaining roadmap work: docs/remaining-features-implementation-plan.md

### Phase 1 — ScrapeBadger and provider feasibility spike

Confirm ScrapeBadger authentication, account balance, endpoint response shapes, cursor behavior, credit headers, rate-limit headers, and Makerend capabilities. Make one controlled request per required endpoint, save sanitized fixtures, and define the cache/budget rules before building the app.

Estimated effort: 2 hours.

### Phase 2 — Application foundation and data contracts

Create the Next.js project, TypeScript configuration, Supabase schema, environment-variable handling, shared Zod schemas, analysis result contracts, and server/client boundaries.

Detailed plan: docs/phases/phase-2-application-foundation.md

Estimated effort: 3 hours.

### Phase 3 — URL parsing and low-volume ScrapeBadger ingestion

Support post and profile URLs, call the minimum ScrapeBadger endpoints, normalize responses, cache results, enforce paid-call/item budgets, and return explicit partial-data states.

Detailed plan: docs/phases/phase-3-url-ingestion.md

Estimated effort: 4 hours.

### Phase 4 — Automated account behavior detection

Calculate transparent automation-likelihood scores from public account metadata, activity patterns, duplicate text/media behavior, burst timing, and cluster similarity.

Detailed plan: docs/phases/phase-4-account-behavior-detection.md

Estimated effort: 4 hours.

### Phase 5 — Narrative trend authenticity, coordinated amplification, and post boost

Compare evidence for a broad actual trend against evidence for coordinated amplification, build the author/reposter and engagement-surface graph, and add a separate post-level coordinated-boost assessment using timing, content, participant overlap, account context, metrics, and optional trend snapshots.

Detailed plan: docs/phases/phase-5-narrative-trend-and-post-boost.md

Estimated effort: 9–12 focused hours plus contingency.

### Phase 6 — Narrative evolution tracking

Build a reproducible, snapshot-based timeline of observed phrases, topics, sources, and framing changes. Keep observed-window evidence separate from historical first-seen claims; repeated monitoring remains optional and requires a separate provider/cost decision.

Detailed plan: docs/phases/phase-6-narrative-evolution.md

Estimated effort: 6–9 focused hours, with an additional 2–4 hours if query-builder/refresh UX is included.

### Phase 7 — Claim verification

Extract atomic, checkable propositions; retrieve candidate web sources; retain contradictory evidence; and show source-linked assessments. The prototype's search adapter is implemented against ScrapeBadger Bing search. Automated entailment/Makerend integration remains pending provider verification and user review.

Detailed plan: docs/phases/phase-7-claim-verification.md

Implementation checkpoint: docs/phase-7-results.md. Current implementation uses ScrapeBadger's documented Bing web-search endpoint for candidate discovery; source relations remain human-reviewed until an evidence-reasoning provider is verified.

Estimated effort: 8–12 focused hours for the full planned phase; prototype implementation checkpoint is complete with the stated limits.

### Phase 8 — Image deepfake and reuse analysis

Use Sightengine's separate face-deepfake and full-image `genai` models, and SerpApi Google Lens for visual reuse search. Keep local duplicate hashing separate, and enforce provider-specific operation/search budgets, media-host restrictions, retention, and uncertainty.

Detailed plan: docs/phases/phase-8-media-assessment.md

Official provider contracts are verified. Sightengine requires both an API user ID and secret and reports actual operation usage; SerpApi Google Lens uses monthly search quota and caches exact searches for one hour. The provided Sightengine API user ID is still needed before integration. No live calls have been made.

Estimated effort: 12–18 focused hours after provider feasibility checks.

### Phase 9 — Animated investigation UI and report history

Build the post/profile workflows, report sections, accessible graph and timeline, evidence/media panels, coverage/cost display, explicit refresh controls, and session-scoped report history.

Detailed plan: docs/phases/phase-9-investigation-ui.md

Estimated effort: 10–14 focused hours for a coherent prototype.

### Phase 10 — Integration, deployment, and demo validation

Verify clean builds and migrations, configure selected hosting/provider secrets, review policy and retention, exercise cache and partial failures, prepare representative examples, and verify rollback. Paid ScrapeBadger retries and automatic pagination remain disabled.

Detailed plan: docs/phases/phase-10-integration-deployment.md

Estimated effort: 6–10 focused hours, excluding account approvals and hosting setup delays.

Remaining estimate: approximately 34–51 focused hours for Phases 6, 8, 9, and 10. Phase 7's server prototype is implemented; its user workflow is included in Phase 9. Add 2–4 hours if Phase 6 query-builder/refresh UX is included. This estimate excludes external account approval, an unverified automatic evidence-reasoning provider, deployment delays, and contingency. The original 36-hour estimate covered the earlier prototype scope and is no longer a valid estimate for the expanded feature set.

## Architecture baseline

### Frontend

- Next.js App Router
- TypeScript
- Tailwind CSS
- Framer Motion
- React Flow
- Recharts or equivalent
- Zod for response validation

### Backend

- Next.js server routes
- Supabase Postgres
- Optional Supabase Storage for temporary media artifacts
- ScrapeBadger REST client kept server-side
- Makerend adapter behind an internal provider interface
- Image-search adapter behind a separate interface

### Data acquisition adapter

Keep the provider replaceable behind a normalized interface:

    interface SocialDataSource {
      fetchPost(input: { url: string }): Promise<NormalizedPostResult>;
      fetchProfile(input: { url: string }): Promise<NormalizedProfileResult>;
    }

Every result must include `source`, `canonicalUrl`, `fetchedAt`, `cacheKey`, `coverage`, `creditsUsed`, `rateLimit`, and `limitations`. ScrapeBadger keys must never reach the client or fixtures.

### ScrapeBadger budget and cache policy

The prototype uses a default low-volume evidence profile for predictable demos, but it does not enforce a universal application-side request or item ceiling. A caller may explicitly request additional documented endpoint pages or item counts. The server must preserve those parameters, check provider balance and rate-limit state, and record the actual result.

- One user-triggered analysis job at a time by default.
- One tweet-detail call per canonical post unless a matching cache entry exists.
- Retweeter, reply, quote, search, trend, and enrichment pages are caller-selected.
- 24-hour local cache for successful responses, with immutable Phase 5 snapshots.
- No automatic paid retries or cursor pagination.
- Use fixtures for UI and analysis development after the first verified response.

The client must record `X-Credits-Used`, `X-RateLimit-Remaining`, `X-RateLimit-Limit`, and `X-RateLimit-Reset` when present. Stop only when provider balance, provider rate limits, or an explicit user-selected budget makes the requested operation unsafe.

### Main routes

    POST /api/analyze
    GET  /api/reports
    GET  /api/reports/:reportId
    GET  /api/reports/:reportId/status

### Core tables

analysis_reports:

    id
    session_id
    input_url
    input_type: post | profile
    x_post_id nullable
    x_profile_id nullable
    status: pending | running | completed | partial | failed
    overall_status
    created_at
    completed_at
    config_snapshot jsonb

analysis_results:

    id
    report_id
    feature_name
    status: completed | unavailable | failed
    score nullable
    confidence nullable
    summary
    signals jsonb
    evidence jsonb
    visual_payload jsonb
    limitations jsonb
    created_at

accounts:

    id
    report_id
    x_account_id
    username
    display_name
    profile_image_url
    account_metadata jsonb
    automation_score
    automation_label
    signals jsonb

evidence_items:

    id
    report_id
    feature_name
    title
    source_url
    source_domain
    source_date nullable
    relationship: supports | contradicts | context
    snippet
    reliability_notes

## Product and policy constraints

- Use ScrapeBadger's documented REST API from server-side code; do not expose its key or call it directly from the browser.
- Do not use direct X scraping, browser automation, credential bypass, or undocumented endpoints in this variant.
- Treat ScrapeBadger's credit and rate-limit rules as hard constraints.
- Show the actual number of accounts and posts analyzed.
- Show ScrapeBadger coverage, credit usage, rate-limit state, and provider limitations in the report.
- Use likelihood language for account and media classifications.
- Do not infer propaganda from red nodes alone.
- Do not present model output without provenance or uncertainty.
- Handle 401, 402, 403, 404, 429, provider timeouts, credit exhaustion, and malformed responses gracefully.
- Confirm compliance with X developer policies before public deployment.

## Post-demo expansion estimate

A more reliable v1 is approximately 140–230 additional engineering hours after the initial prototype for provider hardening, stronger models, labeled evaluation data, authentication, monitoring, image reliability, compliance workflows, multilingual support, and testing.

