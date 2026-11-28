import "server-only";

const MAX_ICON_BYTES = 128 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/x-icon",
  "image/vnd.microsoft.icon",
]);
const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home", ".test", ".invalid"];

export function normalizePublicHostname(input: string | null): string | null {
  if (!input || input.length > 253 || input !== input.trim() || !/^[a-z0-9.-]+$/i.test(input)) return null;
  let hostname: string;
  try {
    hostname = new URL("https://" + input).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return null;
  }
  if (!hostname.includes(".") || hostname === "localhost" || BLOCKED_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) return null;
  if (/^\d+(?:\.\d+){3}$/.test(hostname) || /^\d+$/.test(hostname)) return null;
  if (hostname.split(".").some((label) => !label || label.length > 63 || label.startsWith("-") || label.endsWith("-"))) return null;
  return hostname;
}

async function readBoundedBody(response: Response): Promise<Uint8Array> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_ICON_BYTES) throw new Error("favicon_too_large");
  if (!response.body) throw new Error("favicon_empty");

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_ICON_BYTES) {
        await reader.cancel();
        throw new Error("favicon_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!length) throw new Error("favicon_empty");
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

export async function fetchFavicon(
  hostname: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ body: Uint8Array; contentType: string }> {
  const upstream = new URL("https://www.google.com/s2/favicons");
  upstream.searchParams.set("domain", hostname);
  upstream.searchParams.set("sz", "64");
  const response = await fetchImpl(upstream, {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(4000),
    headers: { Accept: "image/png,image/x-icon,image/webp,image/jpeg" },
  });
  if (!response.ok) throw new Error("favicon_upstream_failed");
  const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.has(contentType)) throw new Error("favicon_content_type_invalid");
  return { body: await readBoundedBody(response), contentType };
}
