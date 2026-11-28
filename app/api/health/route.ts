import { NextResponse } from "next/server";
import { getServerEnv } from "../../../lib/server/env";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const env = getServerEnv();
    const optionalMissing = [
      !env.SERPAPI_API_KEY ? "serpapi" : null,
      !env.SIGHTENGINE_API_USER || !env.SIGHTENGINE_API_SECRET ? "sightengine" : null,
    ].filter((value): value is string => value !== null);

    return NextResponse.json({
      status: optionalMissing.length === 0 ? "ok" : "degraded",
      contractVersion: 1,
      source: "scrapebadger",
      paidCallsMade: 0,
      optionalProvidersMissing: optionalMissing,
    });
  } catch (error) {
    return NextResponse.json(
      {
        status: "degraded",
        code: "invalid_environment",
        message: error instanceof Error ? error.message : "Invalid environment configuration",
      },
      { status: 503 },
    );
  }
}

