# Phase 4 — Automated Account Behavior Detection

Status: Planned
Baseline estimate: 4 focused hours plus 1 hour contingency
Owner: Solo developer
Depends on: Phase 3 ingestion, normalized accounts/tweets, session-scoped reports, and Phase 2 analysis-result placeholders
External paid calls during automated tests: 0
Primary output: transparent automation-likelihood analysis for the original author and available related accounts

## 1. Purpose

Phase 4 turns normalized public account and post data into explainable behavior signals. It does not determine whether a person is a bot and does not label an account as malicious. It estimates how strongly the available public evidence resembles automated or highly coordinated behavior.

The result must be understandable to a general user:

- Each account receives a score from 0 to 100 only when enough signals are available.
- The score is described as an automation likelihood or behavior-risk signal.
- Every score includes the signals that raised or lowered it.
- Missing data lowers confidence and produces limitations.
- The system may return unclear when evidence is insufficient.
- Likely human means the observed data looks less automated; it does not prove human operation.

The analysis runs after Phase 3 ingestion and writes the account_behavior feature result. It may also write per-account rows in the existing accounts table for the report graph.

## 2. Fixed scope and non-goals

### In scope

- Original post author.
- Reposting accounts returned by ScrapeBadger.
- Accounts embedded in related tweets when available.
- Public profile metadata already present in normalized contracts.
- Public tweet text, timestamps, and URLs already present in normalized contracts.
- Deterministic scoring with a versioned ruleset.
- Per-account evidence and aggregate report summary.
- Fixture-based tests with no provider calls.

### Out of scope

- Definitive bot/human classification.
- Private account data.
- Follower/following crawls.
- Device fingerprints, IP addresses, login history, or platform-internal signals.
- Machine-learning model training.
- Cross-platform identity resolution.
- Automatic account reporting, blocking, or moderation.
- Propaganda or intent conclusions.
- Coordination scoring; that belongs to Phase 5.

Phase 4 may consume observations such as identical text or burst timing, but it must label them as observable behavior signals and leave campaign-level coordination conclusions to Phase 5.

## 3. Inputs and outputs

### Input

Use a normalized NormalizedPostResult or NormalizedProfileResult from Phase 3.

For a post report, build the account set from:

1. post.author
2. retweeters
3. authors of relatedTweets where available

Deduplicate by providerId, preserving the strongest source role:

    author > retweeter > related

Keep source roles in the visual payload so the UI can explain why an account was included.

For a profile report, analyze the submitted profile and its latest authored tweets. Do not treat unrelated authors as part of the profile assessment.

### Output contract

Add lib/contracts/account-behavior.ts:

    AutomationLabel =
      low_likelihood | medium_likelihood | high_likelihood | unclear

    BehaviorSignal = {
      code: string
      category: profile | activity | content | cluster
      direction: raises | lowers | context
      strength: number        // 0–1
      observed: boolean
      title: string
      explanation: string
      evidence: {
        field?: string
        value?: string | number | boolean | null
        tweetIds?: string[]
      }
    }

    AccountBehaviorAssessment = {
      providerAccountId: string
      username: string
      score: number | null
      label: AutomationLabel
      confidence: number
      signals: BehaviorSignal[]
      dataCoverage: {
        profileFields: number
        activityPosts: number
        comparablePosts: number
      }
      limitations: string[]
    }

    AccountBehaviorResult = {
      version: 1
      analyzedAccountCount: number
      scoredAccountCount: number
      highLikelihoodCount: number
      assessments: AccountBehaviorAssessment[]
      aggregate: {
        status: low_signals | mixed_signals |
          elevated_automation_signals | insufficient_data
        highLikelihoodRatio: number | null
        summary: string
      }
      limitations: string[]
    }

Validate the result with Zod before persistence.

Store the result in the existing analysis_results row for feature_name account_behavior:

- status completed when at least one account has a valid assessment.
- status unavailable when no account has enough data.
- status failed only for an internal contract or persistence error.
- score may contain the aggregate high-likelihood ratio scaled to 0–100, or null when no aggregate is meaningful.
- confidence is the aggregate confidence.
- visual_payload contains the validated AccountBehaviorResult.
- signals contains a compact aggregate list.
- limitations contains user-facing limitations.
- error_code is set only for failed or unavailable states.

