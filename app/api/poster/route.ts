import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Poster proxy for hotlink-protected hosts.
 * res.chartdrama.com returns 403 unless the request carries a
 * chartdrama.com Referer (verified 2026-12-19: 206 image/jpeg with it).
 * Allowlisted hosts only — this is not an open proxy.
 */
const ALLOWED: Record<string, string> = {
  "res.chartdrama.com": "https://chartdrama.com/",
};

export async function GET(req: NextRequest) {
  const u = req.nextUrl.searchParams.get("u") ?? "";
  let target: URL;
  try {
    target = new URL(u);
  } catch {
    return NextResponse.json({ error: "bad url" }, { status: 400 });
  }
  const referer = ALLOWED[target.hostname];
  if (!referer || target.protocol !== "https:") {
    return NextResponse.json({ error: "host not allowed" }, { status: 403 });
  }
  try {
    const upstream = await fetch(target.toString(), {
      headers: {
        Referer: referer,
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!upstream.ok || !upstream.body) {
      return NextResponse.json({ error: "upstream failed" }, { status: 404 });
    }
    const ct = upstream.headers.get("content-type") ?? "image/jpeg";
    if (!ct.startsWith("image/")) {
      return NextResponse.json({ error: "not an image" }, { status: 404 });
    }
    return new NextResponse(upstream.body, {
      headers: {
        "Content-Type": ct,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return NextResponse.json({ error: "upstream failed" }, { status: 404 });
  }
}
