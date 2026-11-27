import { NextResponse } from "next/server";
import { getServerEnv } from "../../../lib/server/env";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const env = getServerEnv();
    const optionalMissing = [
      !env.MAKEREND_BASE_URL || !env.MAKEREND_API_KEY ? "makerend" : null,
      !env.IMAGE_SEARCH_BASE_URL || !env.IMAGE_SEARCH_API_KEY ? "image_search" : null,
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

