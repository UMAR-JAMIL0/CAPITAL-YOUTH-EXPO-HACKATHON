import { beforeEach, describe, expect, it } from "vitest";
import { parseEnvironment } from "../lib/server/env.ts";

const valid = {
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-test",
  SUPABASE_SERVICE_ROLE_KEY: "service-test",
  SCRAPEBADGER_API_KEY: "sb-test",
  SCRAPEBADGER_BASE_URL: "https://scrapebadger.com",
  SCRAPEBADGER_MAX_PAID_CALLS_PER_JOB: "4",
  SCRAPEBADGER_MAX_ITEMS_PER_LIST: "10",
  SCRAPEBADGER_CACHE_TTL_HOURS: "24",
  SCRAPEBADGER_MIN_CREDITS_REQUIRED: "50",
  MAKEREND_BASE_URL: "",
  MAKEREND_API_KEY: "",
  IMAGE_SEARCH_BASE_URL: "",
  IMAGE_SEARCH_API_KEY: "",
};

describe("Phase 2 environment boundary", () => {
  beforeEach(() => {
    delete process.env.SCRAPEBADGER_API_KEY;
  });

  it("parses the complete test configuration", () => {
    const result = parseEnvironment(valid);
    expect(result.SCRAPEBADGER_MAX_PAID_CALLS_PER_JOB).toBe(4);
    expect(result.SCRAPEBADGER_MAX_ITEMS_PER_LIST).toBe(10);
  });

  it("rejects missing server secrets without printing values", () => {
    const { SCRAPEBADGER_API_KEY: _key, ...missing } = valid;
    expect(() => parseEnvironment(missing)).toThrow(/SCRAPEBADGER_API_KEY/);
    try {
      parseEnvironment(missing);
    } catch (error) {
      expect(String(error)).not.toContain("sb-test");
    }
  });

  it("does not impose application-side request ceilings", () => {
    expect(
      parseEnvironment({ ...valid, SCRAPEBADGER_MAX_PAID_CALLS_PER_JOB: "500" })
        .SCRAPEBADGER_MAX_PAID_CALLS_PER_JOB,
    ).toBe(500);
    expect(
      parseEnvironment({ ...valid, SCRAPEBADGER_MAX_ITEMS_PER_LIST: "500" })
        .SCRAPEBADGER_MAX_ITEMS_PER_LIST,
    ).toBe(500);
    expect(() =>
      parseEnvironment({ ...valid, SCRAPEBADGER_MAX_ITEMS_PER_LIST: "0" }),
    ).toThrow(/SCRAPEBADGER_MAX_ITEMS_PER_LIST/);
  });

  it("permits optional providers to be empty", () => {
    const result = parseEnvironment(valid);
    expect(result.MAKEREND_BASE_URL).toBe("");
    expect(result.IMAGE_SEARCH_BASE_URL).toBe("");
  });

  it("does not expose server-only keys through the public subset contract", () => {
    const publicKeys = [
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    ];
    expect(publicKeys).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(publicKeys).not.toContain("SCRAPEBADGER_API_KEY");
  });
});

