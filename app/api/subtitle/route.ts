import { NextRequest, NextResponse } from "next/server";
import { getDrama } from "@/lib/db";
import { parseEpisodeIds } from "@/lib/types";
import { isResolvableSource } from "@/lib/stream";

export const dynamic = "force-dynamic";

const PLAY_API = "https://api.any-drama.com/api/play";
const UPSTREAM_TIMEOUT_MS = 8000;

/**
 * Serve one episode's subtitles as WebVTT for the player's <track>.
 * GET /api/subtitle?drama_id=<id>&episode=<n>&lang=<code>
 *
 * The SRT itself is resolved fresh from the play API on every call, so a
 * time-signed subtitle URL can never go stale in the player. The client
 * never sends a raw URL — the episodeId comes only from the drama's stored
 * episode_ids map, so this route can't be used as an open proxy.
 * Only the requested language is served; the language list for the episode
 * comes from /api/stream.
 */
export async function GET(req: NextRequest) {
  const dramaId = req.nextUrl.searchParams.get("drama_id");
  const epRaw = req.nextUrl.searchParams.get("episode");
  const lang = req.nextUrl.searchParams.get("lang");
  const episode = epRaw ? parseInt(epRaw, 10) : NaN;
  if (!dramaId || !Number.isFinite(episode) || episode < 1 || !lang) {
    return new NextResponse("drama_id, episode and lang required", { status: 400 });
  }

  let drama;
  try {
    drama = await getDrama(dramaId);
  } catch {
    return new NextResponse("db unavailable", { status: 503 });
  }
  if (!drama || !isResolvableSource(drama.source)) {
    return new NextResponse("not_resolvable", { status: 404 });
  }
  const episodeId = parseEpisodeIds(drama.episode_ids)[String(episode)];
  if (!episodeId) {
    return new NextResponse("not_resolvable", { status: 404 });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const res = await fetch(`${PLAY_API}/${episodeId}`, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      return new NextResponse("upstream_unavailable", { status: 502 });
    }
    const data: any = await res.json().catch(() => null);
    const subs = Array.isArray(data?.subtitles) ? data.subtitles : [];
    const track = subs.find(
      (s: any) => s && typeof s.lang === "string" && s.lang === lang && typeof s.url === "string"
    );
    if (!track) {
      return new NextResponse("subtitle_unavailable", { status: 404 });
    }
    const srtRes = await fetch(track.url, { signal: controller.signal });
    if (!srtRes.ok) {
      return new NextResponse("subtitle_unavailable", { status: 502 });
    }
    const srt = await srtRes.text();
    const vtt = srtToVtt(srt);
    if (!vtt) {
      return new NextResponse("subtitle_unavailable", { status: 502 });
    }
    return new NextResponse(vtt, {
      headers: {
        "Content-Type": "text/vtt; charset=utf-8",
        // Subtitle content for an episode+lang is stable; the URL is
        // re-resolved fresh on every call anyway.
        "Cache-Control": "public, max-age=3600",
      },
    });
  } catch {
    return new NextResponse("upstream_unavailable", { status: 504 });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Convert SubRip (.srt) to WebVTT. Drops the sequence numbers, converts
 * the comma millisecond separator to a dot, and keeps the cue text as-is.
 * Returns null when no valid cues survive (empty/garbled file).
 */
function srtToVtt(srt: string): string | null {
  const text = srt.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const blocks = text.split(/\n\n+/);
  const cues: string[] = [];
  for (const block of blocks) {
    const lines = block.split("\n").filter((l) => l.trim() !== "");
    if (lines.length === 0) continue;
    let i = 0;
    if (/^\d+$/.test(lines[0].trim())) i = 1; // sequence number
    if (i >= lines.length) continue;
    const ts = lines[i].replace(/,/g, ".");
    if (!/^\d{2}:\d{2}:\d{2}\.\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}\.\d{3}/.test(ts)) continue;
    const cueText = lines.slice(i + 1).join("\n").trim();
    if (!cueText) continue;
    cues.push(`${ts}\n${cueText}`);
  }
  if (cues.length === 0) return null;
  return "WEBVTT\n\n" + cues.join("\n\n") + "\n";
}
