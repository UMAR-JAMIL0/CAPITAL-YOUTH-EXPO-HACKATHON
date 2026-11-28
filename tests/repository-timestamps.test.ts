import { describe, expect, it } from "vitest";
import { normalizeDatabaseTimestamp, normalizeNullableDatabaseTimestamp } from "../lib/repositories/timestamps.ts";

describe("database timestamp normalization", () => {
  it("converts PostgreSQL timestamp strings into ISO datetimes", () => {
    expect(normalizeDatabaseTimestamp("2026-11-28 10:44:23.925211+00"))
      .toBe("2026-11-28T10:44:23.925Z");
    expect(normalizeDatabaseTimestamp("2026-11-28T10:44:23.925211+00:00"))
      .toBe("2026-11-28T10:44:23.925Z");
  });

  it("preserves null timestamps and leaves unparseable values for schema validation", () => {
    expect(normalizeNullableDatabaseTimestamp(null)).toBeNull();
    expect(normalizeDatabaseTimestamp("not-a-timestamp")).toBe("not-a-timestamp");
  });
});
