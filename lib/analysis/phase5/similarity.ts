import type { NormalizedTweet } from "../../contracts/source.ts";

export function normalizePhase5Text(input: string): string {
  return input
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/https?:\/\/\S+/gi, " <url> ")
    .replace(/@([A-Za-z0-9_]+)/g, " <mention> ")
    .replace(/[#]+/g, "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^\p{L}\p{N}_<> ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("en-US");
}

export function textTokens(input: string): string[] {
  return normalizePhase5Text(input).split(" ").filter(Boolean);
}

export function tokenJaccard(left: string, right: string): number {
  const a = new Set(textTokens(left));
  const b = new Set(textTokens(right));
  if (!a.size || !b.size) return 0;
  const intersection = [...a].filter((token) => b.has(token)).length;
  const union = new Set([...a, ...b]).size;
  return union ? intersection / union : 0;
}

export function characterSimilarity(left: string, right: string): number {
  const a = normalizePhase5Text(left);
  const b = normalizePhase5Text(right);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const max = Math.max(a.length, b.length);
  let prefix = 0;
  while (prefix < Math.min(a.length, b.length) && a[prefix] === b[prefix]) prefix += 1;
  const distance = Math.abs(a.length - b.length) + (max - prefix);
  return Math.max(0, 1 - distance / Math.max(1, max * 2));
}

export function eligibleForNearDuplicate(tweet: NormalizedTweet): boolean {
  return normalizePhase5Text(tweet.text).replace(/<url>|<mention>/g, "").replace(/\s/g, "").length >= 20;
}

export function normalizedUrls(tweet: NormalizedTweet): string[] {
  return tweet.urls.map((value) => {
    try {
      const url = new URL(value);
      for (const key of [...url.searchParams.keys()]) {
        if (/^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$)/i.test(key)) url.searchParams.delete(key);
      }
      url.hash = "";
      return url.toString().replace(/\/$/, "");
    } catch {
      return value.trim().toLowerCase();
    }
  }).filter(Boolean);
}

export function mediaKeys(tweet: NormalizedTweet): string[] {
  return tweet.media.map((media) => media.mediaKey ?? media.url ?? media.previewImageUrl).filter((value): value is string => Boolean(value));
}

export function minutesBetween(left: string | null, right: string | null): number | null {
  if (!left || !right) return null;
  const delta = Math.abs(Date.parse(left) - Date.parse(right));
  return Number.isFinite(delta) ? delta / 60000 : null;
}

export function mean(values: number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}
