import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "../app/api/favicons/route.ts";
import { normalizePublicHostname } from "../lib/server/favicon-proxy.ts";

afterEach(() => vi.unstubAllGlobals());

describe("favicon proxy", () => {
  it("accepts public hostnames and rejects IP, local, and URL-shaped input", () => {
    expect(normalizePublicHostname("news.example.com")).toBe("news.example.com");
    expect(normalizePublicHostname("127.0.0.1")).toBeNull();
    expect(normalizePublicHostname("2130706433")).toBeNull();
    expect(normalizePublicHostname("localhost")).toBeNull();
    expect(normalizePublicHostname("host.internal")).toBeNull();
    expect(normalizePublicHostname("https://example.com/path")).toBeNull();
  });

  it("uses only the fixed favicon upstream and returns a bounded cached image", async () => {
    const fakeFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.origin + url.pathname).toBe("https://www.google.com/s2/favicons");
      expect(url.searchParams.get("domain")).toBe("news.example.com");
      return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png", "content-length": "3" } });
    });
    vi.stubGlobal("fetch", fakeFetch);
    const response = await GET(new Request("https://app.example/api/favicons?domain=news.example.com"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toContain("max-age=86400");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid domains without making an upstream request", async () => {
    const fakeFetch = vi.fn();
    vi.stubGlobal("fetch", fakeFetch);
    const response = await GET(new Request("https://app.example/api/favicons?domain=10.0.0.1"));
    expect(response.status).toBe(400);
    expect(fakeFetch).not.toHaveBeenCalled();
  });

  it("rejects non-image content from the upstream service", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not an image", { headers: { "content-type": "text/html" } })));
    const response = await GET(new Request("https://app.example/api/favicons?domain=example.com"));
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "favicon_unavailable" });
  });

  it("enforces the response size limit", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(128 * 1024 + 1), { headers: { "content-type": "image/png" } })));
    const response = await GET(new Request("https://app.example/api/favicons?domain=example.com"));
    expect(response.status).toBe(502);
  });
});
