import "server-only";

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { isValidSessionId } from "./session.ts";

export type LocalAccountCacheRecord = {
  cacheKey: string;
  username: string;
  providerAccountId?: string | null;
  sourceProvider: "scrapebadger";
  normalizedProfile: unknown;
  normalizedTweets: unknown[];
  rawProfile: unknown;
  rawTweets: unknown;
  assessmentResult: unknown;
  audits: unknown[];
  totalCreditsUsed: number;
  requestCount: number;
  fetchedAt: string;
  expiresAt: string;
};

const cacheDirectory = path.join(process.cwd(), "data", "account-cache");
const historyDirectory = path.join(cacheDirectory, "session-history");

function safeUsername(username: string): string {
  return username.replace(/^@/, "").trim().toLowerCase();
}

function fileFor(cacheKey: string): string {
  const digest = createHash("sha256").update(cacheKey).digest("hex");
  return path.join(cacheDirectory, digest + ".json");
}

export async function getLocalAccountCache(username: string, cacheKey: string): Promise<LocalAccountCacheRecord | null> {
  const candidates = [fileFor(cacheKey), path.join(cacheDirectory, safeUsername(username) + ".json")];
  for (const file of candidates) {
    try {
      const parsed = JSON.parse(await readFile(file, "utf8")) as LocalAccountCacheRecord;
      if (parsed.cacheKey !== cacheKey || new Date(parsed.expiresAt).getTime() <= Date.now()) continue;
      return parsed;
    } catch {
      // Try the next cache location.
    }
  }
  return null;
}

export async function putLocalAccountCache(record: LocalAccountCacheRecord): Promise<void> {
  await mkdir(cacheDirectory, { recursive: true });
  await writeFile(fileFor(record.cacheKey), JSON.stringify(record, null, 2) + "\n", "utf8");
}

type LocalHistoryLink = { username: string; cacheKey: string; checkedAt: string };

function historyFile(sessionId: string): string {
  if (!isValidSessionId(sessionId)) throw new Error("invalid_session_id");
  return path.join(historyDirectory, sessionId + ".json");
}

export async function linkLocalAccountHistory(
  sessionId: string,
  username: string,
  cacheKey: string,
  checkedAt = new Date().toISOString(),
): Promise<void> {
  await mkdir(historyDirectory, { recursive: true });
  const file = historyFile(sessionId);
  let links: LocalHistoryLink[] = [];
  try {
    const parsed = JSON.parse(await readFile(file, "utf8")) as unknown;
    if (Array.isArray(parsed)) links = parsed.filter((item): item is LocalHistoryLink =>
      !!item && typeof item === "object" &&
      typeof (item as LocalHistoryLink).username === "string" &&
      typeof (item as LocalHistoryLink).cacheKey === "string" &&
      typeof (item as LocalHistoryLink).checkedAt === "string",
    );
  } catch {
    links = [];
  }
  const normalized = safeUsername(username);
  const next = [{ username: normalized, cacheKey, checkedAt }, ...links.filter((item) => item.username !== normalized)]
    .slice(0, 100);
  await writeFile(file, JSON.stringify(next, null, 2) + "\n", "utf8");
}

export async function listLocalAccountCacheForSession(
  sessionId: string,
  username?: string,
  limit = 20,
): Promise<LocalAccountCacheRecord[]> {
  let links: LocalHistoryLink[];
  try {
    const parsed = JSON.parse(await readFile(historyFile(sessionId), "utf8")) as unknown;
    links = Array.isArray(parsed) ? parsed.filter((item): item is LocalHistoryLink =>
      !!item && typeof item === "object" &&
      typeof (item as LocalHistoryLink).username === "string" &&
      typeof (item as LocalHistoryLink).cacheKey === "string" &&
      typeof (item as LocalHistoryLink).checkedAt === "string",
    ) : [];
  } catch {
    return [];
  }
  const normalizedFilter = username ? safeUsername(username) : undefined;
  const selected = links.filter((item) => !normalizedFilter || item.username === normalizedFilter)
    .slice(0, Math.max(1, Math.min(limit, 100)));
  const records = await Promise.all(selected.map((item) => getLocalAccountCache(item.username, item.cacheKey)));
  return records.filter((item): item is LocalAccountCacheRecord => item !== null);
}

export function localAccountCacheDirectory(): string {
  return cacheDirectory;
}