## 4. Signal design

All signals are deterministic and computed from normalized data. Missing data is not treated as positive bot evidence.

### Profile signals

Use NormalizedAccount fields.

#### very_new_account

Observed when createdAt is available and the account was created within 30 days before the analyzed post. Account age alone is weak evidence.

#### default_or_low_profile_completeness

Observed when description, profile image, and profile banner are absent or clearly default-like. A missing banner alone is not suspicious.

#### high_following_to_followers_ratio

Observed when both counts are available and the ratio is unusually high. Use bounded normalization so one extreme value cannot dominate.

#### low_follower_count_with_high_post_count

Observed when the account has very few followers but a high public post count. Use only when both fields are present.

#### verified_or_established_context

Observed when verification, long account age, substantial followers, or an established profile is present. This is a weak counter-signal, not proof of human operation.

### Activity signals

Activity signals use available post timestamps. Do not infer a cadence from one post.

#### regular_interval_pattern

Observed when an account has at least four comparable timestamps and intervals have unusually low variation. Requires four posts.

#### burst_activity

Observed when multiple posts from the same account occur within a 30-minute window around the analyzed post. A burst is contextual, not proof of automation.

#### low_activity_coverage

Observed when fewer than four account posts are available. This reduces confidence instead of raising score.

### Content signals

#### near_duplicate_text

Observed when at least two posts from the account have high normalized text similarity. Normalize whitespace, URLs, mentions, and case. Do not classify common short phrases without a minimum text length.

#### repeated_media_or_url

Observed when the same media URL or expanded URL appears repeatedly. Repetition is meaningful only when combined with other evidence.

#### high_retweet_or_repost_pattern

Observed when available metadata indicates an account mostly republishes content rather than producing original text. Treat as context or a weak raise signal only.

### Cluster-context signals

These use the report account set but do not make the Phase 5 coordination conclusion.

#### shared_text_with_other_analyzed_accounts

Observed when the account text is near-duplicate of another analyzed account. Include matching account IDs and similarity.

#### shared_creation_window

Observed when at least three analyzed accounts were created within a narrow time window. This is a weak signal and requires enough dates.

#### same_post_burst_window

Observed when multiple analyzed accounts post in the same short window. Do not imply common control.

## 5. Scoring model

Use a transparent weighted heuristic named account_behavior_v1.

### Per-account score

1. Compute every observed signal strength from 0 to 1.
2. Multiply by a fixed signal weight.
3. Sum positive contributions.
4. Apply weak counter-signal reductions.
5. Clamp to 0–100.
6. Set score null when meaningful coverage is absent.

Initial group weights:

| Signal group | Weight budget |
|---|---:|
| Profile | 30 |
| Activity | 30 |
| Content | 25 |
| Cluster context | 15 |
| Total | 100 |

Within each group, divide the budget among observed signals. Missing signals reduce coverage and confidence; they do not become zero-risk evidence.

Suggested labels:

    0–29   low_likelihood
    30–59  medium_likelihood
    60–100 high_likelihood

Use unclear instead of a label when fewer than two independent categories are observed, confidence is below 0.35, or the account has no profile metadata and no comparable posts.

### Confidence

Compute confidence separately from risk:

    profileCoverage = availableProfileFields / expectedProfileFields
    activityCoverage = min(availableComparablePosts / 4, 1)
    categoryCoverage = observedCategories / 4
    confidence = clamp(
      0.45 * profileCoverage +
      0.35 * activityCoverage +
      0.20 * categoryCoverage,
      0,
      1
    )

One weak signal must not produce a high-confidence label.

### Aggregate report status

Calculate:

    highLikelihoodRatio =
      highLikelihoodCount / scoredAccountCount

If no accounts are scored:

- status = insufficient_data
- score = null
- confidence = 0

Otherwise:

- elevated_automation_signals when high-likelihood count is at least 3 and ratio is at least 0.20.
- mixed_signals when at least one account is high or medium likelihood but the aggregate threshold is not met.
- low_signals when no account is high likelihood and evidence is adequate.

This aggregate status describes automation signals only. It must never use the word propaganda.

