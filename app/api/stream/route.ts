import { NextRequest, NextResponse } from "next/server";
import { getDrama } from "@/lib/db";
import { parseEpisodeIds } from "@/lib/types";
import { isResolvableSource, parseVibeShortMarker, parseFindDramaMarker } from "@/lib/stream";

export const dynamic = "force-dynamic";

const PLAY_API = "https://api.any-drama.com/api/play";
const VIBESHORT_API = "https://vibeshort.org/api";
const CHARTDRAMA_API = "https://chartdrama.com/api";
const UPSTREAM_TIMEOUT_MS = 8000;
// ChartDrama's Cloudflare now 403s the default fetch/curl user-agent
// (verified 2026-12-23: no-UA 403, browser UA 200) — every upstream
// resolve must present as a browser or playback dies with 504s.
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function ok(url: string, format: "hls" | "mp4", expiresAt: string | null = null, subtitles: { lang: string }[] = []) {
  const out = NextResponse.json({ url, format, expiresAt, subtitles });
  out.headers.set("Cache-Control", "no-store");
  return out;
}

/**
 * Resolve one episode from ChartDrama's episodes API. The ChartDrama drama
 * id comes only from the row's stored finddrama:{id} marker. Some sources
 * return relative proxy paths (e.g. /api/finddrama-hls/…) — resolve them
 * against chartdrama.com. Returns null when ChartDrama can't serve it.
 */
async function resolveFindDrama(fdDramaId: string, episode: number): Promise<NextResponse | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    try {
      const res = await fetch(`${CHARTDRAMA_API}/drama/${fdDramaId}/episodes`, {
        signal: controller.signal,
        headers: { Accept: "application/json", "User-Agent": BROWSER_UA, Referer: "https://chartdrama.com/" },
      });
      if (res.status === 404) return null;
      if (!res.ok) continue;
      const data: any = await res.json().catch(() => null);
      const items = Array.isArray(data?.items) ? data.items : [];
      const entry =
        items.find((e: any) => e && Number(e.ep) === episode) ?? items[episode - 1];
      const rawUrl = entry && typeof entry.url === "string" ? entry.url : null;
      if (!rawUrl) return null;
      const url = rawUrl.startsWith("/") ? `https://chartdrama.com${rawUrl}` : rawUrl;
      return ok(url, url.includes(".m3u8") ? "hls" : "mp4");
    } catch {
      // fall through to retry
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

/**
 * Resolve a fresh stream URL at watch time.
 * GET /api/stream?drama_id=<id>&episode=<n>[&src=finddrama]
 *
 * Open-proxy guard: episode identifiers come ONLY from the drama's stored
 * episode_ids map / alt_source markers — the client sends drama_id +
 * episode number, never a raw upstream id.
 *
 * src=finddrama forces the ChartDrama backup layer (player failover when
 * a primary stream dies). Without it, primary resolution runs first and
 * ChartDrama is tried server-side only when the primary fails.
 */
export async function GET(req: NextRequest) {
  const dramaId = req.nextUrl.searchParams.get("drama_id");
  const epRaw = req.nextUrl.searchParams.get("episode");
  const episode = epRaw ? parseInt(epRaw, 10) : NaN;
  const wantFindDrama = req.nextUrl.searchParams.get("src") === "finddrama";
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

  const fdDramaId = parseFindDramaMarker(drama.alt_source);
  const episodeIds = parseEpisodeIds(drama.episode_ids);
  const maxEp = Math.max(drama.episode_count ?? 0, Object.keys(episodeIds).length);

  if (wantFindDrama) {
    if (!fdDramaId || (maxEp > 0 && episode > maxEp)) {
      return NextResponse.json({ error: "not_resolvable" }, { status: 404 });
    }
    const fd = await resolveFindDrama(fdDramaId, episode);
    return (
      fd ??
      NextResponse.json({ error: "upstream_unavailable", retryable: true, finddramaId: fdDramaId }, { status: 504 })
    );
  }

  const episodeId = episodeIds[String(episode)];
  if (!episodeId) {
    // No stored episode map: a ChartDrama-primary row without a map can
    // still resolve via its marker (bounded by the stored episode count).
    if (fdDramaId && (maxEp === 0 || episode <= maxEp)) {
      const fd = await resolveFindDrama(fdDramaId, episode);
      if (fd) return fd;
    }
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
          { signal: controller.signal, headers: { Accept: "application/json", "User-Agent": BROWSER_UA } }
        );
        if (res.status === 404) {
          // Primary gone upstream — exactly when the ChartDrama backup
          // layer matters. Try it before declaring the episode unavailable.
          if (fdDramaId) {
            const fd = await resolveFindDrama(fdDramaId, episode);
            if (fd) return fd;
          }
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
          if (fdDramaId) {
            const fd = await resolveFindDrama(fdDramaId, episode);
            if (fd) return fd;
          }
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
        return ok(url, "hls");
      } catch {
        // fall through to retry / fallback
      } finally {
        clearTimeout(timer);
      }
    }
    // Primary (VibeShort) failed — ChartDrama backup layer, when attached.
    if (fdDramaId) {
      const fd = await resolveFindDrama(fdDramaId, episode);
      if (fd) return fd;
    }
    return NextResponse.json(
      { error: "upstream_unavailable", retryable: true, finddramaId: fdDramaId },
      { status: 504 }
    );
  }

  // ChartDrama-primary rows (recovered/new titles): marker + episode map.
  if (fdDramaId && !isResolvableSource(drama.source)) {
    const fd = await resolveFindDrama(fdDramaId, episode);
    return (
      fd ??
      NextResponse.json({ error: "upstream_unavailable", retryable: true, finddramaId: fdDramaId }, { status: 504 })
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
      headers: { Accept: "application/json", "User-Agent": BROWSER_UA },
    });
    if (res.status === 404) {
      // Primary gone upstream — try the ChartDrama backup layer first.
      if (fdDramaId) {
        const fd = await resolveFindDrama(fdDramaId, episode);
        if (fd) return fd;
      }
      return NextResponse.json(
        { error: "episode_unavailable", retryable: false },
        { status: 404 }
      );
    }
    if (!res.ok) throw new Error("upstream");
    const data: any = await res.json().catch(() => null);
    const url = data && typeof data.url === "string" ? data.url : null;
    const format =
      data && (data.format === "hls" || data.format === "mp4") ? data.format : null;
    if (!url || !format) throw new Error("upstream");
    // Subtitle tracks for this episode (lang codes only — the SRT itself is
    // resolved fresh per language by /api/subtitle, so an expired subtitle
    // URL can never leak into the player).
    const subtitles = Array.isArray(data?.subtitles)
      ? data.subtitles
          .filter((s: any) => s && typeof s.lang === "string" && s.lang)
          .map((s: any) => ({ lang: s.lang }))
      : [];
    return ok(url, format, data.expiresAt ?? null, subtitles);
  } catch {
    // Primary (AnyDrama/DramaDb) failed — ChartDrama backup layer.
    if (fdDramaId) {
      const fd = await resolveFindDrama(fdDramaId, episode);
      if (fd) return fd;
    }
    return NextResponse.json(
      { error: "upstream_unavailable", retryable: true, finddramaId: fdDramaId },
      { status: 504 }
    );
  } finally {
    clearTimeout(timer);
  }
}
