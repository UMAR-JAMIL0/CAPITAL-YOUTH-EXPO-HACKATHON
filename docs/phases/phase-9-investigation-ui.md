# Phase 9 — Animated Investigation UI and Report History

Status: Implemented — prototype v1 (28 November 2026)
Estimated effort: 10–14 focused hours for a coherent prototype; additional time for polish/accessibility review
Depends on: Phase 3 report API, Phase 4 account assessments, Phase 5 graph/trend/post-boost contracts, Phases 6–8 result schemas
Primary output: a responsive investigation workspace that makes evidence, uncertainty, coverage, and cost understandable

## 1. Current UI baseline

The current home page is a basic server-rendered placeholder. The project does not yet have the planned animation, graph, chart, form, or design-system dependencies wired into a real investigation workspace. Phase 9 must first verify current package/runtime versions and add only the dependencies needed for the implemented interactions.

Recommended prototype stack from the master plan:

- Next.js App Router and TypeScript;
- CSS/Tailwind only if already installed or added deliberately;
- Framer Motion for purposeful transitions;
- React Flow for the author/amplifier graph if the graph contract maps cleanly;
- a small SVG/canvas timeline before adding a chart package unless chart interactions require one;
- Zod client response parsing for report and analysis contracts.

Dependency installation is part of the plan: record package changes, test production build, and avoid adding overlapping animation/graph/chart libraries.

## 2. User journeys

### Post investigation

1. Paste an X/Twitter post URL.
2. Validate/canonicalize locally and show the normalized post identity.
3. Before paid refreshes, show the selected evidence depth and available cost/rate information; a cached run is clearly marked as cached.
4. Submit and show explicit stages: input validation, cache lookup, data collection, analysis, persistence, report ready/partial.
5. Render the report sections as their feature results become available.
6. Let the user expand evidence, inspect limitations, open sources, and revisit prior reports in the same browser session.

### Profile investigation

Show the profile and Phase 4 account behavior. Clearly label post-specific features as unavailable until the user supplies a post. Do not render empty graph/media panels as if analysis ran.

## 3. Information architecture

Recommended report order:

1. **Report header:** focal post/profile, status (complete/partial), captured time, data window, provider and credit summary.
2. **Top findings:** concise summary of available results with confidence and count coverage.
3. **Claim verification:** extracted claims, support/contradiction evidence, source dates, open-source actions.
4. **Narrative evolution:** observed timeline and topic changes; distinguish observed-window from historical coverage.
5. **Narrative trend comparison:** broad-trend and coordinated-amplification score comparison with evidence categories.
6. **Coordination graph:** author/root, retweeters, reply/quote/search accounts, scored edges, cluster panel, accessible textual alternative.
7. **Post boost:** factor scores, observed participant surfaces, metric snapshots and missing velocity data.
8. **Account behavior:** automation likelihood and per-account explanations; never a definitive bot/human label.
9. **Media assessment:** deepfake assessment and image reuse/provenance as separate panels.
10. **Data coverage and limitations:** endpoint successes/failures, sampled counts, cache status, credits, rate-limit information, and missing fields.

Only render sections supported by their contracts. Every unavailable/insufficient result gets an explanatory empty state.

## 4. Visual and motion design

### Graph

- Central node is the focal post author; surrounding nodes are actors from available surfaces.
- Use shape, border, icon, and text labels as well as color for automation and cluster state.
- Red indicates elevated Phase 4 automation-likelihood only. A separate edge/cluster style indicates Phase 5 coordination evidence.
- Structural retweet edges use a neutral style; scored similarity edges show evidence type and score on selection.
- Clicking a node opens a side panel with username, source role, Phase 4 likelihood/confidence, linked tweet IDs, and limitations.
- Provide a list/table alternative for keyboard and screen-reader access.
- Avoid motion that obscures identity or makes evidence appear causal.

### Timeline and scores

- Timeline axes use absolute UTC timestamps with localized display labels.
- Gaps in snapshots remain visible; do not draw interpolated history.
- Show confidence and sample count beside every score.
- Use neutral, color-safe palettes and text labels (`low`, `mixed`, `elevated`, `insufficient`).
- Animate graph entrance and section loading once, with reduced-motion preference respected.

## 5. Frontend architecture and component plan

Suggested files (adapt to repository conventions):

- `app/page.tsx` — server entry or thin shell;
- `app/investigation/[reportId]/page.tsx` — session report page;
- `components/investigation/InvestigationForm.tsx`;
- `components/investigation/ProgressPanel.tsx`;
- `components/report/ReportHeader.tsx`;
- `components/report/FeatureSection.tsx`;
- `components/report/CoordinationGraph.tsx`;
- `components/report/CoordinationGraphList.tsx`;
- `components/report/NarrativeTimeline.tsx`;
- `components/report/ClaimEvidenceList.tsx`;
- `components/report/MediaAssessment.tsx`;
- `components/report/CoverageAndCost.tsx`;
- `lib/client/report-api.ts` for fetch and runtime response parsing.

