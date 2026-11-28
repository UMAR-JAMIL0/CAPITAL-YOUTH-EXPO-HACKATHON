import { describe, expect, it } from "vitest";
import { FEATURE_ACCESS_KEY, isRestrictedFeatureSlug, isValidFeatureAccessCredentials } from "../lib/client/feature-access.ts";

describe("restricted feature access", () => {
  it("accepts only the configured administrator credentials", () => {
    expect(isValidFeatureAccessCredentials("admin", "1122")).toBe(true);
    expect(isValidFeatureAccessCredentials(" Admin ", "1122")).toBe(true);
    expect(isValidFeatureAccessCredentials("user", "1122")).toBe(false);
    expect(isValidFeatureAccessCredentials("admin", "wrong")).toBe(false);
  });

  it("uses a tab-session storage key", () => {
    expect(FEATURE_ACCESS_KEY).toBe("beware.feature-access.v1");
  });

  it("restricts only the narrative, network, and post-boost modules", () => {
    expect(["coordination", "post-boost", "narrative-evolution"].every(isRestrictedFeatureSlug)).toBe(true);
    expect(isRestrictedFeatureSlug("claim-verification")).toBe(false);
    expect(isRestrictedFeatureSlug("image-reuse")).toBe(false);
  });
});
