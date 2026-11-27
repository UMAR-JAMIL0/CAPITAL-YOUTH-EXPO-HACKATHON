import { z } from "zod";

const MAX_URL_LENGTH = 2048;
const X_HOSTS = new Set(["x.com", "www.x.com", "twitter.com", "www.twitter.com"]);
const RESERVED_PROFILE_ROUTES = new Set([
  "home",
  "explore",
  "search",
  "notifications",
  "messages",
  "settings",
  "i",
  "compose",
]);

export const socialUrlInputSchema = z.object({
  url: z.string().trim().min(1).max(MAX_URL_LENGTH),
});

export type ParsedSocialUrl =
  | {
      inputType: "post";
      tweetId: string;
      canonicalUrl: string;
      usernameHint: string | null;
      submittedUrl: string;
    }
  | {
      inputType: "profile";
      username: string;
      canonicalUrl: string;
      submittedUrl: string;
    };

function cleanUsername(value: string): string {
  return value.replace(/^@/, "");
}

function canonicalUsername(value: string): string {
  return cleanUsername(value).toLowerCase();
}

function assertSafeUrl(url: URL): void {
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Only HTTP(S) URLs are supported");
  }
  if (url.username || url.password) {
    throw new Error("URLs with credentials are not supported");
  }
  if (!X_HOSTS.has(url.hostname.toLowerCase())) {
    throw new Error("Only x.com and twitter.com URLs are supported");
  }
}

export function parseSocialUrl(input: string): ParsedSocialUrl {
  const parsedInput = socialUrlInputSchema.parse({ url: input }).url;
  const url = new URL(parsedInput);
  assertSafeUrl(url);

  const pathname = url.pathname.replace(/\/+/g, "/");
  const postMatch = pathname.match(/^\/(?:i\/web\/status|([^/]+)\/status)\/(\d+)\/?$/i);
  if (postMatch) {
    const usernameHint = postMatch[1]
      ? canonicalUsername(postMatch[1])
      : null;
    return {
      inputType: "post",
      tweetId: postMatch[2],
      canonicalUrl: `https://x.com/i/status/${postMatch[2]}`,
      usernameHint,
      submittedUrl: parsedInput,
    };
  }

  const segments = pathname.split("/").filter(Boolean);
  if (segments.length !== 1) {
    throw new Error("URL must be an X post URL or public profile URL");
  }
  const username = cleanUsername(segments[0]);
  if (RESERVED_PROFILE_ROUTES.has(username.toLowerCase())) {
    throw new Error("This X route cannot be analyzed as a profile");
  }
  if (!/^[A-Za-z0-9_]{1,15}$/.test(username)) {
    throw new Error("Invalid X username");
  }
  return {
    inputType: "profile",
    username: canonicalUsername(username),
    canonicalUrl: `https://x.com/${canonicalUsername(username)}`,
    submittedUrl: parsedInput,
  };
}

export { MAX_URL_LENGTH };