## 6. Pure analysis modules

Create:

    lib/analysis/account-behavior/
      types.ts
      normalize-text.ts
      profile-signals.ts
      activity-signals.ts
      content-signals.ts
      cluster-signals.ts
      score.ts
      analyze.ts
      index.ts

normalize-text.ts:

- Remove or canonicalize URLs.
- Normalize mentions.
- Collapse whitespace.
- Lowercase with a locale-independent method.
- Preserve a minimum meaningful text length.
- Calculate token overlap or normalized edit similarity.

profile-signals.ts:

- Input one NormalizedAccount plus observation context.
- Output BehaviorSignal array.

activity-signals.ts:

- Input account ID and available authored or related tweets.
- Output activity metrics and signals.

content-signals.ts:

- Input an account's tweets and media/URL fields.
- Output duplicate and reuse signals.

cluster-signals.ts:

- Input all assessed accounts and comparable tweets.
- Output per-account cluster signals.
- Keep separate so Phase 5 can reuse evidence.

score.ts:

- Input signals and coverage.
- Output score, label, confidence, and limitations.

analyze.ts input:

    {
      accounts: NormalizedAccount[]
      tweets: NormalizedTweet[]
      observationTime?: string
      config?: AccountBehaviorConfig
    }

Default configuration:

    {
      accountAgeThresholdDays: 30
      burstWindowMinutes: 30
      duplicateSimilarityThreshold: 0.90
      crossAccountSimilarityThreshold: 0.90
      minimumDuplicateTextLength: 20
      minimumComparablePosts: 4
    }

Configuration is internal and versioned. The client cannot submit arbitrary scoring weights.

## 7. Report and account integration

Create an account-behavior integration module.

After Phase 3 returns normalized ingestion data:

1. Build the deduplicated account set.
2. Group available tweets by author/provider ID.
3. Run analyzeAccountBehavior.
4. Upsert one accounts row per account:
   - provider_account_id
   - username
   - display_name
   - profile_image_url
   - safe public account_metadata
   - source_role
   - automation_score
   - automation_label
   - signals
5. Update the existing account_behavior analysis result.
6. Leave the other five feature rows pending or unavailable according to their phase.
7. Append account_behavior_completed or account_behavior_unavailable to report_events.

Do not store full raw tweets in accounts. Store only evidence needed to explain scores.

If an account cannot be scored, persist it with automation_score null, automation_label unclear, and limitations.

## 8. API and report behavior

Extend GET /api/reports/[reportId] to include:

    accountBehavior: {
      status: completed | unavailable | failed | pending
      result: AccountBehaviorResult | null
    }

Do not expose raw provider envelopes.

The UI-ready payload must support:

- Account avatar and username.
- Score and label.
- Confidence.
- Signal chips.
- Expandable evidence.
- Data coverage.
- Aggregate ratio and count.
- Limitations.

Use these labels:

- Low automation likelihood
- Medium automation likelihood
- High automation likelihood
- Unclear

Never use Bot, Human, Propaganda account, or Malicious account.

## 9. Persistence changes

Reuse Phase 2 accounts columns:

- automation_score
- automation_label
- signals

Store the validated AccountBehaviorResult in analysis_results.visual_payload. Store compact per-account signals in accounts.signals.

Add an updateAnalysisResult repository method:

    updateAnalysisResult(
      reportId,
      featureName,
      input: {
        status
        score
        confidence
        label
        summary
        signals
        visualPayload
        limitations
        errorCode
      }
    )

Scope updates by the report ID already authorized for the current session.

## 10. Tests and evaluation

All automated tests use Phase 1 fixtures, synthetic normalized accounts/tweets, and pure functions. No ScrapeBadger call is allowed.

### Signal tests

- Empty descriptions and profile URLs become missing data, not errors.
- New account emits very_new_account.
- Missing creation date emits a limitation.
- High following/follower ratio emits the expected signal.
- Low follower/high post count emits the expected signal.
- Four regular timestamps can emit regular_interval_pattern.
- Fewer than four timestamps does not emit cadence.
- Burst timestamps emit burst_activity.
- Near-duplicate posts emit near_duplicate_text.
- Short common phrases do not trigger duplicate detection.
- Repeated URLs/media emit repeated_media_or_url.
- Cross-account duplicate text emits a cluster signal.
- Missing cluster dates do not fabricate a signal.

