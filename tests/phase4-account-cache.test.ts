import { describe, expect, it } from "vitest";
import {
  countReturnedItems,
  summarizeCredits,
} from "../lib/repositories/account-analysis-cache.ts";

describe("Phase 4 provider cost and account cache helpers", () => {
  it("counts provider response items across documented envelopes", () => {
    expect(countReturnedItems({ data: [{ id: "1" }, { id: "2" }] })).toBe(2);
    expect(countReturnedItems({ tweets: [{ id: "1" }] })).toBe(1);
    expect(countReturnedItems({ users: [{ id: "1" }, { id: "2" }, { id: "3" }] })).toBe(3);
    expect(countReturnedItems({ id: "single" })).toBe(1);
    expect(countReturnedItems({ error: "no data" })).toBeNull();
  });

  it("summarizes provider calls, cache hits, and credits", () => {
    expect(summarizeCredits([
      { creditsUsed: 21, cacheHit: false },
      { creditsUsed: 11, cacheHit: false },
      { creditsUsed: null, cacheHit: true },
    ])).toEqual({ totalCreditsUsed: 32, providerCalls: 2, cacheHits: 1 });
  });
});

