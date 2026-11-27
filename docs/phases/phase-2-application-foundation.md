# Phase 2 — Application Foundation and Data Contracts

Status: Planned
Baseline estimate: 3 focused hours plus 1 hour contingency
Owner: Solo developer
Depends on: Phase 1 completed; ScrapeBadger fixtures and safe client available
Paid ScrapeBadger calls: 0
Primary outputs: bootstrapped Next.js app, validated environment configuration, Supabase migration, shared contracts, server/client boundaries, and passing foundation tests

## 1. Purpose

Phase 2 creates the stable foundation that every later analysis feature will use. It converts the Phase 1 ScrapeBadger response shapes into provider-neutral contracts, creates the persistence schema for reports and feature results, and prevents secrets or paid provider calls from leaking into browser code.

Phase 2 is complete when the project can:

1. Start as a Next.js TypeScript application.
2. Validate its environment configuration before serving requests.
3. Import ScrapeBadger only from server-side modules.
4. Represent post, profile, account, media, source metadata, coverage, reports, and feature results with shared Zod schemas and TypeScript types.
5. Apply the Supabase foundation migration.
6. Persist a report shell and feature-result shells through a server-side repository boundary.
7. Return a safe health response without making a ScrapeBadger call.
8. Run contract, configuration, migration, and secret-safety tests using fixtures and mocks only.

Phase 2 does not implement URL ingestion, paid endpoint orchestration, feature scoring, animated UI, claim verification, or image analysis. Those belong to later phases.

## 2. Decisions fixed for implementation

### Stack

- Next.js App Router.
- TypeScript with strict mode.
- Supabase Postgres.
- @supabase/supabase-js for server-side database access.
- Zod for runtime validation and inferred TypeScript types.
- Vitest for unit and contract tests.
- server-only to mark modules that must never be imported by client components.

Pin selected versions in package.json and record them in docs/phase-2-results.md. Do not add a second backend framework.

### Data flow

    browser form
        -> Next.js route handler
        -> input/URL schema validation
        -> SocialDataSource boundary
        -> ScrapeBadger safe client in a server-only module
        -> normalized provider-neutral result
        -> report repository
        -> sanitized API response
        -> browser UI

The browser never calls ScrapeBadger or Supabase with a service-role key.

### Persistence access

Use a server-only Supabase admin client for the prototype. All database reads and writes go through repository functions that explicitly filter by the anonymous analysis_session_id cookie.

Do not expose the service-role key to client code. Do not add direct browser queries to report tables in Phase 2.

### Anonymous session

Create a random UUID session cookie named analysis_session_id when a user first reaches an analysis route. The cookie must be HttpOnly, SameSite=Lax, Secure in production, and scoped to /.

The session ID is not an X account identifier and must not contain provider data.

### Provider source and contract version

Use scrapebadger as the source value in normalized results. Keep the adapter provider-neutral. Set contractVersion: 1 on normalized source results and persisted report configuration.

## 3. Target project structure

Create:

    app/
      layout.tsx
      page.tsx
      api/
        health/
          route.ts
    components/
      foundation-status.tsx
    lib/
      contracts/
        source.ts
        reports.ts
        analysis.ts
        index.ts
      server/
        env.ts
        supabase-admin.ts
        session.ts
        scrapebadger-source.ts
      repositories/
        reports.ts
      http/
        errors.ts
        response.ts
      config/
        constants.ts
    supabase/
      migrations/
        0001_foundation.sql
    tests/
      contracts.test.ts
      env.test.ts
      repository.test.ts
      health-route.test.ts
    docs/
      phase-2-results.md

Keep the Phase 1 client, safe wrapper, scripts, and fixtures. The low-level ScrapeBadger client remains HTTP-focused; the new server source module owns provider-to-contract mapping.

## 4. Environment configuration

### Public values

    NEXT_PUBLIC_SUPABASE_URL
    NEXT_PUBLIC_SUPABASE_ANON_KEY

These may be exposed in the browser, but Phase 2 does not use direct browser database access.

### Server-only values

    SUPABASE_SERVICE_ROLE_KEY
    SCRAPEBADGER_API_KEY
    SCRAPEBADGER_BASE_URL
    SCRAPEBADGER_MAX_PAID_CALLS_PER_JOB
    SCRAPEBADGER_MAX_ITEMS_PER_LIST
    SCRAPEBADGER_CACHE_TTL_HOURS
    SCRAPEBADGER_MIN_CREDITS_REQUIRED
    MAKEREND_BASE_URL
    MAKEREND_API_KEY
    IMAGE_SEARCH_BASE_URL
    IMAGE_SEARCH_API_KEY

Implement lib/server/env.ts with:

