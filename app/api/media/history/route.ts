import { NextResponse } from "next/server";
import { listUploadedMediaHistory } from "../../../../lib/repositories/uploaded-media-history.ts";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "public, max-age=15, stale-while-revalidate=30" };

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const rawLimit = Number(url.searchParams.get("limit") ?? "12");
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.trunc(rawLimit))) : 12;
  try {
    return NextResponse.json({ data: await listUploadedMediaHistory(limit) }, { headers });
  } catch {
    return NextResponse.json({ error: "uploaded_media_history_unavailable" }, { status: 503, headers });
  }
}