Use one shared report client contract. Keep all ScrapeBadger and Makerend keys out of client bundles. Client code receives only normalized results and public evidence URLs.

## 6. Report history

- Add `GET /api/reports` and a session-scoped report list if not already implemented.
- Return report ID, canonical URL, input type, status, created/completed timestamps, top-level statuses, and cost summary only.
- Paginate with an explicit cursor or bounded page size in the repository API; do not fetch all report payloads for the history list.
- Selecting a report loads `GET /api/reports/:reportId` and checks the session cookie.
- Add a clear action to remove the browser session cookie/history only if deletion semantics are implemented and documented.
- Do not expose another session's report by guessing IDs.

## 7. Error, partial, and loading states

Handle invalid URL, malformed response, provider auth/balance/rate errors, cached partial result, Supabase unavailable, session expiry, and report-not-found. Keep already obtained cached evidence visible if an optional provider call fails. Show the exact missing surface and whether a retry would make a new provider request.

No hidden re-fetch on tab navigation, animation remount, browser refresh, or component retry. Paid refresh must be a deliberate user action with request/cost details available.

## 8. Tests and visual verification

### Component/interaction tests

| ID | Scenario | Expected result |
|---|---|---|
| UI-01 | Valid post URL submitted | Canonical URL and progress state shown |
| UI-02 | Invalid URL | Inline validation; no API call |
| UI-03 | Report partially completed | Successful sections visible; failed sections show limitations |
| UI-04 | Profile report | Account panel visible; post-specific sections explicitly unavailable |
| UI-05 | Select graph node | Evidence/account panel matches node IDs |
| UI-06 | Keyboard-only navigation | Form, timeline, graph list, links, and panels reachable |
| UI-07 | Reduced motion enabled | Nonessential graph/timeline animation disabled |
| UI-08 | High automation node | Text/icon label present independent of color |
| UI-09 | Session mismatch or missing report | No private data exposed; recoverable not-found UI |
| UI-10 | Refresh button | User sees that a provider call may be made before request |

### Visual QA

Verify desktop, narrow mobile, high zoom, light/dark preference if supported, reduced motion, long usernames/text, empty/partial/error states, and graph with many nodes. Render/save screenshots in a local QA artifact only; do not capture secrets or raw private data.

Run TypeScript, unit tests, lint if configured, production build, and manual keyboard/reduced-motion review. Add component tests only for meaningful behavior, not snapshots of implementation details.

## 9. Acceptance and estimate

Complete when the main post and profile journeys work, all seven feature slots render truthful states, graph and timeline include accessible alternatives, provider refresh is explicit, cost/coverage/limitations are visible, report history is session-scoped, responsive/keyboard/reduced-motion checks pass, and the production build succeeds.

Estimate: 10–14 focused hours for the prototype UI on the current minimal page; add 4–8 hours if full interaction polish, mobile graph exploration, or extensive accessibility remediation is needed.

## 10. Implementation status

Implemented in prototype v1:

- The investigation page is now a post/profile entry workspace with a session-scoped report-history drawer. Selecting saved history loads report data without a provider request.
- A feature dashboard summarizes coverage and the available claim, narrative, trend/coordination, post-boost, account-behavior, deepfake, and image-reuse outputs. Existing claim review, narrative query, and per-photo assessment controls remain available below the dashboard.
- The coordination network has an animated SVG view, keyboard-operable node selection, cluster details, and a sampled-account list alternative. Labels distinguish structural amplification from scored similarity evidence and state that signals do not establish intent.
- Account behavior is user-triggered and reports cache state and actual ScrapeBadger usage. Phase 5 runs only against the already-cached post source. No automatic provider refresh runs on page load or history selection.
- Result sections animate on entry, scores animate when revealed, and the motion is disabled by reduced-motion preferences. The history drawer, account controls, dashboard, and existing workflows adapt to narrow screens.
- `GET /api/reports?limit=30` returns session-scoped summary rows without full report payloads; its response is private/no-store.

Verification on 28 November 2026: full Vitest passed (24 files, 83 tests), TypeScript passed, and the production Next.js build passed. Manual browser checks covered the first-view workspace, report-history drawer, and a 390px mobile viewport. Automated tests make no paid-provider calls.

Remaining before the full Phase 9 acceptance target: verify in the deployed environment after Supabase variables/migrations are configured; test populated report screens with persisted data; confirm profile account-check interaction and keyboard/reduced-motion behavior on the deployed build; and complete high-zoom/long-content visual QA. The coordination graph and timeline have accessible list/text alternatives, but additional screen-reader review is still needed.