- Separate Zod schemas for public and server values.
- Numeric coercion for budgets.
- Paid calls per job constrained to 1–4.
- List items constrained to 1–10.
- Cache TTL constrained to at least 1 hour.
- Non-negative credit floor.
- One cached getServerEnv function.
- Errors that name missing variables but never print values.
- import 'server-only' at the top.

Do not read process.env directly from route handlers or components. All code uses getServerEnv().

Update .env.example with placeholders for every Phase 2 variable. Keep .env.local ignored and unchanged except for local values.

## 5. Shared contracts

Create Zod schemas and inferred TypeScript types.

### Source metadata

    SourceMeta = {
      source: "scrapebadger" | "fixture";
      contractVersion: 1;
      canonicalRequest: string;
      fetchedAt: string;
      cacheKey: string;
      creditsUsed: number | null;
      rateLimit: {
        limit: number | null;
        remaining: number | null;
        resetAt: string | null;
        retryAfterSeconds: number | null;
      } | null;
      limitations: string[];
    }

### Coverage

    Coverage = {
      post: boolean;
      author: boolean;
      media: boolean;
      retweeters: boolean;
      relatedTweets: boolean;
      profileTweets: boolean;
      analyzedAccountCount: number;
      analyzedRelatedTweetCount: number;
    }

Counts are integers >= 0.

### Normalized media

    NormalizedMedia = {
      mediaKey: string | null;
      type: "photo" | "video" | "animated_gif" | "unknown";
      url: string | null;
      previewImageUrl: string | null;
      width: number | null;
      height: number | null;
      durationMs: number | null;
      altText: string | null;
    }

### Normalized account

    NormalizedAccount = {
      providerId: string;
      username: string;
      displayName: string;
      description: string | null;
      profileImageUrl: string | null;
      profileBannerUrl: string | null;
      createdAt: string | null;
      followersCount: number | null;
      followingCount: number | null;
      tweetCount: number | null;
      listedCount: number | null;
      verified: boolean | null;
      verifiedType: string | null;
      blueVerified: boolean | null;
      protected: boolean | null;
      sourceRole: "author" | "retweeter" | "related";
    }

### Normalized tweet

    NormalizedTweet = {
      providerId: string;
      text: string;
      fullText: string | null;
      createdAt: string | null;
      author: NormalizedAccount | null;
      metrics: {
        favorites: number | null;
        reposts: number | null;
        replies: number | null;
        quotes: number | null;
        views: number | null;
      };
      media: NormalizedMedia[];
      urls: string[];
      hashtags: string[];
      mentions: string[];
      language: string | null;
      conversationId: string | null;
      quotedTweetId: string | null;
      repliedToTweetId: string | null;
    }

### Normalized post/profile results

    NormalizedPostResult = {
      sourceMeta: SourceMeta;
      coverage: Coverage;
      post: NormalizedTweet;
      retweeters: NormalizedAccount[];
      relatedTweets: NormalizedTweet[];
      limitations: string[];
    }

    NormalizedProfileResult = {
      sourceMeta: SourceMeta;
      coverage: Coverage;
      profile: NormalizedAccount;
      latestTweets: NormalizedTweet[];
      limitations: string[];
    }

The provider adapter rejects invalid normalized output before it reaches the repository.

### Report contracts

    InputType = "post" | "profile"

    ReportStatus = "pending" | "running" | "completed" | "partial" | "failed"

    OverallStatus =
      | "low_signals"
      | "mixed_signals"
      | "elevated_automation_signals"
      | "elevated_coordination_signals"
      | "insufficient_data"

    FeatureName =
      | "claim_verification"
      | "narrative_evolution"
      | "account_behavior"
      | "coordination"
      | "deepfake"
      | "image_reuse"

ReportCreateInput:

    {
      sessionId: UUID;
      inputUrl: string;
      canonicalUrl: string;
      inputType: InputType;
      configSnapshot: object;
    }

AnalysisResult:

    {
      featureName: FeatureName;
      status: "pending" | "running" | "completed" | "unavailable" | "failed";
      score: number | null;        // 0–100
      confidence: number | null;   // 0–1
      label: string | null;
      summary: string | null;
      signals: unknown[];
      evidence: unknown[];
      visualPayload: unknown;
      limitations: string[];
      errorCode: string | null;
    }

A failed or unavailable feature must remain representable without fabricating a score.

## 6. Supabase foundation migration

Create supabase/migrations/0001_foundation.sql.

### analysis_reports

    id uuid primary key default gen_random_uuid()
    session_id uuid not null
    input_url text not null
    canonical_url text not null
    input_type text not null check (input_type in ('post', 'profile'))
    status text not null default 'pending'
    overall_status text null
    source_provider text not null default 'scrapebadger'
    contract_version integer not null default 1
    source_meta jsonb not null default '{}'::jsonb
    coverage jsonb not null default '{}'::jsonb
    config_snapshot jsonb not null default '{}'::jsonb
    credits_used integer not null default 0
    rate_limit jsonb not null default '{}'::jsonb
    created_at timestamptz not null default now()
    completed_at timestamptz null

