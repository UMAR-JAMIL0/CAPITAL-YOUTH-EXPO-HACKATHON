import { afterEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvCache } from "../lib/server/env.ts";
import { POST } from "../app/api/analyze/route.ts";

vi.mock("../lib/ingestion/orchestrator.ts", () => ({ runIngestion: vi.fn() }));

describe("post ingestion configuration errors", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetServerEnvCache();
  });

  it("returns the safe environment validation detail instead of ingestion_failed", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    resetServerEnvCache();

    const response = await POST(new Request("https://example.test/api/analyze", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://x.com/example/status/123" }),
    }));
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.error).toBe("invalid_environment");
    expect(body.message).toContain("NEXT_PUBLIC_SUPABASE_URL");
    expect(body.message).not.toContain("service-test");
  });
});
