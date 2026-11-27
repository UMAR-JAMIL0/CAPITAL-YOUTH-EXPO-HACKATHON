import "server-only";

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

export type LocalAccountCacheRecord = {
  cacheKey: string;
  username: string;
  providerAccountId?: string | null;
  sourceProvider: "scrapebadger" | "fixture";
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

function safeUsername(username: string): string {
  return username.replace(/^@/, "").trim().toLowerCase();
}

function fileFor(username: string): string {
  return path.join(cacheDirectory, safeUsername(username) + ".json");
}

export async function getLocalAccountCache(username: string): Promise<LocalAccountCacheRecord | null> {
  try {
    const parsed = JSON.parse(await readFile(fileFor(username), "utf8")) as LocalAccountCacheRecord;
    if (new Date(parsed.expiresAt).getTime() <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function putLocalAccountCache(record: LocalAccountCacheRecord): Promise<void> {
  await mkdir(cacheDirectory, { recursive: true });
  await writeFile(fileFor(record.username), JSON.stringify(record, null, 2) + "\n", "utf8");
}

export async function listLocalAccountCache(username?: string, limit = 20): Promise<LocalAccountCacheRecord[]> {
  await mkdir(cacheDirectory, { recursive: true });
  const names = username ? [safeUsername(username) + ".json"] : await readdir(cacheDirectory);
  const results: LocalAccountCacheRecord[] = [];
  for (const name of names.filter((item) => item.endsWith(".json"))) {
    try {
      const item = JSON.parse(await readFile(path.join(cacheDirectory, name), "utf8")) as LocalAccountCacheRecord;
      if (new Date(item.expiresAt).getTime() > Date.now()) results.push(item);
    } catch {
      // Ignore incomplete cache files.
    }
  }
  return results.sort((a, b) => b.fetchedAt.localeCompare(a.fetchedAt)).slice(0, Math.max(1, Math.min(limit, 100)));
}

export function localAccountCacheDirectory(): string {
  return cacheDirectory;
}
