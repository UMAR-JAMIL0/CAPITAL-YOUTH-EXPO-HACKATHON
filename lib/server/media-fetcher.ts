import "server-only";

import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { checkServerIdentity } from "node:tls";
import type { IncomingMessage } from "node:http";

export const MAX_MEDIA_BYTES = 12 * 1024 * 1024;
export const MAX_MEDIA_PIXELS = 40_000_000;
const ALLOWED_HOST = "pbs.twimg.com";
const FETCH_TIMEOUT_MS = 12_000;

export type FetchedImage = {
  bytes: Buffer;
  sha256: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  byteLength: number;
  width: number;
  height: number;
};

type Address = { address: string; family: number };
type RawResponse = { statusCode: number; headers: IncomingMessage["headers"]; bytes: Buffer };
type Dependencies = {
  resolveAddresses?: (hostname: string) => Promise<Address[]>;
  requestPinned?: (address: Address, hostname: string, path: string, maxBytes: number) => Promise<RawResponse>;
};

export function isPublicIp(address: string, family: number): boolean {
  if (family === 4) {
    const parts = address.split(".").map(Number);
    if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
    const [a, b, c] = parts;
    return !(
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && c === 0) ||
      (a === 192 && b === 0 && c === 2) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    );
  }

  if (family !== 6) return false;
  const normalized = address.toLowerCase().split("%", 1)[0];
  if (normalized.startsWith("::ffff:")) {
    const mapped = normalized.slice("::ffff:".length);
    return mapped.includes(".") ? isPublicIp(mapped, 4) : false;
  }
  if (!/^[23][0-9a-f]{0,3}:/i.test(normalized)) return false;
  if (normalized.startsWith("2001:db8:") || normalized.startsWith("2001:10:")) return false;
  return true;
}

export function validateNormalizedImageUrl(value: string): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("media_url_invalid"); }
  if (url.protocol !== "https:" || url.hostname.toLowerCase() !== ALLOWED_HOST || url.port || url.username || url.password) {
    throw new Error("media_host_not_allowed");
  }
  return url;
}

function readDimensions(bytes: Buffer, mimeType: FetchedImage["mimeType"]): { width: number; height: number } | null {
  if (mimeType === "image/png") {
    if (bytes.length < 24) return null;
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }

  if (mimeType === "image/webp") {
    if (bytes.length < 30) return null;
    const chunk = bytes.toString("ascii", 12, 16);
    if (chunk === "VP8X") {
      return {
        width: 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16),
        height: 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16),
      };
    }
    if (chunk === "VP8L" && bytes.length >= 25 && bytes[20] === 0x2f) {
      const bits = bytes.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8 " && bytes.length >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    }
    return null;
  }

  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) { offset += 1; continue; }
    const marker = bytes[offset + 1];
    offset += 2;
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) return null;
    const segmentLength = bytes.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) return null;
    const isStartOfFrame = [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker);
    if (isStartOfFrame && segmentLength >= 7) {
      return { height: bytes.readUInt16BE(offset + 3), width: bytes.readUInt16BE(offset + 5) };
    }
    offset += segmentLength;
  }
  return null;
}

function sniffImage(bytes: Buffer): FetchedImage["mimeType"] | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Validate an in-memory upload using the same limits and signature checks as remote post media. */
export function validateImageBytes(bytes: Buffer, declaredContentType?: string | null): FetchedImage {
  if (bytes.length === 0) throw new Error("media_file_empty");
  if (bytes.length > MAX_MEDIA_BYTES) throw new Error("media_file_too_large");
  const mimeType = sniffImage(bytes);
  if (!mimeType || (declaredContentType && declaredContentType.toLowerCase() !== mimeType)) {
    throw new Error("media_mime_type_invalid");
  }
  const dimensions = readDimensions(bytes, mimeType);
  if (!dimensions || dimensions.width <= 0 || dimensions.height <= 0) throw new Error("media_dimensions_unavailable");
  if (dimensions.width * dimensions.height > MAX_MEDIA_PIXELS) throw new Error("media_pixel_limit_exceeded");
  return {
    bytes,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    mimeType,
    byteLength: bytes.length,
    width: dimensions.width,
    height: dimensions.height,
  };
}

function requestPinnedImage(address: Address, hostname: string, path: string, maxBytes: number): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finishError = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const request = httpsRequest({
      hostname: address.address,
      family: address.family,
      port: 443,
      method: "GET",
      path,
      agent: false,
      servername: hostname,
      checkServerIdentity: (_name, certificate) => checkServerIdentity(hostname, certificate),
      headers: { host: hostname, accept: "image/jpeg,image/png,image/webp" },
    }, (response) => {
      const statusCode = response.statusCode ?? 0;
      const lengthHeader = response.headers["content-length"];
      const declaredLength = typeof lengthHeader === "string" ? Number(lengthHeader) : NaN;
      if (statusCode >= 300 && statusCode < 400) {
        response.resume();
        finishError(new Error("media_redirect_not_allowed"));
        return;
      }
      if (statusCode < 200 || statusCode >= 300) {
        response.resume();
        finishError(new Error("media_fetch_failed"));
        return;
      }
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        response.resume();
        finishError(new Error("media_file_too_large"));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer | string) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += buffer.length;
        if (size > maxBytes) {
          response.destroy();
          finishError(new Error("media_file_too_large"));
          return;
        }
        chunks.push(buffer);
      });
      response.on("end", () => {
        if (settled) return;
        settled = true;
        resolve({ statusCode, headers: response.headers, bytes: Buffer.concat(chunks, size) });
      });
      response.on("error", () => finishError(new Error("media_fetch_failed")));
    });
    request.setTimeout(FETCH_TIMEOUT_MS, () => request.destroy(new Error("media_fetch_timeout")));
    request.on("error", () => finishError(new Error("media_fetch_failed")));
    request.end();
  });
}

async function resolvePublicAddresses(hostname: string): Promise<Address[]> {
  const addresses = await lookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((entry) => !isPublicIp(entry.address, entry.family))) throw new Error("media_host_resolved_to_non_public_address");
  return addresses;
}

export async function fetchNormalizedImage(value: string, dependencies: Dependencies = {}): Promise<FetchedImage> {
  const url = validateNormalizedImageUrl(value);
  let addresses: Address[];
  try { addresses = await (dependencies.resolveAddresses ?? resolvePublicAddresses)(url.hostname); }
  catch (error) {
    if (error instanceof Error && error.message === "media_host_resolved_to_non_public_address") throw error;
    throw new Error("media_host_resolution_failed");
  }
  const address = addresses.find((entry) => isPublicIp(entry.address, entry.family));
  if (!address) throw new Error("media_host_resolved_to_non_public_address");

  let response: RawResponse;
  try {
    response = await (dependencies.requestPinned ?? requestPinnedImage)(address, url.hostname, `${url.pathname}${url.search}`, MAX_MEDIA_BYTES);
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (["media_redirect_not_allowed", "media_file_too_large"].includes(code)) throw error as Error;
    if (code === "media_fetch_timeout") throw new Error(code);
    throw new Error("media_fetch_failed");
  }
  const headerType = typeof response.headers["content-type"] === "string" ? response.headers["content-type"].split(";", 1)[0].trim().toLowerCase() : null;
  return validateImageBytes(response.bytes, headerType);
}
