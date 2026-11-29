import { afterEach, describe, expect, it, vi } from "vitest";
import { FEATURE_CATALOG } from "../lib/features/catalog.ts";
import { readActiveReport, sameReportUrl } from "../lib/client/active-report.ts";
import { readFeatureReportHistory, recordFeatureReportUse } from "../lib/client/feature-report-history.ts";
import { clearClaimVerificationSnapshot, readClaimVerificationSnapshot, saveClaimVerificationSnapshot } from "../lib/client/claim-verification-session.ts";
import { clearFeatureResultSnapshot, readFeatureResultSnapshot, saveFeatureResultSnapshot, validateFeatureResult } from "../lib/client/feature-result-session.ts";

afterEach(() => vi.unstubAllGlobals());

describe("feature workspaces", () => {
  it("provides a dedicated route for each implemented investigation feature", () => {
    const slugs = FEATURE_CATALOG.map((feature) => feature.slug);

    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs).toEqual(expect.arrayContaining([
      "claim-verification",
      "narrative-evolution",
      "account-behavior",
      "coordination",
      "post-boost",
      "deepfake",
      "image-reuse",
    ]));
  });

  it("reuses the active report across X and Twitter URL variants", () => {
    expect(sameReportUrl("https://twitter.com/Example/status/123?s=20", "https://x.com/example/status/123")).toBe(true);
    expect(sameReportUrl("https://x.com/example/status/123", "https://x.com/example/status/456")).toBe(false);
  });

  it("does not try to read session storage during server rendering", () => {
    expect(readActiveReport()).toBeNull();
    expect(readFeatureReportHistory("claim-verification")).toEqual([]);
  });

  it("keeps last-used reports separate per feature tab and moves a reused report to the front", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", { sessionStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    } });

    const first = { reportId: "report-1", url: "https://x.com/one/status/1", inputType: "post" as const };
    const second = { reportId: "report-2", url: "https://x.com/two/status/2", inputType: "post" as const };
    recordFeatureReportUse("claim-verification", first, "2026-11-28T10:00:00.000Z");
    recordFeatureReportUse("claim-verification", second, "2026-11-28T11:00:00.000Z");
    recordFeatureReportUse("narrative-evolution", first, "2026-11-28T10:30:00.000Z");
    const reordered = recordFeatureReportUse("claim-verification", first, "2026-11-28T12:00:00.000Z");

    expect(reordered.map((item) => item.reportId)).toEqual(["report-1", "report-2"]);
    expect(readFeatureReportHistory("narrative-evolution").map((item) => item.reportId)).toEqual(["report-1"]);
  });

  it("keeps the latest claim result in this tab until it is replaced or cleared", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", { sessionStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => { store.delete(key); },
    } });

    const result = {
      version: 1 as const,
      status: "insufficient_data" as const,
      postId: "post-1",
      extractionVersion: "test-v1",
      claims: [],
      evidence: [],
      providerUsage: {
        provider: "deepseek",
        requestCount: 0,
        creditsUsed: null,
        documentedCreditsPerRequest: null,
        maxCreditsPerRequest: 100,
        requestsOverLimit: 0,
        requestAudits: [],
      },
      limitations: [],
    };
    const first = { reportId: "report-1", url: "https://x.com/user/status/1", result };
    expect(saveClaimVerificationSnapshot(first)).toBe(true);
    expect(readClaimVerificationSnapshot()).toEqual(first);

    const second = { ...first, reportId: "report-2", url: "https://x.com/user/status/2" };
    saveClaimVerificationSnapshot(second);
    expect(readClaimVerificationSnapshot()).toEqual(second);

    clearClaimVerificationSnapshot();
    expect(readClaimVerificationSnapshot()).toBeNull();
  });

  it("stores feature results separately by tab and validates restored payloads", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", { sessionStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    } });

    const narrativeSnapshot = {
      reportId: "report-narrative",
      input: "https://x.com/user/status/1",
      savedAt: "2026-11-29T10:00:00.000Z",
      result: { source: "invalid", result: {}, providerUsage: {} },
    };
    expect(saveFeatureResultSnapshot("narrative-evolution", narrativeSnapshot)).toBe(true);
    expect(readFeatureResultSnapshot("narrative-evolution")).toEqual(narrativeSnapshot);
    expect(readFeatureResultSnapshot("deepfake")).toBeNull();
    expect(validateFeatureResult("narrative-evolution", narrativeSnapshot.result)).toBeNull();

    saveFeatureResultSnapshot("deepfake", { ...narrativeSnapshot, reportId: "report-media" });
    clearFeatureResultSnapshot("narrative-evolution");
    expect(readFeatureResultSnapshot("narrative-evolution")).toBeNull();
    expect(readFeatureResultSnapshot("deepfake")?.reportId).toBe("report-media");
  });
});
