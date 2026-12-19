import { NextRequest, NextResponse } from "next/server";
import { getDrama } from "@/lib/db";
import { parseEpisodeIds } from "@/lib/types";
import { isResolvableSource, parseVibeShortMarker, parseFindDramaMarker } from "@/lib/stream";

export const dynamic = "force-dynamic";

const PLAY_API = "https://api.any-drama.com/api/play";
const VIBESHORT_API = "https://vibeshort.org/api";
const CHARTDRAMA_API = "https://chartdrama.com/api";
const UPSTREAM_TIMEOUT_MS = 8000;

/**
 * Resolve a fresh stream URL at watch time.
 * GET /api/stream?drama_id=<id>&episode=<n>
 *
 * Open-proxy guard: the episodeId comes ONLY from the drama's stored
 * episode_ids map — the client sends drama_id + episode number, never a
 * raw episodeId, so only stored episodeIds can ever be resolved.
 */
export async function GET(req: NextRequest) {
  const dramaId = req.nextUrl.searchParams.get("drama_id");
  const epRaw = req.nextUrl.searchParams.get("episode");
  const episode = epRaw ? parseInt(epRaw, 10) : NaN;
  if (!dramaId || !Number.isFinite(episode) || episode < 1) {
    return NextResponse.json({ error: "drama_id and episode required" }, { status: 400 });
  }

  let drama;
  try {
    drama = await getDrama(dramaId);
  } catch {
    return NextResponse.json({ error: "db unavailable" }, { status: 503 });
  }
  if (!drama) {
    return NextResponse.json({ error: "not_resolvable" }, { status: 404 });
  }
  const episodeId = parseEpisodeIds(drama.episode_ids)[String(episode)];
  if (!episodeId) {
    return NextResponse.json({ error: "not_resolvable" }, { status: 404 });
  }

  // VibeShort-mapped rows: episodeId is the VibeShort drama id; resolve a
  // fresh stream from the detail API. The detail API wraps streams in a
  // proxy URL — return the inner CDN URL directly (the proxy is slow and
  // flaky; the signed inner URL plays fine and is re-minted per resolve).
  const vsPlatform = parseVibeShortMarker(drama.alt_source);
  if (vsPlatform) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
      try {
        const res = await fetch(
          `${VIBESHORT_API}/${vsPlatform}/detail/${episodeId}?lang=en`,
          { signal: controller.signal, headers: { Accept: "application/json" } }
        );
        if (res.status === 404) {
          return NextResponse.json(
            { error: "episode_unavailable", retryable: false },
            { status: 404 }
          );
        }
        if (!res.ok) continue;
        const data: any = await res.json().catch(() => null);
        const eps = Array.isArray(data?.data?.episodes) ? data.data.episodes : [];
        const epEntry =
          eps.find((e: any) => e && Number(e.ep) === episode) ?? eps[episode - 1];
        const rawUrl =
          epEntry && typeof epEntry.url === "string" ? epEntry.url : null;
        if (!rawUrl) {
          return NextResponse.json(
            { error: "episode_unavailable", retryable: false },
            { status: 404 }
          );
        }
        let url = rawUrl;
        const innerAt = rawUrl.indexOf("url=");
        if (innerAt >= 0) {
          try {
            url = decodeURIComponent(rawUrl.slice(innerAt + 4));
          } catch {}
        }
        const out = NextResponse.json({
          url,
          format: "hls",
          expiresAt: null,
          subtitles: [],
        });
        out.headers.set("Cache-Control", "no-store");
        return out;
      } catch {
        // fall through to retry / 504
      } finally {
        clearTimeout(timer);
      }
    }
    return NextResponse.json(
      { error: "upstream_unavailable", retryable: true },
      { status: 504 }
    );
  }

  // ChartDrama/FindDrama fallback rows: episodeId is the ChartDrama drama
  // id; fetch its episode list and return this episode's stream. Some
  // sources return relative proxy paths (e.g. /api/finddrama-hls/…) —
  // resolve them against chartdrama.com.
  const fdDramaId = parseFindDramaMarker(drama.alt_source);
  if (fdDramaId) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
      try {
        const res = await fetch(`${CHARTDRAMA_API}/drama/${fdDramaId}/episodes`, {
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        if (res.status === 404) {
          return NextResponse.json(
            { error: "episode_unavailable", retryable: false },
            { status: 404 }
          );
        }
        if (!res.ok) continue;
        const data: any = await res.json().catch(() => null);
        const items = Array.isArray(data?.items) ? data.items : [];
        const entry =
          items.find((e: any) => e && Number(e.ep) === episode) ?? items[episode - 1];
        const rawUrl = entry && typeof entry.url === "string" ? entry.url : null;
        if (!rawUrl) {
          return NextResponse.json(
            { error: "episode_unavailable", retryable: false },
            { status: 404 }
          );
        }
        const url = rawUrl.startsWith("/") ? `https://chartdrama.com${rawUrl}` : rawUrl;
        const out = NextResponse.json({
          url,
          format: url.includes(".m3u8") ? "hls" : "mp4",
          expiresAt: null,
          subtitles: [],
        });
        out.headers.set("Cache-Control", "no-store");
        return out;
      } catch {
        // fall through to retry / 504
      } finally {
        clearTimeout(timer);
      }
    }
    return NextResponse.json(
      { error: "upstream_unavailable", retryable: true },
      { status: 504 }
    );
  }

  if (!isResolvableSource(drama.source)) {
    return NextResponse.json({ error: "not_resolvable" }, { status: 404 });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const res = await fetch(`${PLAY_API}/${episodeId}`, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (res.status === 404) {
      return NextResponse.json(
        { error: "episode_unavailable", retryable: false },
        { status: 404 }
      );
    }
    if (!res.ok) {
      return NextResponse.json(
        { error: "upstream_unavailable", retryable: true },
        { status: 502 }
      );
    }
    const data: any = await res.json().catch(() => null);
    const url = data && typeof data.url === "string" ? data.url : null;
    const format =
      data && (data.format === "hls" || data.format === "mp4") ? data.format : null;
    if (!url || !format) {
      return NextResponse.json(
        { error: "upstream_unavailable", retryable: true },
        { status: 502 }
      );
    }
    // Subtitle tracks for this episode (lang codes only — the SRT itself is
    // resolved fresh per language by /api/subtitle, so an expired subtitle
    // URL can never leak into the player).
    const subtitles = Array.isArray(data?.subtitles)
      ? data.subtitles
          .filter((s: any) => s && typeof s.lang === "string" && s.lang)
          .map((s: any) => ({ lang: s.lang }))
      : [];
    const out = NextResponse.json({ url, format, expiresAt: data.expiresAt ?? null, subtitles });
    out.headers.set("Cache-Control", "no-store");
    return out;
  } catch {
    return NextResponse.json(
      { error: "upstream_unavailable", retryable: true },
      { status: 504 }
    );
  } finally {
    clearTimeout(timer);
  }
}
