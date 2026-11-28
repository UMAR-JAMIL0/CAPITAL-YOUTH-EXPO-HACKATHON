import { NextResponse } from "next/server";
import { z } from "zod";
import { getReportDetailsForSession } from "../../../../lib/repositories/reports.ts";
import {
  readSessionIdFromCookieHeader,
} from "../../../../lib/server/session.ts";
import { getFreshSourceCache } from "../../../../lib/repositories/source-cache.ts";

export const dynamic = "force-dynamic";

const uuidSchema = z.string().uuid();

type RouteContext = { params: Promise<{ reportId: string }> };

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  const sessionId = readSessionIdFromCookieHeader(request.headers.get("cookie"));
  if (!sessionId) return NextResponse.json({ error: "report_not_found" }, { status: 404 });

  const { reportId } = await context.params;
  if (!uuidSchema.safeParse(reportId).success) {
    return NextResponse.json({ error: "report_not_found" }, { status: 404 });
  }

  try {
    const report = await getReportDetailsForSession(reportId, sessionId);
    if (!report) return NextResponse.json({ error: "report_not_found" }, { status: 404 });

    let media: Array<{
      mediaIndex: number;
      mediaKey: string | null;
      type: "photo" | "video" | "animated_gif" | "unknown";
      url: string | null;
      previewImageUrl: string | null;
      width: number | null;
      height: number | null;
      altText: string | null;
    }> = [];
    let postText: string | null = null;
    if (report.inputType === "post" && typeof report.sourceMeta.cacheKey === "string") {
      try {
        const cached = await getFreshSourceCache(report.sourceMeta.cacheKey);
        if (cached && "post" in cached.normalizedResult) {
          postText = cached.normalizedResult.post.text;
          media = cached.normalizedResult.post.media.map((item, mediaIndex) => ({ mediaIndex, ...item }));
        }
      } catch {
        media = [];
      }
    }

    const response = {
      id: report.id,
      inputUrl: report.inputUrl,
      canonicalUrl: report.canonicalUrl,
      inputType: report.inputType,
      status: report.status,
      overallStatus: report.overallStatus,
      sourceProvider: report.sourceProvider,
      contractVersion: report.contractVersion,
      sourceMeta: report.sourceMeta,
      coverage: report.coverage,
      creditsUsed: report.creditsUsed,
      rateLimit: report.rateLimit,
      createdAt: report.createdAt,
      completedAt: report.completedAt,
      analysisResults: report.analysisResults,
      accounts: report.accounts,
      evidenceItems: report.evidenceItems,
      events: report.events,
      media,
      postText,
    };
    return NextResponse.json(response);
  } catch {
    return NextResponse.json({ error: "report_read_failed" }, { status: 500 });
  }
}
