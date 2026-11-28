import { afterEach, describe, expect, it, vi } from "vitest";
import { FEATURE_CATALOG } from "../lib/features/catalog.ts";
import { readActiveReport, sameReportUrl } from "../lib/client/active-report.ts";
import { readFeatureReportHistory, recordFeatureReportUse } from "../lib/client/feature-report-history.ts";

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
});
