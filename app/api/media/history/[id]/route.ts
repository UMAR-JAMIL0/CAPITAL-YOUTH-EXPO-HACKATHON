import { NextResponse } from "next/server";
import { z } from "zod";
import { getUploadedMediaHistoryById } from "../../../../../lib/repositories/uploaded-media-history.ts";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "public, max-age=15, stale-while-revalidate=30" };

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "saved_image_result_not_found" }, { status: 404, headers });
  try {
    const saved = await getUploadedMediaHistoryById(id);
    if (!saved) return NextResponse.json({ error: "saved_image_result_not_found" }, { status: 404, headers });
    return NextResponse.json({
      ...saved.result,
      id: saved.id,
      savedAt: saved.savedAt,
      sharedCacheHit: true,
      historySaved: true,
    }, { headers });
  } catch {
    return NextResponse.json({ error: "uploaded_media_history_unavailable" }, { status: 503, headers });
  }
}