### Scoring tests

- Score remains within 0–100.
- Confidence remains within 0–1.
- Missing fields reduce confidence.
- One weak signal produces unclear.
- Two independent strong categories can produce high_likelihood.
- Counter-signals do not force a human label.
- Threshold labels are stable at 29/30 and 59/60.
- Identical inputs produce identical JSON output.

### Aggregate tests

- Zero scored accounts returns insufficient_data.
- One high account does not trigger elevated aggregate status.
- Three high accounts with ratio at least 0.20 trigger elevated_automation_signals.
- High count below the ratio threshold returns mixed_signals.
- Aggregate status never says propaganda.
- Account count and ratio use scored accounts as denominator.

### Integration tests

- Post ingestion produces one assessment for the author and available retweeters.
- Duplicate provider IDs are analyzed once.
- Account rows are upserted with scores and signals.
- account_behavior result is updated without changing other feature rows.
- Unavailable account data persists as unclear with limitations.
- Report response contains no API key or raw provider payload.
- Account behavior analysis makes no ScrapeBadger call.

Run:

    node node_modules/typescript/lib/tsc.js --noEmit
    node node_modules/vitest/vitest.mjs run
    git diff --check
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/phase1-security-audit.ps1 -Root (Get-Location).Path

## 11. Detailed execution schedule

### 0:00–0:30 — Contracts and deterministic helpers

Add account-behavior types and Zod schemas, text normalization, similarity helpers, and signal constructors. Test primitives.

### 0:30–1:30 — Signal modules

Implement profile, activity, content, and cluster-context signals. Test modules independently.

### 1:30–2:15 — Scoring and aggregate status

Implement weighted score, confidence, labels, unclear state, and aggregate status. Test thresholds and deterministic output.

### 2:15–3:00 — Report/account integration

Add repository update methods, upsert account assessments, update account_behavior result, append report events, and extend report response.

### 3:00–3:40 — Fixture validation and regression

Run analysis on Phase 1 retweeter and user fixtures. Confirm no provider calls and review explanations.

### 3:40–4:00 — Verification and checkpoint

Run TypeScript, Vitest, diff, and security audit. Write docs/phase-4-results.md. Commit as phase-4: add account behavior detection and push to GitHub.

## 12. Required artifacts

- lib/contracts/account-behavior.ts
- lib/analysis/account-behavior/*
- Repository update method for analysis results
- Account upsert integration
- Updated report response
- tests/phase4-account-behavior.test.ts
- docs/phase-4-results.md

Do not add definitive bot/human labels, propaganda labels, private-data collection, background monitoring, follower/following crawls, provider calls from analysis functions, hidden model calls, unversioned scoring weights, or raw provider payloads in report responses.

## 13. Exit criteria

- Every scored account has a versioned, explainable assessment.
- Scores and confidence validate.
- Missing data produces limitations and lower confidence.
- Account behavior output is deterministic.
- Aggregate status uses the configured ratio rule.
- Accounts rows contain safe score/signal data.
- account_behavior result is updated without altering other features.
- Automated tests make zero ScrapeBadger calls.
- UI-ready payload includes labels, evidence, confidence, and coverage.
- No output claims definitive bot/human identity or propaganda.
- docs/phase-4-results.md is complete.
- A checkpoint commit is pushed to GitHub.

## 14. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Public signals are weak proxies | High | Likelihood language, confidence, limitations, no definitive labels |
| Small sample size | High | Require category coverage; return unclear when evidence is sparse |
| False positives from reposting | Medium | Repost-heavy behavior is context/weak signal only |
| Verified accounts appear automated | Medium | Verification is weak context, never proof of human behavior |
| Provider fields are inconsistent | Medium | Normalize at Phase 3 boundary and test null handling |
| Score becomes opaque | High | Store signal codes, ruleset version, and explanations |
| Phase 5 duplicates cluster logic | Medium | Keep cluster signal module separate and reusable |
| Large visual payload | Medium | Store compact account signals and measure before adding tables |
| Red color implies certainty | High | Pair color with labels, confidence, and limitations |

