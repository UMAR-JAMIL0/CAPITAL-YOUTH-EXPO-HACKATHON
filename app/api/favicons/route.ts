import { NextResponse } from "next/server";
import { Buffer } from "node:buffer";
import { fetchFavicon, normalizePublicHostname } from "../../../lib/server/favicon-proxy.ts";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const hostname = normalizePublicHostname(new URL(request.url).searchParams.get("domain"));
  if (!hostname) return NextResponse.json({ error: "invalid_domain" }, { status: 400 });
  try {
    const icon = await fetchFavicon(hostname);
    return new Response(Buffer.from(icon.body), {
      headers: {
        "Content-Type": icon.contentType,
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch {
    return NextResponse.json({ error: "favicon_unavailable" }, { status: 502, headers: { "Cache-Control": "public, max-age=300" } });
  }
}
