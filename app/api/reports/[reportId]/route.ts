import { NextResponse } from "next/server";
import { z } from "zod";
import { getReportDetailsForSession } from "../../../../lib/repositories/reports.ts";
import {
  readSessionIdFromCookieHeader,
} from "../../../../lib/server/session.ts";

export const dynamic = "force-dynamic";

const uuidSchema = z.string().uuid();

type RouteContext = { params: Promise<{ reportId: string }> | { reportId: string } };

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
    };
    return NextResponse.json(response);
  } catch {
    return NextResponse.json({ error: "report_read_failed" }, { status: 500 });
  }
}
