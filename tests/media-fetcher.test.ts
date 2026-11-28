import { describe, expect, it, vi } from "vitest";
import { fetchNormalizedImage, isPublicIp, MAX_MEDIA_PIXELS } from "../lib/server/media-fetcher.ts";

function png(width = 640, height = 480, contentType = "image/png") {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return { statusCode: 200, headers: { "content-type": contentType, "content-length": String(bytes.length) }, bytes };
}

describe("Phase 8 safe media fetcher", () => {
  it("pins a resolved public media host and derives type, dimensions, and SHA-256 from bytes", async () => {
    const requestPinned = vi.fn(async () => png());
    const result = await fetchNormalizedImage("https://pbs.twimg.com/media/example?format=png", {
      resolveAddresses: async () => [{ address: "93.184.216.34", family: 4 }],
      requestPinned,
    });
    expect(result).toMatchObject({ mimeType: "image/png", byteLength: 24, width: 640, height: 480 });
    expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(requestPinned).toHaveBeenCalledWith({ address: "93.184.216.34", family: 4 }, "pbs.twimg.com", "/media/example?format=png", expect.any(Number));
  });

  it("rejects other hosts and private DNS results before requesting image bytes", async () => {
    const requestPinned = vi.fn();
    await expect(fetchNormalizedImage("https://attacker.example/image.png", {
      resolveAddresses: async () => [{ address: "93.184.216.34", family: 4 }], requestPinned,
    })).rejects.toThrow("media_host_not_allowed");
    await expect(fetchNormalizedImage("https://pbs.twimg.com/media/image", {
      resolveAddresses: async () => [{ address: "127.0.0.1", family: 4 }], requestPinned,
    })).rejects.toThrow("media_host_resolved_to_non_public_address");
    expect(requestPinned).not.toHaveBeenCalled();
  });

  it("blocks redirects, MIME mismatches, and oversized pixel dimensions", async () => {
    await expect(fetchNormalizedImage("https://pbs.twimg.com/media/image", {
      resolveAddresses: async () => [{ address: "93.184.216.34", family: 4 }],
      requestPinned: async () => { throw new Error("media_redirect_not_allowed"); },
    })).rejects.toThrow("media_redirect_not_allowed");
    await expect(fetchNormalizedImage("https://pbs.twimg.com/media/image.jpg", {
      resolveAddresses: async () => [{ address: "93.184.216.34", family: 4 }],
      requestPinned: async () => png(4, 4, "image/jpeg"),
    })).rejects.toThrow("media_mime_type_invalid");
    await expect(fetchNormalizedImage("https://pbs.twimg.com/media/image", {
      resolveAddresses: async () => [{ address: "93.184.216.34", family: 4 }],
      requestPinned: async () => png(MAX_MEDIA_PIXELS + 1, 1),
    })).rejects.toThrow("media_pixel_limit_exceeded");
  });

  it("rejects reserved address ranges", () => {
    expect(isPublicIp("10.0.0.1", 4)).toBe(false);
    expect(isPublicIp("169.254.1.1", 4)).toBe(false);
    expect(isPublicIp("8.8.8.8", 4)).toBe(true);
    expect(isPublicIp("::1", 6)).toBe(false);
    expect(isPublicIp("2001:db8::1", 6)).toBe(false);
    expect(isPublicIp("2606:4700:4700::1111", 6)).toBe(true);
  });
});
