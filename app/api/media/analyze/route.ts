import { NextResponse } from "next/server";
import { runUploadedMediaAssessment } from "../../../../lib/analysis/media/run-uploaded-media-assessment.ts";
import { MAX_MEDIA_BYTES, validateImageBytes } from "../../../../lib/server/media-fetcher.ts";
import { readSessionIdFromCookieHeader, resolveAnalysisSession } from "../../../../lib/server/session.ts";
import { getUploadedMediaHistoryByHash, saveUploadedMediaHistory } from "../../../../lib/repositories/uploaded-media-history.ts";

export const dynamic = "force-dynamic";
const MAX_MULTIPART_BYTES = MAX_MEDIA_BYTES + 64 * 1024;

function addSessionCookie(response: NextResponse, cookie: ReturnType<typeof resolveAnalysisSession>["cookie"]): NextResponse {
  if (!cookie) return response;
  const { name, value, options } = cookie;
  response.headers.append("Set-Cookie", [
    `${name}=${value}`,
    "HttpOnly",
    `SameSite=${options.sameSite}`,
    `Path=${options.path}`,
    `Max-Age=${options.maxAge}`,
    ...(options.secure ? ["Secure"] : []),
  ].join("; "));
  return response;
}

async function readLimitedBody(request: Request, maxBytes: number): Promise<Blob> {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("invalid_multipart_body");
  const chunks: ArrayBuffer[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error("media_file_too_large");
      }
      const copy = new ArrayBuffer(value.byteLength);
      new Uint8Array(copy).set(value);
      chunks.push(copy);
    }
  } finally {
    reader.releaseLock();
  }
  return new Blob(chunks);
}

export async function POST(request: Request): Promise<Response> {
  const session = resolveAnalysisSession(readSessionIdFromCookieHeader(request.headers.get("cookie")));

  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "same_origin_required" }, { status: 403 });
  }
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data")) {
    return NextResponse.json({ error: "multipart_image_required" }, { status: 415 });
  }
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_MULTIPART_BYTES) {
    return NextResponse.json({ error: "media_file_too_large" }, { status: 413 });
  }

  let form: FormData;
  try {
    const body = await readLimitedBody(request, MAX_MULTIPART_BYTES);
    form = await new Request(request.url, {
      method: "POST",
      headers: { "content-type": request.headers.get("content-type")! },
      body,
    }).formData();
  } catch (error) {
    const code = error instanceof Error ? error.message : "invalid_multipart_body";
    const safe = code === "media_file_too_large" ? code : "invalid_multipart_body";
    return NextResponse.json({ error: safe }, { status: safe === "media_file_too_large" ? 413 : 400 });
  }
  const images = form.getAll("image");
  if (images.length !== 1 || typeof images[0] === "string" || !(images[0] instanceof File)) {
    return NextResponse.json({ error: "one_image_required" }, { status: 400 });
  }
  const file = images[0];
  if (file.size > MAX_MEDIA_BYTES) return NextResponse.json({ error: "media_file_too_large" }, { status: 413 });
  if (file.type && !["image/jpeg", "image/png", "image/webp"].includes(file.type.toLowerCase())) {
    return NextResponse.json({ error: "media_mime_type_invalid" }, { status: 415 });
  }

  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const image = validateImageBytes(bytes, file.type || null);
    const cached = await getUploadedMediaHistoryByHash(image.sha256);
    if (cached) {
      const response = NextResponse.json({
        ...cached.result,
        id: cached.id,
        savedAt: cached.savedAt,
        sharedCacheHit: true,
        historySaved: true,
      }, { headers: { "Cache-Control": "no-store" } });
      return addSessionCookie(response, session.cookie);
    }
    const result = await runUploadedMediaAssessment(image);
    let saved: Awaited<ReturnType<typeof saveUploadedMediaHistory>> | null = null;
    try {
      saved = await saveUploadedMediaHistory(result);
    } catch {
      // Keep the paid analysis visible if persistence fails; the response says it was not saved.
    }
    const response = NextResponse.json({
      ...result,
      id: saved?.id ?? null,
      savedAt: saved?.savedAt ?? null,
      sharedCacheHit: false,
      historySaved: Boolean(saved),
    }, { headers: { "Cache-Control": "no-store" } });
    return addSessionCookie(response, session.cookie);
  } catch (error) {
    const code = error instanceof Error ? error.message : "media_analysis_failed";
    const allowed = ["media_file_empty", "media_file_too_large", "media_mime_type_invalid", "media_dimensions_unavailable", "media_pixel_limit_exceeded"];
    const safe = allowed.includes(code) ? code : "media_analysis_failed";
    const status = safe === "media_file_too_large" ? 413 : safe === "media_analysis_failed" ? 500 : 400;
    return NextResponse.json({ error: safe }, { status });
  }
}
