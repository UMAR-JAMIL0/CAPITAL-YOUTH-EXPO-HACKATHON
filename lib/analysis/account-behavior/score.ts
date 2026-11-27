import type { AccountBehaviorAssessment, AutomationLabel, BehaviorSignal } from "../../contracts/account-behavior.ts";
import type { NormalizedAccount } from "../../contracts/source.ts";
import type { AccountCoverage } from "../../contracts/account-behavior.ts";

const groupWeights = { profile: 30, activity: 25, content: 25, interaction: 10, network: 10 } as const;

export function scoreAccount(account: NormalizedAccount, signals: BehaviorSignal[], coverage: AccountCoverage, limitations: string[]): AccountBehaviorAssessment {
  const observedCategories = new Set(signals.filter((signal) => signal.observed).map((signal) => signal.category));
  const positive = signals.filter((signal) => signal.observed && signal.direction === "raises");
  const score = positive.length ? Math.max(0, Math.min(100, positive.reduce((sum, signal) => sum + signal.strength * groupWeights[signal.category], 0))) : 0;
  const confidence = Math.max(0, Math.min(1, 0.45 * Math.min(coverage.profileFields / 7, 1) + 0.35 * Math.min(coverage.comparablePosts / 4, 1) + 0.2 * Math.min(observedCategories.size / 4, 1))) * (coverage.comparablePosts < 4 ? 0.7 : 1);
  let label: AutomationLabel = "unclear";
  if (coverage.comparablePosts < 4) label = "unclear";
  else if (observedCategories.size >= 2 && confidence >= 0.55 && positive.length >= 2 && positive.some((signal) => ["activity", "content", "interaction", "network"].includes(signal.category))) label = score >= 60 ? "high_likelihood" : score >= 30 ? "medium_likelihood" : "low_likelihood";
  else if (observedCategories.size >= 2 && confidence >= 0.35 && positive.length >= 2) label = "medium_likelihood";
  else if (confidence >= 0.55 && positive.length === 0) label = "low_likelihood";
  else label = "unclear";
  const finalScore = label === "unclear" && confidence < 0.35 ? null : score;
  return { providerAccountId: account.providerId, username: account.username, score: finalScore, label, confidence, signals, dataCoverage: coverage, limitations };
}