Indexes:
- session_id, created_at desc
- canonical_url, created_at desc
- status, created_at desc

### analysis_results

    id uuid primary key default gen_random_uuid()
    report_id uuid not null references analysis_reports(id) on delete cascade
    feature_name text not null
    status text not null default 'pending'
    score numeric null check (score is null or (score >= 0 and score <= 100))
    confidence numeric null check (confidence is null or (confidence >= 0 and confidence <= 1))
    label text null
    summary text null
    signals jsonb not null default '[]'::jsonb
    evidence jsonb not null default '[]'::jsonb
    visual_payload jsonb not null default '{}'::jsonb
    limitations jsonb not null default '[]'::jsonb
    error_code text null
    started_at timestamptz null
    completed_at timestamptz null
    created_at timestamptz not null default now()

Add unique(report_id, feature_name).

### accounts

    id uuid primary key default gen_random_uuid()
    report_id uuid not null references analysis_reports(id) on delete cascade
    provider_account_id text not null
    username text not null
    display_name text not null
    profile_image_url text null
    account_metadata jsonb not null default '{}'::jsonb
    source_role text not null check (source_role in ('author', 'retweeter', 'related'))
    automation_score numeric null check (automation_score is null or (automation_score >= 0 and automation_score <= 100))
    automation_label text null
    signals jsonb not null default '[]'::jsonb
    created_at timestamptz not null default now()

Add unique(report_id, provider_account_id).

### evidence_items

    id uuid primary key default gen_random_uuid()
    report_id uuid not null references analysis_reports(id) on delete cascade
    feature_name text not null
    title text not null
    source_url text not null
    source_domain text not null
    source_date timestamptz null
    relationship text not null check (relationship in ('supports', 'contradicts', 'context'))
    snippet text null
    reliability_notes jsonb not null default '[]'::jsonb
    created_at timestamptz not null default now()

### report_events

    id uuid primary key default gen_random_uuid()
    report_id uuid not null references analysis_reports(id) on delete cascade
    event_type text not null
    payload jsonb not null default '{}'::jsonb
    created_at timestamptz not null default now()

Use report_events for progress events later; Phase 2 only creates the table and repository interface.

### RLS

Enable RLS on all five tables. Do not create permissive anonymous policies. All access goes through server routes using the service-role client and explicit session_id filters. Add a migration comment explaining the choice.

## 7. Server boundaries and repositories

### Server-only Supabase client

Create lib/server/supabase-admin.ts:

- Import server-only.
- Read URL and service-role key through getServerEnv().
- Create one cached Supabase client.
- Never export it from a client component.

### Session helper

Create lib/server/session.ts:

- Read or create analysis_session_id.
- Validate UUID format.
- Return sessionId and isNew.
- Set secure cookie attributes in the response layer.
- Never accept a caller-provided session ID from a request body as authoritative.

### Report repository

Create lib/repositories/reports.ts with:

    createReportShell(input: ReportCreateInput): Promise<ReportRecord>
    createFeaturePlaceholders(reportId: UUID): Promise<AnalysisResult[]>
    getReportForSession(reportId: UUID, sessionId: UUID): Promise<ReportRecord | null>
    appendReportEvent(reportId: UUID, sessionId: UUID, event: ReportEvent): Promise<void>

Rules:

- Every read includes report_id and session_id.
- Feature placeholders are inserted once using ON CONFLICT (report_id, feature_name).
- Repository methods accept normalized contracts, never raw ScrapeBadger responses.
- Database errors become safe internal error codes.
- Do not return service-role or SQL details to the client.

## 8. Health route and foundation response

Create GET /api/health.

It must:

- Validate public and server configuration without returning values.
- Return status ok, contractVersion 1, source scrapebadger, paidCallsMade 0 when configuration is valid.
- Return status degraded when optional Makerend/image-search values are missing.
- Never call ScrapeBadger, including /v1/account/me.
- Never expose API keys, Supabase service-role values, or full environment objects.

Create a minimal app/page.tsx that explains the foundation is ready and points to the future analysis flow. Do not build the final investigation canvas yet.

## 9. Tests and verification

All Phase 2 tests use fixtures, fake fetch functions, or a local Supabase test instance. No paid ScrapeBadger request is allowed.

### Contract tests

- Valid tweet, retweeter, user, and search fixtures normalize successfully.
- Missing tweet ID fails.
- Score above 100 fails.
- Confidence below 0 fails.
- Unknown feature name fails.
- Unknown report status fails.
- Missing source metadata fails.
- Coverage counts cannot be negative.
- Failed/unavailable results permit null score/confidence.

### Environment tests

