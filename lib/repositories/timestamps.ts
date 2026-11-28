export function normalizeDatabaseTimestamp(value: unknown): string {
  if (typeof value !== "string") return String(value ?? "");
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
}

export function normalizeNullableDatabaseTimestamp(value: unknown): string | null {
  return value === null || value === undefined ? null : normalizeDatabaseTimestamp(value);
}
