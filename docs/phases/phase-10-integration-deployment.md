# Phase 10 — Integration, Deployment, and Demo Validation

Status: Planned; hosting and production provider choices remain user decisions
Estimated effort: 6–10 focused hours after Phases 6–9 are integrated; excludes external account approval and DNS delays
Depends on: implemented Phase 3–9 routes, schemas, UI, migrations, and provider capability records
Primary output: reproducible deployed demo with verified migrations, secrets, costs, partial-failure behavior, and rollback path

## 1. Deployment decision gates

Do not assume a hosting provider, production domain, public/private access model, or Makerend/image-search provider. Before deploying:

1. Select the hosting target and region.
2. Select the production Supabase project and region.
3. Confirm whether the demo is public or invite-only and what data retention is expected.
4. Verify ScrapeBadger, Makerend, search, image-analysis, and image-search terms for this use and deployment context.
5. Confirm where each secret is stored and who can rotate it.
6. Confirm migration application and rollback procedure.

If a provider is still unverified, deploy with its feature marked unavailable and use fixtures for the demonstration. Do not advertise an unimplemented provider feature.

## 2. Build and environment readiness

Before deployment, complete:

- lockfile and Node/package manager version verification;
- TypeScript no-emit;
- full Vitest suite with zero live provider calls;
- lint if configured;
- production build and start smoke test;
- migration validation against a disposable or staging Supabase project;
- provider contract fixtures checked for secret-free content;
- `npm audit`/dependency scan or the team's supported dependency audit;
- secret scan and `.env*` ignore verification.

Use separate local, staging, and production credentials. Keep all ScrapeBadger, Makerend, search, and service-role credentials server-side. Configure no `NEXT_PUBLIC_` variables for private credentials.

## 3. Database and migration process

1. Review migration order from `0001` through `0004` and all subsequent migrations.
2. Apply to a fresh local/disposable database and confirm schema creation from zero.
3. Apply to staging using the production migration path.
4. Verify RLS is enabled and no anonymous policies expose reports, analyses, evidence, account cache, snapshots, or provider audits.
5. Verify service-role access stays server-only and report queries filter by session/report ownership.
6. Back up staging before production migration.
7. Apply production migrations during a recorded window; verify feature placeholders and reads afterward.
8. Document rollback by forward migration or database restore; do not assume dropping tables is a safe rollback.

## 4. Provider/runtime controls

- Verify base URLs, timeouts, TLS, response parsing, and rate-limit headers in the deployed environment.
- Keep no automatic paid retries or cursor pagination for ScrapeBadger.
- Preserve caller-selected endpoint parameters and cache keys.
- Before a provider call, display whatever balance/usage information is supported; after it, record actual `X-Credits-Used` and rate-limit values.
- If the provider offers no cost estimate, say unknown and allow the user to choose whether to proceed.
- Test 401, 402, 403, 404, 429, 5xx, timeout, malformed JSON, and partial response handling with mocks.
- Never run regression tests against a paid provider by default.
- Add server-side structured logs with request ID, report ID, endpoint, cache hit, HTTP status, duration, and credits; redact keys, source page bodies, and sensitive media.

## 5. Security, privacy, and policy review

- Review X developer policies and ScrapeBadger terms for permitted display, storage, retention, and deletion.
- Review Makerend/search/image provider terms after those providers are selected.
- Confirm user notices for automated assessments, generated summaries, sampled data, and provider usage.
- Confirm whether users can request deletion of reports and locally cached payloads.
- Apply rate limiting at the public app boundary based on abuse protection, separate from ScrapeBadger endpoint/item limits.
- Validate every request body and report/session identifier.
- Restrict media fetches to supported public hosts and prevent SSRF, redirects to private hosts, and unbounded downloads.
- Review CORS, CSP, cookie flags, CSRF behavior for state-changing routes, response caching headers, and error redaction.
- Confirm logs and backups do not retain API keys or unnecessary raw public content.

## 6. Operational readiness

- Add health check that verifies app readiness without making paid provider calls.
- Add provider status checks only where documented free/no-credit health endpoints exist; do not poll paid endpoints.
- Add uptime/error monitoring and alert on API error rates, cache failures, migration mismatch, and high unexpected provider spend.
- Add a dashboard or report panel for provider credit usage and cache-hit rate.
- Define data retention for local cache, Supabase snapshots, evidence excerpts, and temporary image files.
- Record deployment commit, migration version, ruleset versions, provider adapter versions, and environment configuration version (never values of secrets).
- Prepare a rollback to the last known-good deployment and verify the prior GitHub checkpoint is available.

## 7. Demo validation matrix

Use saved fixtures and known cached public examples first. Only make live calls when the demo owner explicitly selects a provider refresh and can inspect the request scope/cost.

| ID | Scenario | Expected behavior |
|---|---|---|
| DEP-01 | Fresh post, full provider access | Report completes and shows per-feature coverage/cost |
| DEP-02 | Cached post | No new paid call; same source credits reported |
| DEP-03 | Profile URL | Account behavior available; post features unavailable |
| DEP-04 | ScrapeBadger 429 | Cached/partial evidence retained; retry timing shown; no automatic retry |
| DEP-05 | ScrapeBadger 402 | User sees insufficient balance state and no invented analysis |
| DEP-06 | Search/Makerend unavailable | Claims show insufficient sources; other report features still display |
| DEP-07 | Image provider unavailable | Deepfake/reuse show unavailable; post analysis remains usable |
| DEP-08 | Supabase temporarily unavailable | Clear degraded persistence state; no claims of durable save |
| DEP-09 | Session A requests Session B report ID | 404 with no data leakage |
| DEP-10 | Malformed provider response | Safe partial/failure result and sanitized logs |
| DEP-11 | User chooses additional endpoint pages | Parameters and actual usage are audited; no hidden pagination |
| DEP-12 | Mobile and keyboard-only demo | Key workflow remains usable and graph has list alternative |
| DEP-13 | Reduced motion enabled | Nonessential motion is suppressed |
| DEP-14 | Rollback rehearsal | Previous deployment can be restored without deleting user data |

## 8. Release checklist and acceptance

Release only when:

1. A clean install, test run, and production build pass.
2. All required migrations have been verified in staging and production.
3. Secrets are server-side and audits pass.
4. Session authorization and RLS checks pass.
5. Provider terms, X policy, and data-retention decisions are documented.
6. Paid requests are user-triggered, cache-aware, and audited; no automatic retries/pagination are present.
7. Actual cost, unknown cost, partial coverage, and provider failure are visible.
8. The app does not label accounts or narratives definitively.
9. A staged demo run covers post, profile, cache, partial provider failure, mobile, and rollback.
10. The final deployed commit hash, migration version, and rollback revision are recorded.

Estimate: 6–10 focused hours, excluding provider account approvals, legal review, hosting setup delays, and domain/DNS propagation.