- Missing ScrapeBadger key fails server-env validation.
- Missing Supabase service key fails server-env validation.
- Invalid numeric budget fails validation.
- Paid-call limit above 4 fails validation.
- Client-safe environment does not include server-only keys.
- Error text never contains secret values.

### Repository tests

- Report shell maps all required fields.
- Six feature placeholders are created exactly once.
- Duplicate placeholder creation is idempotent.
- Session A cannot read Session B's report.
- Missing report returns null.
- Database failure maps to a safe error code.
- Report event append requires matching session ID.

### Health-route tests

- Valid configuration returns status ok.
- Missing optional provider values returns degraded without a secret dump.
- Health route makes zero ScrapeBadger calls.
- Health response contains no key-like strings.

### Static and build checks

Run:

    npm run lint
    npm run typecheck
    npm test
    git diff --check
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/phase1-security-audit.ps1 -Root (Get-Location).Path

If Supabase CLI is available, also run:

    supabase db lint
    supabase db reset

If connected to hosted Supabase, apply the migration once with the normal migration command and record the result. Do not use production credentials in fixtures.

## 10. Detailed execution schedule

### 0:00–0:25 — Bootstrap

- Create Next.js app files and package scripts.
- Enable strict TypeScript.
- Add Zod, Supabase client, Vitest, and server-only dependencies.
- Add initial page and health route.

Test: dev server starts, TypeScript sees the app, health route responds without external calls.

### 0:25–0:50 — Environment boundary

- Add .env.example values.
- Implement getServerEnv().
- Add server-only import guard.
- Add missing/malformed environment tests.

Test: valid test environment parses; missing key fails without printing its value.

### 0:50–1:35 — Contracts and normalization boundary

- Create source, report, analysis, and HTTP schemas.
- Create normalized fixture parser.
- Create the ScrapeBadger source adapter interface.
- Keep provider response mapping isolated.

Test: Phase 1 fixtures pass or fail with field-specific errors; invalid contracts are rejected.

### 1:35–2:15 — Supabase migration and repositories

- Add the foundation migration.
- Enable RLS.
- Add indexes and uniqueness constraints.
- Implement server-only Supabase client and repositories.

Test: migration parses/applies; report shell and placeholders are idempotent; session filters are enforced.

### 2:15–2:40 — Health and session foundation

- Add session cookie helper.
- Add /api/health.
- Add placeholder home page.
- Add safe response/error helpers.

Test: health route is secret-free and paid-call-free; session cookie has required attributes.

### 2:40–3:00 — Full verification and checkpoint

- Run tests and static checks.
- Run the Phase 1 security audit.
- Record versions, migration result, and limitations in docs/phase-2-results.md.
- Commit as phase-2: add application foundation and contracts.

## 11. Phase 2 artifacts

Required:

- package.json and lockfile.
- Next.js application scaffold.
- supabase/migrations/0001_foundation.sql.
- lib/contracts/*.
- lib/server/env.ts.
- lib/server/supabase-admin.ts.
- lib/server/session.ts.
- lib/repositories/reports.ts.
- app/api/health/route.ts.
- tests/*.
- Updated .env.example.
- docs/phase-2-results.md.

Do not add:

- Live ScrapeBadger calls in tests.
- Automatic pagination.
- Stream monitors or filter rules.
- Final feature scoring.
- Production authentication.
- Client-side service-role access.
- Raw provider JSON in browser responses.

## 12. Exit criteria

Phase 2 passes only when:

- Next.js starts and builds.
- TypeScript is strict and passes.
- Environment validation is centralized.
- The ScrapeBadger key is server-only.
- All six feature names and statuses are represented in shared contracts.
- Phase 1 fixtures parse through the normalized boundary.
- Supabase migration applies or is verified as ready to apply.
- RLS is enabled with no permissive anonymous policies.
- Report shell and six feature placeholders are idempotent.
- Session-scoped repository reads are implemented.
- Health route makes zero ScrapeBadger calls.
- Contract, repository, health, and security tests pass.
- docs/phase-2-results.md records the result.
- A checkpoint commit is pushed to GitHub.

## 13. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Supabase credentials unavailable | Medium | Create and validate migration locally; mark hosted apply pending |
| Service-role key leaks | High | server-only, env tests, security scan, no browser DB client |
| Provider fields differ across endpoints | High | Normalize at one adapter boundary and validate with fixtures |
| JSONB accepts invalid shapes | Medium | Validate before writes and validate on reads where needed |
| Anonymous session spoofing | Medium | HttpOnly cookie and explicit session filters; add auth later |
| Duplicate reports | Medium | Canonical URL and cache keys; idempotent feature placeholders |
| Paid provider called by health/tests | High | Mock fetch and explicit zero-network test |
| Schema changes break later phases | Medium | Contract version 1 and migration-only changes |

