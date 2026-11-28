import { afterEach, describe, expect, it, vi } from "vitest";
import { getServerEnv, resetServerEnvCache } from "../lib/server/env.ts";
import { POST } from "../app/api/analyze/route.ts";

describe("post ingestion runtime configuration", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetServerEnvCache();
  });

  it("loads the embedded provider configuration when Vercel variables are absent", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubEnv("SCRAPEBADGER_API_KEY", "");
    resetServerEnvCache();

    const config = getServerEnv();

    expect(config.NEXT_PUBLIC_SUPABASE_URL).toMatch(/^https:\/\/[a-z0-9]+\.supabase\.co$/);
    expect(config.NEXT_PUBLIC_SUPABASE_ANON_KEY.length).toBeGreaterThan(0);
    expect(config.SUPABASE_SERVICE_ROLE_KEY.length).toBeGreaterThan(0);
    expect(config.SCRAPEBADGER_API_KEY.length).toBeGreaterThan(0);
  });

  it("returns a client error for unsupported URLs without calling providers", async () => {
    const response = await POST(new Request("https://example.test/api/analyze", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://example.com/not-an-x-post" }),
    }));
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error).toBe("invalid_url");
  });
});
