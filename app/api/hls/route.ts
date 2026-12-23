import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * HLS proxy fallback for stream CDNs that send no CORS headers
 * (e.g. DramaWave's Aliyun OSS, verified 2026-12-23: manifest 200 but no
 * Access-Control-Allow-Origin, so hls.js in the browser is blocked).
 * The player only routes through here after direct playback fails fatally.
 *
 * Guard: authenticated route (middleware), https only, no private/loopback
 * hosts, media extensions only — not a general-purpose proxy.
 */
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MEDIA_EXT = /\.(m3u8|ts|aac|mp4|m4s|mp3|vtt|srt|key)(\?|$)/i;

function allowed(u: URL): boolean {
  if (u.protocol !== "https:") return false;
  const host = u.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
    host.includes(":")
  ) {
    return false;
  }
  return MEDIA_EXT.test(u.pathname + u.search);
}

function proxied(url: string): string {
  return `/api/hls?u=${encodeURIComponent(url)}`;
}

/** Rewrite every URI in a manifest (variant playlists, segments, keys,
 *  audio/subtitle renditions) to come back through this proxy. */
function rewriteManifest(text: string, base: URL): string {
  return text
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith("#")) {
        return line.replace(/URI="([^"]+)"/g, (_m, uri) => {
          try {
            return `URI="${proxied(new URL(uri, base).toString())}"`;
          } catch {
            return _m;
          }
        });
      }
      try {
        return proxied(new URL(trimmed, base).toString());
      } catch {
        return line;
      }
    })
    .join("\n");
}

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("u");
  if (!raw) return NextResponse.json({ error: "u required" }, { status: 400 });
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return NextResponse.json({ error: "bad url" }, { status: 400 });
  }
  if (!allowed(target)) {
    return NextResponse.json({ error: "not allowed" }, { status: 403 });
  }

  const range = req.headers.get("range");
  let upstream: Response;
  try {
    upstream = await fetch(target.toString(), {
      headers: {
        "User-Agent": BROWSER_UA,
        ...(range ? { Range: range } : {}),
      },
      redirect: "follow",
    });
  } catch {
    return NextResponse.json({ error: "upstream_unavailable" }, { status: 504 });
  }
  if (!upstream.ok && upstream.status !== 206) {
    return NextResponse.json(
      { error: "upstream_unavailable" },
      { status: upstream.status === 404 ? 404 : 504 }
    );
  }

  const isManifest =
    target.pathname.toLowerCase().endsWith(".m3u8") ||
    (upstream.headers.get("content-type") ?? "").includes("mpegurl");
  if (isManifest) {
    const text = await upstream.text();
    if (!text.includes("#EXTM3U")) {
      return NextResponse.json({ error: "not a manifest" }, { status: 502 });
    }
    return new NextResponse(rewriteManifest(text, new URL(upstream.url)), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.apple.mpegurl",
        "Cache-Control": "no-store",
      },
    });
  }

  const headers = new Headers();
  for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
    const v = upstream.headers.get(h);
    if (v) headers.set(h, v);
  }
  headers.set("Cache-Control", "private, max-age=3600");
  return new NextResponse(upstream.body, { status: upstream.status, headers });
}
