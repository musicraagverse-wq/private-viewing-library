/**
 * Watch-time stream resolution for rows whose stored video URLs expire
 * (AnyDrama/DramaDb play links live ~6h). The client asks our own
 * /api/stream route for a fresh URL at watch time; the server resolves
 * the episodeId from the drama's stored episode_ids map — the client
 * never sends a raw episodeId, so the route can't be used as an open proxy.
 */

export type StreamFormat = "hls" | "mp4";

/** One subtitle language available for this episode (SRT resolved fresh by /api/subtitle). */
export interface SubtitleTrack {
  lang: string;
}

export interface ResolvedStream {
  url: string;
  format: StreamFormat;
  expiresAt: string | null;
  subtitles: SubtitleTrack[];
}

/** Sources whose rows carry episode_ids and resolve via /api/stream. */
export const RESOLVABLE_SOURCES = ["anydrama", "dramadb"] as const;

export function isResolvableSource(source: string | null | undefined): boolean {
  return !!source && (RESOLVABLE_SOURCES as readonly string[]).includes(source);
}

/**
 * VibeShort-mapped rows: stored stream URLs expired (signed keys live ~7h),
 * so the row carries a "vibeshort:{platform}" marker in alt_source plus an
 * episode_ids map whose value is the VibeShort drama id (same for every
 * episode). /api/stream resolves a fresh URL from the VibeShort detail API
 * at watch time. The marker is segment-aware so it can coexist with a
 * "dailymotion:{id}" fallback segment in alt_source.
 */
export const VIBESHORT_PLATFORMS = [
  "reelshort", "cubetv", "stardusttv", "blinkdrama", "melolo", "netshort",
  "dramawave", "moboreels", "flextv", "dramabox", "shortmax", "vibeshort",
  "storyreel", "dramarush", "flickreel", "anyreel", "kalostv", "sixthshort",
] as const;

export function parseVibeShortMarker(
  altSource: string | null | undefined
): string | null {
  if (!altSource) return null;
  const m = altSource.match(/(?:^|\|)vibeshort:([a-z0-9-]+)/);
  if (!m) return null;
  return (VIBESHORT_PLATFORMS as readonly string[]).includes(m[1]) ? m[1] : null;
}

export function isVibeShortMapped(altSource: string | null | undefined): boolean {
  return parseVibeShortMarker(altSource) != null;
}

/**
 * ChartDrama/FindDrama fallback rows (2026-12-19): alt_source carries a
 * "finddrama:{dramaId}" segment and episode_ids maps every episode to that
 * ChartDrama drama id. /api/stream resolves the episode's stream from
 * ChartDrama's episodes API at watch time (some sources return relative
 * proxy paths, resolved against chartdrama.com). Segment-aware, coexists
 * with a "dailymotion:..." last-resort segment.
 */
export function parseFindDramaMarker(
  altSource: string | null | undefined
): string | null {
  if (!altSource) return null;
  const m = altSource.match(/(?:^|\|)finddrama:(\d+)/);
  return m ? m[1] : null;
}

export function isFindDramaMapped(altSource: string | null | undefined): boolean {
  return parseFindDramaMarker(altSource) != null;
}

export class StreamResolveError extends Error {
  code: string;
  retryable: boolean;
  constructor(code: string, retryable: boolean, message?: string) {
    super(message ?? code);
    this.name = "StreamResolveError";
    this.code = code;
    this.retryable = retryable;
  }
}

const MAX_ATTEMPTS = 6;
const BACKOFF_MS = [0, 500, 1000, 2000, 4000, 8000];

/** Fetch a fresh stream URL for one episode, retrying transient failures.
 *  src="finddrama" resolves the ChartDrama backup layer instead of the
 *  primary source (player failover). */
export async function resolveStream(
  dramaId: string,
  episode: number,
  src?: "finddrama"
): Promise<ResolvedStream> {
  let last: StreamResolveError = new StreamResolveError("upstream_unavailable", true);
  let finddramaId: string | null = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, BACKOFF_MS[attempt] ?? 8000));
    }
    try {
      const res = await fetch(
        `/api/stream?drama_id=${encodeURIComponent(dramaId)}&episode=${episode}${src ? `&src=${src}` : ""}`
      );
      const data: any = await res.json().catch(() => null);
      if (
        res.ok &&
        data &&
        typeof data.url === "string" &&
        (data.format === "hls" || data.format === "mp4")
      ) {
        const subtitles = Array.isArray(data.subtitles)
          ? data.subtitles
              .filter((s: any) => s && typeof s.lang === "string" && s.lang)
              .map((s: any) => ({ lang: s.lang }))
          : [];
        return { url: data.url, format: data.format, expiresAt: data.expiresAt ?? null, subtitles };
      }
      if (typeof data?.finddramaId === "string") finddramaId = data.finddramaId;
      const code = typeof data?.error === "string" ? data.error : "upstream_unavailable";
      const retryable = data?.retryable === true;
      last = new StreamResolveError(code, retryable);
      if (!retryable) break; // episode_unavailable / not_resolvable: retrying won't help
    } catch {
      last = new StreamResolveError("upstream_unavailable", true);
    }
  }
  // Server-side resolve failed (ChartDrama's Cloudflare blocks datacenter
  // egress even with a browser UA — 2026-12-23). The viewer's own browser
  // is a residential client ChartDrama accepts, and its API sends CORS
  // headers echoing our origin, so resolve directly from here as the
  // last resort before showing the error card.
  if (finddramaId) {
    const direct = await resolveChartDramaDirect(finddramaId, episode);
    if (direct) return direct;
  }
  throw last;
}

/** Direct browser→ChartDrama episode resolve (see resolveStream). */
async function resolveChartDramaDirect(
  fdDramaId: string,
  episode: number
): Promise<ResolvedStream | null> {
  try {
    const res = await fetch(
      `https://chartdrama.com/api/drama/${encodeURIComponent(fdDramaId)}/episodes`,
      { headers: { Accept: "application/json" } }
    );
    if (!res.ok) return null;
    const data: any = await res.json().catch(() => null);
    const items = Array.isArray(data?.items) ? data.items : [];
    const entry =
      items.find((e: any) => e && Number(e.ep) === episode) ?? items[episode - 1];
    const rawUrl = entry && typeof entry.url === "string" ? entry.url : null;
    if (!rawUrl) return null;
    const url = rawUrl.startsWith("/") ? `https://chartdrama.com${rawUrl}` : rawUrl;
    return {
      url,
      format: url.includes(".m3u8") ? "hls" : "mp4",
      expiresAt: null,
      subtitles: [],
    };
  } catch {
    return null;
  }
}
