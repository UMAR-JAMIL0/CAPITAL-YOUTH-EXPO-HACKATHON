import { describe, expect, it } from "vitest";
import { FEATURE_CATALOG } from "../lib/features/catalog.ts";
import { readActiveReport, sameReportUrl } from "../lib/client/active-report.ts";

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
  });
});
