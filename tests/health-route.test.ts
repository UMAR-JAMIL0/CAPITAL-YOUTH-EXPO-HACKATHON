import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET } from "../app/api/health/route.ts";
import { resetServerEnvCache } from "../lib/server/env.ts";

const baseEnv = {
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

describe("Phase 2 health route", () => {
  beforeEach(() => {
    for (const [key, value] of Object.entries(baseEnv)) process.env[key] = value;
    resetServerEnvCache();
  });

  afterEach(() => {
    resetServerEnvCache();
  });

  it("returns degraded without optional providers and never includes secrets", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe("degraded");
    expect(body.contractVersion).toBe(1);
    expect(body.source).toBe("scrapebadger");
    expect(body.paidCallsMade).toBe(0);
    expect(JSON.stringify(body)).not.toContain("sb-test");
    expect(JSON.stringify(body)).not.toContain("service-test");
  });

  it("returns 503 for invalid required configuration", async () => {
    delete process.env.SCRAPEBADGER_API_KEY;
    resetServerEnvCache();
    const response = await GET();
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.code).toBe("invalid_environment");
    expect(JSON.stringify(body)).not.toContain("service-test");
  });
});

