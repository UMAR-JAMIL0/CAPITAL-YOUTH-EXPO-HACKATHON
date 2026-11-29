import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rows: [] as any[], saved: null as any, reads: 0 }));
vi.mock("../lib/repositories/uploaded-media-history.ts", () => ({
  listUploadedMediaHistory: vi.fn(async () => state.rows),
  getUploadedMediaHistoryById: vi.fn(async () => { state.reads += 1; return state.saved; }),
}));

import { GET as listHistory } from "../app/api/media/history/route.ts";
import { GET as readHistory } from "../app/api/media/history/[id]/route.ts";

const id = "00000000-0000-4000-8000-000000000004";
const saved = {
  id,
  sha256: "a".repeat(64),
  mimeType: "image/jpeg",
  byteLength: 1234,
  width: 100,
  height: 80,
  savedAt: "2026-11-29T10:00:00.000Z",
  result: {
    version: 1,
    source: "direct_upload",
    processing: { sha256: "a".repeat(64), mimeType: "image/jpeg", byteLength: 1234, width: 100, height: 80 },
    deepfake: { status: "unavailable" },
    imageReuse: { status: "unavailable", matches: [] },
    providerUsage: {},
  },
};

describe("shared uploaded image history routes", () => {
  beforeEach(() => {
    state.rows = [];
    state.saved = null;
    state.reads = 0;
  });

  it("lists saved image checks for a visitor with no session cookie", async () => {
    state.rows = [{ id, sha256: "a".repeat(64), mimeType: "image/jpeg", byteLength: 1234, width: 100, height: 80, deepfakeStatus: "unavailable", imageReuseStatus: "unavailable", matchCount: 0, savedAt: "2026-11-29T10:00:00.000Z" }];
    const response = await listHistory(new Request("https://example.test/api/media/history"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: state.rows });
    expect(response.headers.get("cache-control")).toContain("public");
  });

  it("returns a saved analysis detail without a session or provider call", async () => {
    state.saved = saved;
    const response = await readHistory(new Request(`https://example.test/api/media/history/${id}`), { params: Promise.resolve({ id }) });
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(payload).toMatchObject({ id, savedAt: saved.savedAt, sharedCacheHit: true, historySaved: true, source: "direct_upload" });
    expect(state.reads).toBe(1);
  });

  it("rejects malformed result ids without reading storage", async () => {
    const response = await readHistory(new Request("https://example.test/api/media/history/not-an-id"), { params: Promise.resolve({ id: "not-an-id" }) });
    expect(response.status).toBe(404);
    expect(state.reads).toBe(0);
  });
});
