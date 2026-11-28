import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../app/api/health/route.ts";
import { resetServerEnvCache } from "../lib/server/env.ts";

describe("health route with embedded server configuration", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubEnv("SCRAPEBADGER_API_KEY", "");
    resetServerEnvCache();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetServerEnvCache();
  });

  it("reports configured media providers without relying on Vercel API variables", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe("ok");
    expect(body.optionalProvidersMissing).toEqual([]);
    expect(body.contractVersion).toBe(1);
    expect(body.source).toBe("scrapebadger");
    expect(body.paidCallsMade).toBe(0);
    expect(body.code).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
  });
});

