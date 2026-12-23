import { neon } from "@neondatabase/serverless";
import { unstable_cache } from "next/cache";
import { cookies } from "next/headers";
import { cache } from "react";
import type { DramaRow, WatchProgress } from "./types";
import { resolveTag, rawLabelsFor } from "./tag-mapping";

const sql = neon(process.env.DATABASE_URL!);

/** True when the user turned on "Hide Dailymotion" (cookie sd_hide_dm=1).
 *  The toggle is off by default; turning it on hides every drama whose
 *  only video is a Dailymotion redirect, turning it off shows all again. */
export function hideDailymotion(): boolean {
  try {
    return cookies().get("sd_hide_dm")?.value === "1";
  } catch {
    return false;
  }
}

/** SQL fragment excluding Dailymotion-only dramas (rows whose only playback
 *  path is the Dailymotion fallback in alt_source). Rows upgraded to direct
 *  watch-time streams (has_videos = 1, 'vibeshort:' marker segment) play
 *  directly and must stay visible. */
const NO_DM = `(alt_source IS NULL OR alt_source NOT LIKE '%dailymotion:%' OR has_videos = 1)`;

/** Working-thumbnail condition for home-facing queries (chartdrama posters load via /api/poster proxy). */
const THUMB_OK = `(poster_url IS NOT NULL AND poster_url != '')`;
const THUMB_OK_D = `(d.poster_url IS NOT NULL AND d.poster_url != '')`;

/** Cache for heavy taxonomy aggregations — recomputed at most once an hour. */
function cached<T>(key: string, fn: () => Promise<T>): () => Promise<T> {
  // v6: Explore counts are watchable-only; tag/platform pages playable-first (2026-12-23).
  return unstable_cache(fn, ["db-v6", key], { revalidate: 3600, tags: [`db:${key}`] });
}

/** Slim column list for tile/card listings — never fetch episode_urls/synopsis/cast_data per tile. */
const CARD_COLS = "id, title, poster_url, platform, episode_count, has_videos, alt_source, has_subtitles, imdb_wr";

/** Build WHERE clause with $n placeholders for Postgres. */
function buildWhere(
  q: string,
  source: string,
  platform: string,
  onlyWithVideos: boolean,
  params: (string | number)[],
  epRange?: "" | "short" | "medium" | "long",
  hideDm = false
): string {
  const where: string[] = ["COALESCE(is_duplicate,0) = 0"];
  if (hideDm) where.push(NO_DM);
  if (q) {
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, q);
    where.push(
      `(title ILIKE $${params.length - 3} OR synopsis ILIKE $${params.length - 2} OR cast_data ILIKE $${params.length - 1} OR similarity(title, $${params.length}) > 0.25)`
    );
  }
  if (source) {
    params.push(source);
    where.push(`source = $${params.length}`);
  }
  if (platform) {
    params.push(platform);
    where.push(`platform = $${params.length}`);
  }
  if (onlyWithVideos) {
    where.push("has_videos = 1");
  }
  // Binge-length buckets by episode count (short dramas run ~1-3 min/ep)
  if (epRange === "short") where.push("episode_count IS NOT NULL AND episode_count < 40");
  else if (epRange === "medium") where.push("episode_count >= 40 AND episode_count <= 80");
  else if (epRange === "long") where.push("episode_count > 80");
  return where.join(" AND ");
}

export async function pingDb(): Promise<void> {
  await sql`SELECT 1`;
}

export async function countDramas(
  q: string,
  source: string,
  platform: string,
  epRange?: "" | "short" | "medium" | "long",
  hideDm = false
): Promise<number> {
  return cached(`count:${q}|${source}|${platform}|${epRange ?? ""}|${hideDm ? 1 : 0}`, async (): Promise<number> => {
  const params: (string | number)[] = [];
  const where = buildWhere(q, source, platform, false, params, epRange, hideDm);
  const rows = await sql.query(`SELECT COUNT(*) AS c FROM dramas WHERE ${where}`, params);
  return Number((rows as { c: string }[])[0]?.c ?? 0);
  })();
}

export interface BrowseOpts {
  q: string;
  source: string;
  platform: string;
  page: number;
  perPage: number;
  onlyWithVideos: boolean;
  sort?: "newest" | "rating";
  epRange?: "" | "short" | "medium" | "long";
  hideDm?: boolean;
}

export async function browseDramas(opts: BrowseOpts): Promise<DramaRow[]> {
  const { q, source, platform, page, perPage, onlyWithVideos, sort, epRange, hideDm = false } = opts;
  return cached(`browse:${q}|${source}|${platform}|${page}|${perPage}|${onlyWithVideos ? 1 : 0}|${sort ?? ""}|${epRange ?? ""}|${hideDm ? 1 : 0}`, async (): Promise<DramaRow[]> => {
  const params: (string | number)[] = [];
  const where = buildWhere(q, source, platform, onlyWithVideos, params, epRange, hideDm);
  let orderBy = sort === "rating" ? "imdb_wr DESC NULLS LAST" : "scraped_at DESC";
  if (q && sort !== "rating") {
    params.push(`${q}%`, `%${q}%`, q);
    orderBy = `CASE WHEN title ILIKE $${params.length - 2} THEN 0 WHEN title ILIKE $${params.length - 1} THEN 1 ELSE 2 END, similarity(title, $${params.length}) DESC, imdb_wr DESC NULLS LAST, scraped_at DESC`;
  }
  const offset = (page - 1) * perPage;
  params.push(perPage, offset);
  const limitPh = params.length - 1;
  const offsetPh = params.length;
  return (await sql.query(
    `SELECT ${CARD_COLS} FROM dramas WHERE ${where} ORDER BY ${orderBy} LIMIT $${limitPh} OFFSET $${offsetPh}`,
    params
  )) as DramaRow[];
  })();
}

export async function getDrama(id: string): Promise<DramaRow | null> {
  return cached(`drama:${id}:v2`, async (): Promise<DramaRow | null> => {
    const rows = (await sql`SELECT * FROM dramas WHERE id = ${id}`) as DramaRow[];
    return rows[0] ?? null;
  })();
}

export async function getDuplicatesOf(
  id: string
): Promise<{ id: string; source: string | null; has_videos: number }[]> {
  return cached(`dupes:${id}`, async (): Promise<{ id: string; source: string | null; has_videos: number }[]> => {
    return (await sql`SELECT id, source, has_videos FROM dramas WHERE duplicate_of = ${id}`) as {
      id: string;
      source: string | null;
      has_videos: number;
    }[];
  })();
}

/** Platform counts are WATCHABLE titles only (has_videos = 1) — the number
 *  on a chip is the number that actually plays (2026-12-23). */
export async function getPlatforms(hideDm = false): Promise<{ platform: string; c: number }[]> {
  return cached(`platforms:${hideDm ? 1 : 0}`, async (): Promise<{ platform: string; c: number }[]> => {
  const where = hideDm
    ? `COALESCE(is_duplicate,0) = 0 AND has_videos = 1 AND platform IS NOT NULL AND platform != '' AND ${NO_DM}`
    : `COALESCE(is_duplicate,0) = 0 AND has_videos = 1 AND platform IS NOT NULL AND platform != ''`;
  const rows = (await sql.query(
    `SELECT platform, COUNT(*) AS c FROM dramas WHERE ${where} GROUP BY platform ORDER BY c DESC`,
    []
  )) as { platform: string; c: string }[];
  return rows.map((r) => ({ platform: r.platform, c: Number(r.c) }));
  })();
}

export async function getSources(): Promise<{ source: string; c: number }[]> {
  return cached("sources", async (): Promise<{ source: string; c: number }[]> => {
  return (await sql`
    SELECT source, COUNT(*) AS c FROM dramas
    WHERE COALESCE(is_duplicate,0) = 0 AND source IS NOT NULL
    GROUP BY source ORDER BY c DESC
  `) as { source: string; c: number }[];
  })();
}

export async function getContinueWatching(
  limit = 8,
  hideDm = false
): Promise<(DramaRow & { episode: number; position_seconds: number; duration_seconds: number | null })[]> {
  try {
    const FINISHED = `NOT (d.episode_count IS NOT NULL AND w.episode >= d.episode_count AND w.duration_seconds IS NOT NULL AND w.duration_seconds > 0 AND w.position_seconds >= 0.95 * w.duration_seconds)`;
    const where = hideDm
      ? `WHERE (d.alt_source IS NULL OR d.alt_source NOT LIKE '%dailymotion:%' OR d.has_videos = 1) AND ${THUMB_OK_D} AND ${FINISHED}`
      : `WHERE ${THUMB_OK_D} AND ${FINISHED}`;
    return (await sql.query(
      `SELECT d.*, w.episode, w.position_seconds, w.duration_seconds
       FROM watch_progress w JOIN dramas d ON d.id = w.drama_id
       ${where} ORDER BY w.updated_at DESC LIMIT $1`,
      [limit]
    )) as (DramaRow & { episode: number; position_seconds: number; duration_seconds: number | null })[];
  } catch {
    return [];
  }
}

export async function getProgress(dramaId: string): Promise<WatchProgress | null> {
  const rows = (await sql`SELECT * FROM watch_progress WHERE drama_id = ${dramaId}`) as WatchProgress[];
  return rows[0] ?? null;
}

/**
 * Episodes that count as watched for the watch-page checkmarks.
 *
 * NOTE: watch_progress stores ONE row per drama (the latest episode), so this
 * is an inference, not a per-episode history: every episode before the latest
 * progress episode was passed through sequentially (auto-advance only fires
 * on ended), and the latest episode counts once it is >= 90% through — or on
 * any saved position when its duration is unknown. A manual jump to a later
 * episode can over-mark earlier ones; the write path is intentionally
 * untouched, so this is the best signal available.
 */
export async function getWatchedEpisodes(dramaId: string): Promise<number[]> {
  try {
    const p = await getProgress(dramaId);
    if (!p) return [];
    const watched: number[] = [];
    for (let ep = 1; ep < p.episode; ep++) watched.push(ep);
    const dur = p.duration_seconds;
    if (dur && dur > 0) {
      if (p.position_seconds >= 0.9 * dur) watched.push(p.episode);
    } else if (p.position_seconds > 0) {
      watched.push(p.episode);
    }
    return watched;
  } catch {
    return [];
  }
}

export async function saveProgress(dramaId: string, episode: number, positionSeconds: number, durationSeconds?: number): Promise<void> {
  await sql`ALTER TABLE watch_progress ADD COLUMN IF NOT EXISTS duration_seconds INTEGER`;
  await sql`
    INSERT INTO watch_progress (drama_id, episode, position_seconds, duration_seconds, updated_at)
    VALUES (${dramaId}, ${episode}, ${positionSeconds}, ${durationSeconds ?? null}, NOW())
    ON CONFLICT (drama_id) DO UPDATE SET
      episode = EXCLUDED.episode,
      position_seconds = EXCLUDED.position_seconds,
      duration_seconds = COALESCE(EXCLUDED.duration_seconds, watch_progress.duration_seconds),
      updated_at = EXCLUDED.updated_at
  `;
}

export async function deleteProgress(dramaId: string): Promise<void> {
  await sql`DELETE FROM watch_progress WHERE drama_id = ${dramaId}`;
}

/**
 * Per-drama watched fraction (0..1) for progress bars on cards site-wide.
 * Fraction = completed episodes + current-episode position, over the
 * drama's episode count. Finished dramas (>= 99.5%) are omitted.
 * React-cached per request; watch_progress is small (one row per drama).
 */
export const getProgressMap = cache(async (): Promise<Record<string, number>> => {
  try {
    const rows = (await sql`
      SELECT w.drama_id, w.episode, w.position_seconds, w.duration_seconds, d.episode_count
      FROM watch_progress w JOIN dramas d ON d.id = w.drama_id
    `) as { drama_id: string; episode: number; position_seconds: number; duration_seconds: number | null; episode_count: number | null }[];
    const out: Record<string, number> = {};
    for (const r of rows) {
      const count = Math.max(r.episode_count ?? 0, r.episode, 1);
      const inEp = r.duration_seconds && r.duration_seconds > 0
        ? Math.min(1, Math.max(0, r.position_seconds / r.duration_seconds))
        : 0;
      const frac = Math.min(1, ((r.episode - 1) + inEp) / count);
      if (frac >= 0.005 && frac < 0.995) out[r.drama_id] = frac;
    }
    return out;
  } catch {
    return {};
  }
});

/** "My List": favourites + watch-later merged, newest save first, deduped. */
export async function getMyList(limit = 20): Promise<DramaRow[]> {
  try {
    await ensureSavedTable();
    const rows = (await sql.query(
      `SELECT ${CARD_COLS.replace(/(\w+)/g, "d.$1")}, MAX(s.added_at) AS saved_at
       FROM saved_dramas s JOIN dramas d ON d.id = s.drama_id
       WHERE COALESCE(d.is_duplicate,0) = 0 AND ${THUMB_OK_D}
       GROUP BY ${CARD_COLS.replace(/(\w+)/g, "d.$1")}
       ORDER BY saved_at DESC LIMIT $1`,
      [limit]
    )) as DramaRow[];
    return rows;
  } catch {
    return [];
  }
}

/**
 * "Because you watched X": related dramas for the most recently watched
 * title, reusing the drama-page related engine. Null when no history.
 */
export async function getBecauseYouWatched(
  hideDm = false
): Promise<{ sourceTitle: string; sourceId: string; dramas: DramaRow[] } | null> {
  try {
    const rows = (await sql`
      SELECT d.id, d.title, d.genres, d.tropes, d.cast_data
      FROM watch_progress w JOIN dramas d ON d.id = w.drama_id
      ORDER BY w.updated_at DESC LIMIT 1
    `) as { id: string; title: string; genres: string | null; tropes: string | null; cast_data: string | null }[];
    const src = rows[0];
    if (!src) return null;
    const parse = (raw: string | null): string[] => {
      try {
        const v = JSON.parse(raw || "[]");
        return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
      } catch {
        return [];
      }
    };
    const actors = parse(src.cast_data).slice(0, 6);
    const dramas = await getRelatedDramas(src.id, parse(src.genres), parse(src.tropes), actors, 14, hideDm);
    if (dramas.length === 0) return null;
    return { sourceTitle: src.title, sourceId: src.id, dramas };
  } catch {
    return null;
  }
}

/**
 * Episode-1 preview URLs for hero autoplay: stored-URL rows get their
 * first episode URL; resolvable rows return null (client resolves fresh).
 */
export async function getHeroPreviewUrls(
  ids: string[]
): Promise<Record<string, { url: string; format: "hls" | "mp4" } | null>> {
  const out: Record<string, { url: string; format: "hls" | "mp4" } | null> = {};
  if (ids.length === 0) return out;
  try {
    const { parseEpisodeUrls } = await import("./types");
    const rows = (await sql.query(
      `SELECT id, episode_urls, source, alt_source FROM dramas WHERE id = ANY($1)`,
      [ids]
    )) as { id: string; episode_urls: string | null; source: string | null; alt_source: string | null }[];
    for (const r of rows) {
      const resolvable =
        r.source === "anydrama" || r.source === "dramadb" || (r.alt_source ?? "").includes("vibeshort:");
      if (resolvable) {
        out[r.id] = null;
        continue;
      }
      const urls = parseEpisodeUrls(r.episode_urls);
      const url = urls[0] ?? null;
      out[r.id] = url
        ? { url, format: url.includes(".m3u8") ? "hls" : "mp4" }
        : null;
    }
  } catch {}
  return out;
}

export async function getStats(): Promise<{ total: number; withVideos: number; withAlt: number }> {
  return cached("stats", async (): Promise<{ total: number; withVideos: number; withAlt: number }> => {
  const nd = "COALESCE(is_duplicate,0) = 0";
  const rows = await sql.query(
    `SELECT COUNT(*) AS total,
            COUNT(*) FILTER (WHERE has_videos = 1) AS v,
            COUNT(*) FILTER (WHERE alt_source LIKE '%dailymotion:%') AS a
     FROM dramas WHERE ${nd}`,
    []
  );
  return {
    total: Number(rows[0].total),
    withVideos: Number(rows[0].v),
    withAlt: Number(rows[0].a),
  };
  })();
}

/**
 * Canonical genre/trope counts. Raw labels are resolved through the mapping
 * (case variants, synonyms, translations -> one canonical; junk dropped; a
 * concept split across both columns counts once per drama, under its home).
 * Counts are drama counts, not occurrences.
 */
async function getTagCounts(hideDm = false): Promise<{
  genres: { genre: string; c: number }[];
  tropes: { trope: string; c: number }[];
}> {
  return cached(`tag-counts:${hideDm ? 1 : 0}`, async (): Promise<{
    genres: { genre: string; c: number }[];
    tropes: { trope: string; c: number }[];
  }> => {
  // Watchable titles only — chip counts must match what actually plays.
  const where = hideDm
    ? `COALESCE(is_duplicate,0) = 0 AND has_videos = 1 AND ${NO_DM} AND ((genres IS NOT NULL AND genres != '') OR (tropes IS NOT NULL AND tropes != ''))`
    : `COALESCE(is_duplicate,0) = 0 AND has_videos = 1 AND ((genres IS NOT NULL AND genres != '') OR (tropes IS NOT NULL AND tropes != ''))`;
  const rows = (await sql.query(
    `SELECT genres, tropes FROM dramas WHERE ${where}`,
    []
  )) as { genres: string; tropes: string }[];
  const gCounter = new Map<string, number>();
  const tCounter = new Map<string, number>();
  for (const r of rows) {
    // One drama counts once per canonical label, even if it carries the
    // concept in both its genres and tropes arrays.
    const gSet = new Set<string>();
    const tSet = new Set<string>();
    for (const [col, fallbackHome] of [
      ["genres", "genre"],
      ["tropes", "trope"],
    ] as const) {
      try {
        const arr = JSON.parse(r[col]);
        if (!Array.isArray(arr)) continue;
        for (const raw of arr) {
          const resolved = resolveTag(String(raw), fallbackHome);
          if (!resolved) continue;
          // Home follows the canonical, not the column it was stored in.
          const target = resolved.home === "genre" ? gSet : tSet;
          target.add(resolved.canonical);
        }
      } catch { /* skip */ }
    }
    gSet.forEach((c) => gCounter.set(c, (gCounter.get(c) || 0) + 1));
    tSet.forEach((c) => tCounter.set(c, (tCounter.get(c) || 0) + 1));
  }
  const byCount = (m: Map<string, number>) =>
    Array.from(m.entries())
      .sort((a, b) => b[1] - a[1]);
  return {
    genres: byCount(gCounter).map(([genre, c]) => ({ genre, c })),
    tropes: byCount(tCounter).map(([trope, c]) => ({ trope, c })),
  };
  })();
}

export const getGenres = async (hideDm = false): Promise<{ genre: string; c: number }[]> =>
  (await getTagCounts(hideDm)).genres;

export const getTropes = async (hideDm = false): Promise<{ trope: string; c: number }[]> =>
  (await getTagCounts(hideDm)).tropes;

/** Browse one canonical label: any raw spelling, in either column. */
async function browseByTag(
  label: string,
  fallbackHome: "genre" | "trope",
  page: number,
  perPage: number,
  hideDm = false
): Promise<{ dramas: DramaRow[]; total: number; watchable: number }> {
  return cached(
    `bytag:${label}|${fallbackHome}|${page}|${perPage}|${hideDm ? 1 : 0}`,
    async (): Promise<{ dramas: DramaRow[]; total: number; watchable: number }> => {
  const offset = (page - 1) * perPage;
  const resolved = resolveTag(label, fallbackHome);
  // Dropped (junk) labels are not browsable.
  if (!resolved) return { dramas: [], total: 0, watchable: 0 };
  const rawLabels = rawLabelsFor(resolved.canonical);
  const params: (string | number)[] = [];
  const conds: string[] = [];
  for (const raw of rawLabels) {
    const pattern = `%"${raw.replace(/"/g, '\\"')}"%`;
    params.push(pattern);
    conds.push(`genres ILIKE $${params.length}`);
    params.push(pattern);
    conds.push(`tropes ILIKE $${params.length}`);
  }
  const where = `COALESCE(is_duplicate,0) = 0${hideDm ? ` AND ${NO_DM}` : ""} AND (${conds.join(" OR ")})`;
  const [dramas, countRows] = await Promise.all([
    // Playable titles first; unplayable ones stay reachable at the end.
    sql.query(
      `SELECT ${CARD_COLS} FROM dramas WHERE ${where} ORDER BY has_videos DESC, scraped_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, perPage, offset]
    ),
    sql.query(
      `SELECT COUNT(*) AS c, COUNT(*) FILTER (WHERE has_videos = 1) AS w FROM dramas WHERE ${where}`,
      params
    ),
  ]);
  return {
    dramas: dramas as DramaRow[],
    total: Number(countRows[0].c),
    watchable: Number(countRows[0].w),
  };
    }
  )();
}

export async function browseByGenre(genre: string, page: number, perPage: number, hideDm = false): Promise<{ dramas: DramaRow[]; total: number; watchable: number }> {
  return browseByTag(genre, "genre", page, perPage, hideDm);
}

export async function browseByTrope(trope: string, page: number, perPage: number, hideDm = false): Promise<{ dramas: DramaRow[]; total: number; watchable: number }> {
  return browseByTag(trope, "trope", page, perPage, hideDm);
}

/** One platform's catalogue, playable first (mirrors genre/trope pages). */
export async function browseByPlatform(
  platform: string,
  page: number,
  perPage: number,
  hideDm = false
): Promise<{ dramas: DramaRow[]; total: number; watchable: number }> {
  return cached(
    `byplatform:${platform}|${page}|${perPage}|${hideDm ? 1 : 0}`,
    async (): Promise<{ dramas: DramaRow[]; total: number; watchable: number }> => {
      const offset = (page - 1) * perPage;
      const where = `COALESCE(is_duplicate,0) = 0 AND platform = $1${hideDm ? ` AND ${NO_DM}` : ""}`;
      const [dramas, countRows] = await Promise.all([
        sql.query(
          `SELECT ${CARD_COLS} FROM dramas WHERE ${where} ORDER BY has_videos DESC, scraped_at DESC LIMIT $2 OFFSET $3`,
          [platform, perPage, offset]
        ),
        sql.query(
          `SELECT COUNT(*) AS c, COUNT(*) FILTER (WHERE has_videos = 1) AS w FROM dramas WHERE ${where}`,
          [platform]
        ),
      ]);
      return {
        dramas: dramas as DramaRow[],
        total: Number((countRows as { c: string }[])[0]?.c ?? 0),
        watchable: Number((countRows as { w: string }[])[0]?.w ?? 0),
      };
    }
  )();
}

/**
 * Poster art for Explore tiles: for each requested label, the poster of its
 * highest-rated watchable drama. One scan of top-rated watchable posters,
 * labels filled in JS — cached hourly with the rest of the taxonomy.
 */
export async function getExplorePosters(hideDm = false): Promise<{
  genres: Record<string, string>;
  tropes: Record<string, string>;
  platforms: Record<string, string>;
}> {
  return cached(`explore-posters:${hideDm ? 1 : 0}`, async () => {
    const rows = (await sql.query(
      `SELECT poster_url, platform, genres, tropes FROM dramas
       WHERE COALESCE(is_duplicate,0) = 0 AND has_videos = 1 AND ${THUMB_OK}
         ${hideDm ? `AND ${NO_DM}` : ""}
       ORDER BY imdb_wr DESC NULLS LAST, scraped_at DESC
       LIMIT 4000`,
      []
    )) as { poster_url: string; platform: string | null; genres: string; tropes: string }[];
    const genres: Record<string, string> = {};
    const tropes: Record<string, string> = {};
    const platforms: Record<string, string> = {};
    for (const r of rows) {
      if (r.platform && !platforms[r.platform]) platforms[r.platform] = r.poster_url;
      for (const [col, fallbackHome] of [
        ["genres", "genre"],
        ["tropes", "trope"],
      ] as const) {
        try {
          const arr = JSON.parse(r[col]);
          if (!Array.isArray(arr)) continue;
          for (const raw of arr) {
            const resolved = resolveTag(String(raw), fallbackHome);
            if (!resolved) continue;
            const target = resolved.home === "genre" ? genres : tropes;
            if (!target[resolved.canonical]) target[resolved.canonical] = r.poster_url;
          }
        } catch { /* skip */ }
      }
    }
    return { genres, tropes, platforms };
  })();
}

/**
 * Harsh's most-watched tropes/genres from watch_progress, weighted by
 * episodes watched. Empty until he has watched a few dramas.
 */
export async function getUserTopTags(limit = 8): Promise<{
  tropes: { name: string; score: number }[];
  genres: { name: string; score: number }[];
  watched: number;
}> {
  try {
    const rows = (await sql`
      SELECT d.genres, d.tropes, w.episode
      FROM watch_progress w JOIN dramas d ON d.id = w.drama_id
      WHERE COALESCE(d.is_duplicate,0) = 0
    `) as { genres: string; tropes: string; episode: number }[];
    const gScore = new Map<string, number>();
    const tScore = new Map<string, number>();
    for (const r of rows) {
      const weight = Math.max(1, Number(r.episode) || 1);
      const seen = new Set<string>();
      for (const [col, fallbackHome] of [
        ["genres", "genre"],
        ["tropes", "trope"],
      ] as const) {
        try {
          const arr = JSON.parse(r[col]);
          if (!Array.isArray(arr)) continue;
          for (const raw of arr) {
            const resolved = resolveTag(String(raw), fallbackHome);
            if (!resolved || seen.has(resolved.canonical)) continue;
            seen.add(resolved.canonical);
            const target = resolved.home === "genre" ? gScore : tScore;
            target.set(resolved.canonical, (target.get(resolved.canonical) || 0) + weight);
          }
        } catch { /* skip */ }
      }
    }
    const top = (m: Map<string, number>) =>
      Array.from(m.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([name, score]) => ({ name, score }));
    return { tropes: top(tScore), genres: top(gScore), watched: rows.length };
  } catch {
    return { tropes: [], genres: [], watched: 0 };
  }
}

export async function getMarathons(limit = 24): Promise<DramaRow[]> {
  return cached(`marathons:${limit}`, async (): Promise<DramaRow[]> => {
  // Longest series (most episodes) — perfect for binge-watching
  return (await sql`
    SELECT ${sql.unsafe(CARD_COLS)} FROM dramas
    WHERE COALESCE(is_duplicate,0) = 0 AND has_videos = 1 AND episode_count > 0
    ORDER BY episode_count DESC LIMIT ${limit}
  `) as DramaRow[];
  })();
}

/** Subtitled watchable dramas (Viki theme's signature row). */
export async function getSubtitledDramas(limit = 14, hideDm = false): Promise<DramaRow[]> {
  return cached(`subtitled:${limit}:${hideDm ? 1 : 0}`, async (): Promise<DramaRow[]> => {
    const dm = hideDm ? `AND ${NO_DM}` : "";
    return (await sql.query(
      `SELECT ${CARD_COLS} FROM dramas
       WHERE COALESCE(is_duplicate,0) = 0 AND has_videos = 1 AND has_subtitles = 1 AND ${THUMB_OK} ${dm}
       ORDER BY COALESCE(imdb_wr, 0) DESC, scraped_at DESC LIMIT $1`,
      [limit]
    )) as DramaRow[];
  })();
}

export async function getFreshArrivals(limit = 24, hideDm = false): Promise<DramaRow[]> {
  return cached(`fresh:${limit}:${hideDm ? 1 : 0}`, async (): Promise<DramaRow[]> => {
  const where = hideDm
    ? `COALESCE(is_duplicate,0) = 0 AND ${NO_DM} AND ${THUMB_OK}`
    : `COALESCE(is_duplicate,0) = 0 AND ${THUMB_OK}`;
  return (await sql.query(
    `SELECT ${CARD_COLS} FROM dramas WHERE ${where} ORDER BY scraped_at DESC LIMIT $1`,
    [limit]
  )) as DramaRow[];
  })();
}

// Curated collections — unique groupings for the theater
export interface Collection {
  slug: string;
  title: string;
  description: string;
  icon: string;
  /** Curator's note: one or two sentences on why this collection is worth your evening. */
  note: string;
}

export const COLLECTIONS: Collection[] = [
  {
    slug: "divorce-revenge",
    title: "Divorce & Revenge",
    description: "She left, now he regrets. She returns, now they pay.",
    icon: "💔",
    note: "The most satisfying arc in short drama: underestimated heroine walks away, returns untouchable, and every humiliation gets repaid with interest. Start here if you want guaranteed catharsis.",
  },
  {
    slug: "supernatural",
    title: "Supernatural",
    description: "Werewolves, vampires, and cultivators.",
    icon: "🌙",
    note: "Where short drama goes full fantasy — fated mates, hidden bloodlines, and power awakenings. The stakes are cosmic but the episodes are still three minutes.",
  },
  {
    slug: "billionaire-romance",
    title: "Billionaire Romance",
    description: "CEOs, heirs, and secret fortunes.",
    icon: "💎",
    note: "The genre that built the format. Secret marriages, hidden identities, and a billionaire who is definitely not who he says he is. Pure comfort viewing.",
  },
  {
    slug: "family-drama",
    title: "Family Drama",
    description: "Stepfamilies, in-laws, and household wars.",
    icon: "🏠",
    note: "No villains hit harder than family. Scheming mothers-in-law, stolen inheritances, and heroines who outplay everyone at the dinner table.",
  },
  {
    slug: "second-chances",
    title: "Second Chances",
    description: "Rebirth, time travel, and fresh starts.",
    icon: "🔄",
    note: "What if you could live it all over — knowing everything? These are the smartest-plotted dramas in the catalog: every rewatch reveals a setup you missed.",
  },
  {
    slug: "crime-underworld",
    title: "Crime & Underworld",
    description: "Mafia bosses, undercover agents, kidnappings.",
    icon: "🎭",
    note: "Short drama's answer to the crime saga: dangerous men, double lives, and heroines who walk into the lion's den on purpose. Tense from episode one.",
  },
];

const COLLECTION_TROPES: Record<string, string[]> = {
  "divorce-revenge": ["Divorce", "Ex-Husband Regret", "Revenge", "Betrayal"],
  "supernatural": ["Werewolf", "Vampire", "Cultivation", "Time Travel"],
  "billionaire-romance": ["Billionaire", "CEO Romance", "Heir Revealed", "Rags to Riches"],
  "family-drama": ["Stepfamily Drama", "Evil Mother-in-Law", "Orphan", "Twins"],
  "second-chances": ["Rebirth Revenge", "Amnesia", "Time Travel"],
  "crime-underworld": ["Mafia", "Undercover", "Kidnapping"],
};

export async function browseCollection(slug: string, page: number, perPage: number, hideDm = false): Promise<{ dramas: DramaRow[]; total: number }> {
  const tropes = COLLECTION_TROPES[slug];
  if (!tropes) return { dramas: [], total: 0 };
  const offset = (page - 1) * perPage;
  // Match any of the collection's tropes
  const conditions = tropes.map((t) => `tropes ILIKE '%"${t.replace(/"/g, '\\"')}"%'`).join(" OR ");
  const where = `COALESCE(is_duplicate,0) = 0${hideDm ? ` AND ${NO_DM}` : ""} AND (${conditions})`;
  const [dramas, countRows] = await Promise.all([
    sql.query(
      `SELECT ${CARD_COLS} FROM dramas WHERE ${where} ORDER BY scraped_at DESC LIMIT $1 OFFSET $2`,
      [perPage, offset]
    ),
    sql.query(
      `SELECT COUNT(*) AS c FROM dramas WHERE ${where}`,
      []
    ),
  ]);
  return { dramas: dramas as DramaRow[], total: Number(countRows[0].c) };
}

/** Browse dramas matching any of the given trope tags. Powers mood pages and taste picks. */
export async function browseByTropes(
  tropes: string[],
  page: number,
  perPage: number,
  orderBy: "newest" | "rating" = "newest",
  hideDm = false
): Promise<{ dramas: DramaRow[]; total: number }> {
  if (tropes.length === 0) return { dramas: [], total: 0 };
  const offset = (page - 1) * perPage;
  const conditions = tropes.map((t) => `tropes ILIKE '%"${t.replace(/"/g, '\\"')}"%'`).join(" OR ");
  const order = orderBy === "rating" ? "imdb_wr DESC NULLS LAST" : "scraped_at DESC";
  const where = `COALESCE(is_duplicate,0) = 0${hideDm ? ` AND ${NO_DM}` : ""} AND (${conditions})`;
  const [dramas, countRows] = await Promise.all([
    sql.query(
      `SELECT ${CARD_COLS} FROM dramas WHERE ${where} ORDER BY ${order} LIMIT $1 OFFSET $2`,
      [perPage, offset]
    ),
    sql.query(`SELECT COUNT(*) AS c FROM dramas WHERE ${where}`, []),
  ]);
  return { dramas: dramas as DramaRow[], total: Number((countRows as { c: string }[])[0]?.c ?? 0) };
}

export interface ArtistEntry {
  actor: string;
  count: number;
  nconst: string | null;
  photo_url: string | null;
}

function parseCast(raw: string | null): { actor: string; character: string; nconst: string | null }[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v
      .filter((e) => e && typeof e.actor === "string" && e.actor.trim())
      .map((e) => ({
        actor: e.actor.trim(),
        character: typeof e.character === "string" ? e.character : "",
        nconst: typeof e.nconst === "string" && e.nconst ? e.nconst : null,
      }));
  } catch {
    return [];
  }
}

/** All actors aggregated from cast_data, with drama counts + headshots. */
export async function getArtists(): Promise<ArtistEntry[]> {
  return cached("artists", async (): Promise<ArtistEntry[]> => {
  // Aggregate in SQL (jsonb) instead of shipping every cast_data blob to
  // the function. Falls back to the JS path if the SQL shape errors.
  const counts = new Map<string, { actor: string; count: number }>();
  try {
    const agg = (await sql.query(
      `SELECT COALESCE(NULLIF(btrim(elem->>'nconst'), ''), 'name:' || btrim(elem->>'actor')) AS key,
              btrim(elem->>'actor') AS actor,
              COUNT(*)::int AS c
       FROM dramas d,
            LATERAL jsonb_array_elements(
              CASE WHEN pg_input_is_valid(d.cast_data, 'jsonb') THEN d.cast_data::jsonb ELSE '[]'::jsonb END
            ) AS elem
       WHERE COALESCE(d.is_duplicate,0) = 0 AND d.cast_data IS NOT NULL AND d.cast_data != ''
         AND elem->>'actor' IS NOT NULL AND btrim(elem->>'actor') != ''
       GROUP BY 1, 2`,
      []
    )) as { key: string; actor: string; c: number }[];
    for (const r of agg) {
      const e = counts.get(r.key);
      if (!e) counts.set(r.key, { actor: r.actor, count: r.c });
      else {
        e.count += r.c;
        if (r.c > 0 && r.actor.length > e.actor.length) e.actor = r.actor;
      }
    }
  } catch {
    const rows = (await sql`
      SELECT cast_data FROM dramas
      WHERE COALESCE(is_duplicate,0) = 0 AND cast_data IS NOT NULL AND cast_data != ''
    `) as { cast_data: string | null }[];
    for (const r of rows) {
      for (const c of parseCast(r.cast_data)) {
        const key = c.nconst ?? `name:${c.actor}`;
        const e = counts.get(key) ?? { actor: c.actor, count: 0 };
        e.count++;
        counts.set(key, e);
      }
    }
  }
  const entries = Array.from(counts.entries());
  const nconsts = entries.map(([k]) => k).filter((k) => k.startsWith("nm"));
  const photoMap = new Map<string, string>();
  for (let i = 0; i < nconsts.length; i += 500) {
    const pr = (await sql.query(
      "SELECT nconst, photo_url FROM artists WHERE nconst = ANY($1) AND photo_url IS NOT NULL",
      [nconsts.slice(i, i + 500)]
    )) as { nconst: string; photo_url: string }[];
    for (const r of pr) photoMap.set(r.nconst, r.photo_url);
  }
  return entries
    .map(([key, e]) => ({
      actor: e.actor,
      count: e.count,
      nconst: key.startsWith("nm") ? key : null,
      photo_url: photoMap.get(key) ?? null,
    }))
    .sort((a, b) => a.actor.localeCompare(b.actor));
  })();
}

/** Headshot URL for an actor by name (used on the artist detail page). */
export async function getArtistPhoto(actor: string): Promise<string | null> {
  const rows = (await sql`
    SELECT a.photo_url AS p FROM artists a
    WHERE a.name = ${actor} AND a.photo_url IS NOT NULL
    LIMIT 1
  `) as { p: string | null }[];
  return rows[0]?.p ?? null;
}

/** Dramas featuring a given actor (case-insensitive exact name match). */
export async function browseByArtist(
  actor: string,
  page: number,
  perPage: number,
  hideDm = false
): Promise<{ dramas: DramaRow[]; total: number }> {
  return cached(
    `byartist:${actor.toLowerCase()}|${page}|${perPage}|${hideDm ? 1 : 0}`,
    async (): Promise<{ dramas: DramaRow[]; total: number }> => {
  // NOTE: never SELECT * here — the full row is ~16MB across all matches,
  // which blows Next.js's 2MB fetch-cache limit and 500s the page.
  // Prefilter by name substring (trigram-indexed) so only candidate rows
  // cross the wire; the exact case-insensitive match stays in JS.
  const dmFilter = hideDm ? `AND (alt_source IS NULL OR alt_source NOT LIKE '%dailymotion:%' OR has_videos = 1)` : "";
  const likeName = `%${actor.replace(/[%_\\]/g, "\\$&")}%`;
  const rows = (await sql.query(
    `SELECT id, title, poster_url, episode_count, platform, has_videos,
           alt_source, scraped_at, cast_data FROM dramas
    WHERE COALESCE(is_duplicate,0) = 0 AND cast_data IS NOT NULL AND cast_data != '' AND cast_data ILIKE $1 ${dmFilter}`,
    [likeName]
  )) as (DramaRow & { scraped_at: string | Date | null; cast_data: string })[];
  const want = actor.toLowerCase();
  const matched = rows.filter((d) =>
    parseCast(d.cast_data).some((c) => c.actor.toLowerCase() === want)
  );
  // scraped_at arrives as a Date from the driver — compare numerically.
  const ts = (v: string | Date | null | undefined) =>
    v instanceof Date ? v.getTime() : Date.parse(String(v ?? "")) || 0;
  matched.sort((a, b) => ts(b.scraped_at) - ts(a.scraped_at));
  const total = matched.length;
  const offset = (page - 1) * perPage;
  return { dramas: matched.slice(offset, offset + perPage), total };
    }
  )();
}

export interface TopImdbEntry {
  id: string;
  title: string;
  poster_url: string | null;
  imdb_id: string | null;
  imdb_rating: number | null;
  imdb_votes: number | null;
  imdb_wr: number | null;
  has_videos: number;
  alt_source: string | null;
  episode_count: number | null;
  platform: string | null;
}

/** Top IMDb-rated dramas by weighted rating (IMDb Top-250 formula).
 *  minVotes=25 keeps ratings meaningful; maxVotes=5000 excludes a small set
 *  of short dramas wrongly mapped to famous TV series with the same title. */
export type TopImdbSort = "weighted" | "rating" | "votes";

export async function getTopImdb(limit: number, sort: TopImdbSort = "weighted", hideDm = false): Promise<TopImdbEntry[]> {
  return cached(`topimdb:${limit}:${sort}:${hideDm ? 1 : 0}`, async (): Promise<TopImdbEntry[]> => {
  try {
    const dmFilter = hideDm ? `AND ${NO_DM}` : "";
    const orderBy =
      sort === "rating"
        ? "imdb_rating DESC, imdb_votes DESC"
        : sort === "votes"
          ? "imdb_votes DESC"
          : "imdb_wr DESC";
    const rows = (await sql.query(
      `SELECT id, title, poster_url, imdb_id, imdb_rating, imdb_votes, imdb_wr,
             has_videos, alt_source, episode_count, platform
      FROM dramas
      WHERE COALESCE(is_duplicate,0) = 0
        AND imdb_wr IS NOT NULL
        AND imdb_votes >= 25 AND imdb_votes <= 5000
        ${dmFilter}
      ORDER BY ${orderBy}
      LIMIT $1`,
      [limit]
    )) as TopImdbEntry[];
    return rows;
  } catch {
    return [];
  }
  })();
}

/** Newest dramas added to the collection, optionally filtered by source. */
export async function getNewArrivals(source: string, page: number, perPage: number, hideDm = false): Promise<{ dramas: DramaRow[]; total: number }> {
  return cached(`newarr:${source}:${page}:${perPage}:${hideDm ? 1 : 0}`, async (): Promise<{ dramas: DramaRow[]; total: number }> => {
  const cond = source === "all"
    ? `COALESCE(is_duplicate,0)=0${hideDm ? ` AND ${NO_DM}` : ""}`
    : `COALESCE(is_duplicate,0)=0 AND source=$1${hideDm ? ` AND ${NO_DM}` : ""}`;
  const args = source === "all" ? [] : [source];
  const [dramas, countRows] = await Promise.all([
    sql.query(
      `SELECT ${CARD_COLS} FROM dramas WHERE ${cond} ORDER BY scraped_at DESC LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`,
      args
    ),
    sql.query(`SELECT COUNT(*) AS c FROM dramas WHERE ${cond}`, args),
  ]);
  return { dramas: dramas as DramaRow[], total: Number((countRows as { c: string }[])[0]?.c ?? 0) };
  })();
}

/* ---------- Saved lists: favourites + watch later ---------- */

export type ListType = "favourite" | "watchlater";

async function ensureSavedTable(): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS saved_dramas (
      drama_id TEXT NOT NULL,
      list_type TEXT NOT NULL CHECK (list_type IN ('favourite','watchlater')),
      added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (drama_id, list_type)
    )
  `;
}

/** All saved drama ids, grouped by list. Used to hydrate the client once per page. */
export async function getSavedIds(): Promise<{ favourite: string[]; watchlater: string[] }> {
  await ensureSavedTable();
  const rows = (await sql`SELECT drama_id, list_type FROM saved_dramas`) as { drama_id: string; list_type: ListType }[];
  const out = { favourite: [] as string[], watchlater: [] as string[] };
  for (const r of rows) {
    if (r.list_type === "favourite") out.favourite.push(r.drama_id);
    else if (r.list_type === "watchlater") out.watchlater.push(r.drama_id);
  }
  return out;
}

export async function addSaved(dramaId: string, listType: ListType): Promise<void> {
  await ensureSavedTable();
  await sql`
    INSERT INTO saved_dramas (drama_id, list_type) VALUES (${dramaId}, ${listType})
    ON CONFLICT (drama_id, list_type) DO NOTHING
  `;
}

export async function removeSaved(dramaId: string, listType: ListType): Promise<void> {
  await ensureSavedTable();
  await sql`DELETE FROM saved_dramas WHERE drama_id = ${dramaId} AND list_type = ${listType}`;
}

/** Saved dramas with full rows, newest first. */
export async function getSavedDramas(
  listType: ListType,
  page: number,
  perPage: number
): Promise<{ dramas: DramaRow[]; total: number }> {
  await ensureSavedTable();
  const offset = (page - 1) * perPage;
  const [dramas, countRows] = await Promise.all([
    sql`
      SELECT ${sql.unsafe(CARD_COLS.replace(/(\w+)/g, "d.$1"))} FROM saved_dramas s JOIN dramas d ON d.id = s.drama_id
      WHERE s.list_type = ${listType}
      ORDER BY s.added_at DESC LIMIT ${perPage} OFFSET ${offset}
    `,
    sql`SELECT COUNT(*) AS c FROM saved_dramas WHERE list_type = ${listType}`,
  ]);
  return { dramas: dramas as DramaRow[], total: Number((countRows as { c: string }[])[0]?.c ?? 0) };
}

/** Featured drama for the homepage hero: top-rated, watchable, with poster. Rotates by slot. */
export async function getFeaturedDrama(slot = 0): Promise<DramaRow | null> {
  return cached(`featured:${slot % 10}`, async (): Promise<DramaRow | null> => {
  try {
    const rows = (await sql`
      SELECT id, title, poster_url, synopsis, platform, episode_count,
             genres, has_videos, alt_source, imdb_wr, imdb_rating, imdb_votes, source
      FROM dramas
      WHERE COALESCE(is_duplicate,0) = 0
        AND has_videos = 1
        AND ${sql.unsafe(THUMB_OK)}
        AND imdb_wr IS NOT NULL AND imdb_votes >= 25 AND imdb_votes <= 5000
      ORDER BY imdb_wr DESC
      LIMIT 1 OFFSET ${slot % 10}
    `) as DramaRow[];
    return rows[0] ?? null;
  } catch {
    return null;
  }
  })();
}

/** Trending: most-saved dramas (real popularity signal), newest saves first on ties. */
/**
 * Today's Picks: a date-seeded selection from the top-rated playable pool.
 * Changes every IST day; stable within the day (cache key carries the date).
 */
export async function getDailyPicks(limit = 14, hideDm = false): Promise<DramaRow[]> {
  const { istDayNumber, dailyShuffle } = await import("./daily");
  const day = istDayNumber();
  return cached(`dailypicks:${day}:${limit}:${hideDm ? 1 : 0}`, async (): Promise<DramaRow[]> => {
  try {
    const pool = (await sql`
      SELECT ${sql.unsafe(CARD_COLS)} FROM dramas
      WHERE COALESCE(is_duplicate,0) = 0 AND has_videos = 1
        AND ${sql.unsafe(THUMB_OK)}
        AND imdb_wr IS NOT NULL
      ORDER BY imdb_wr DESC
      LIMIT 240
    `) as DramaRow[];
    const filtered = hideDm
      ? pool.filter((d) => !(d.alt_source ?? "").includes("dailymotion:") || d.has_videos === 1)
      : pool;
    return dailyShuffle(filtered, 7).slice(0, limit);
  } catch {
    return [];
  }
  })();
}

export async function getTrending(limit = 12, hideDm = false): Promise<DramaRow[]> {
  return cached(`trending:${limit}:${hideDm ? 1 : 0}`, async (): Promise<DramaRow[]> => {
  try {
    await ensureSavedTable();
    const dmFilter = hideDm ? `AND (d.alt_source IS NULL OR d.alt_source NOT LIKE 'dailymotion:%')` : "";
    const rows = (await sql.query(
      `SELECT ${CARD_COLS.replace(/(\w+)/g, "d.$1")}, COUNT(*) AS saves
      FROM saved_dramas s JOIN dramas d ON d.id = s.drama_id
      WHERE COALESCE(d.is_duplicate,0) = 0 AND ${THUMB_OK_D} ${dmFilter}
      GROUP BY d.id
      ORDER BY saves DESC, MAX(s.added_at) DESC
      LIMIT $1`,
      [limit]
    )) as DramaRow[];
    if (rows.length >= 4) return rows;
    // Fallback: newest watchable dramas
    return (await sql`
      SELECT ${sql.unsafe(CARD_COLS)} FROM dramas
      WHERE COALESCE(is_duplicate,0) = 0 AND has_videos = 1 AND ${sql.unsafe(THUMB_OK)}
      ORDER BY scraped_at DESC LIMIT ${limit}
    `) as DramaRow[];
  } catch {
    return [];
  }
  })();
}

/** Related dramas scored by shared genres, tropes, and cast. Real "More Like This". */
export async function getRelatedDramas(
  dramaId: string,
  genres: string[],
  tropes: string[],
  actors: string[],
  limit = 12,
  hideDm = false
): Promise<DramaRow[]> {
  return cached(`related:${dramaId}:${limit}:${hideDm ? 1 : 0}`, async (): Promise<DramaRow[]> => {
  try {
    const tags = Array.from(new Set([...genres, ...tropes]));
    if (tags.length === 0 && actors.length === 0) {
      // No tags or cast to match on (38% of the library is untagged) — fall
      // back to the top IMDb-rated watchable dramas so the rail is never
      // empty. Same ranking as /top-imdb (weighted rating, min 25 votes,
      // max 5000 to exclude wrongly-mapped famous series).
      try {
        const rows = (await sql.query(
          `SELECT ${CARD_COLS} FROM dramas
           WHERE COALESCE(is_duplicate,0) = 0 AND id != $1
             AND has_videos = 1 AND imdb_wr IS NOT NULL
             AND imdb_votes >= 25 AND imdb_votes <= 5000
           ORDER BY imdb_wr DESC LIMIT $2`,
          [dramaId, limit]
        )) as DramaRow[];
        return rows;
      } catch {
        return [];
      }
    }
    // Candidate pool: dramas sharing at least one genre/trope tag (JSON text match)
    const likeConds = tags.map((_, i) => `(genres LIKE $${i + 2} OR tropes LIKE $${i + 2})`);
    const tagParams = tags.map((t) => `%"${t}"%`);
    const where =
      `COALESCE(is_duplicate,0) = 0 AND id != $1` +
      (hideDm ? ` AND ${NO_DM}` : "") +
      (likeConds.length ? ` AND (${likeConds.join(" OR ")})` : "");
    const rows = (await sql.query(
      `SELECT ${CARD_COLS}, genres AS g_raw, tropes AS t_raw, cast_data FROM dramas WHERE ${where} LIMIT 400`,
      [dramaId, ...tagParams]
    )) as (DramaRow & { g_raw: string | null; t_raw: string | null; cast_data: string | null })[];

    const gSet = new Set(genres.map((g) => g.toLowerCase()));
    const tSet = new Set(tropes.map((t) => t.toLowerCase()));
    const aSet = new Set(actors.map((a) => a.toLowerCase()));
    const parse = (raw: string | null): string[] => {
      try {
        const v = JSON.parse(raw || "[]");
        return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
      } catch {
        return [];
      }
    };
    const scored = rows
      .map((d) => {
        const dg = parse(d.g_raw).map((x) => x.toLowerCase());
        const dt = parse(d.t_raw).map((x) => x.toLowerCase());
        let cast: string[] = [];
        try {
          const cd = JSON.parse(d.cast_data || "[]");
          cast = (Array.isArray(cd) ? cd : []).map((c: any) => String(c.actor || c).toLowerCase());
        } catch {}
        const score =
          dg.filter((g) => gSet.has(g)).length * 2 +
          dt.filter((t) => tSet.has(t)).length * 3 +
          cast.filter((a) => aSet.has(a)).length * 4 +
          (d.has_videos ? 1 : 0);
        return { d, score };
      })
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((s) => s.d);
    return scored;
  } catch {
    return [];
  }
  })();
}

/** Fetch dramas by id list, preserving the requested order. Used for shared lists. */
export async function getDramasByIds(ids: string[], hideDm = false): Promise<DramaRow[]> {
  const clean = Array.from(new Set(ids.filter(Boolean))).slice(0, 100);
  if (clean.length === 0) return [];
  try {
    const dmFilter = hideDm ? `AND (alt_source IS NULL OR alt_source NOT LIKE '%dailymotion:%' OR has_videos = 1)` : "";
    const rows = (await sql.query(
      `SELECT ${CARD_COLS} FROM dramas WHERE id = ANY($1) ${dmFilter}`,
      [clean]
    )) as DramaRow[];
    const order = new Map(clean.map((id, i) => [id, i]));
    return rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  } catch {
    return [];
  }
}

export interface FilterOpts {
  q: string;
  genre: string;
  trope: string;
  platform: string;
  minRating: number; // 0 = any
  epRange: "" | "short" | "medium" | "long";
  onlyWithVideos: boolean;
  onlyWithSubtitles?: boolean;
  sort: "newest" | "rating" | "az" | "za";
  page: number;
  perPage: number;
  hideDm?: boolean;
}

/** Prime Video-style combinable filters over the full catalog. */
export async function browseFiltered(opts: FilterOpts): Promise<{ dramas: DramaRow[]; total: number; suggestions: { id: string; title: string }[] }> {
  const { q, genre, trope, platform, minRating, epRange, onlyWithVideos, onlyWithSubtitles = false, sort, page, perPage, hideDm = false } = opts;
  return cached(`browsef:${q}|${genre}|${trope}|${platform}|${minRating}|${epRange ?? ""}|${onlyWithVideos ? 1 : 0}|${onlyWithSubtitles ? 1 : 0}|${sort ?? ""}|${page}|${perPage}|${hideDm ? 1 : 0}`, async (): Promise<{ dramas: DramaRow[]; total: number; suggestions: { id: string; title: string }[] }> => {
  const params: (string | number)[] = [];
  const where: string[] = ["COALESCE(is_duplicate,0) = 0"];

  if (hideDm) where.push(NO_DM);

  if (q) {
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, q);
    where.push(`(title ILIKE $${params.length - 3} OR synopsis ILIKE $${params.length - 2} OR cast_data ILIKE $${params.length - 1} OR similarity(title, $${params.length}) > 0.25)`);
  }
  // Multi-select: comma-separated values OR within a group, AND across
  // groups (genre=Romance,Thriller & trope=CEO Romance & platform=reelshort).
  // Tag matching resolves canonical labels to every raw spelling, in either
  // column — same semantics as the genre/trope pages.
  const tagConds = (value: string, home: "genre" | "trope"): string | null => {
    const labels = value.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 6);
    if (!labels.length) return null;
    const conds: string[] = [];
    for (const label of labels) {
      const resolved = resolveTag(label, home);
      const raws = resolved ? rawLabelsFor(resolved.canonical) : [label];
      for (const raw of raws) {
        const pattern = `%"${raw.replace(/"/g, '\\"')}"%`;
        params.push(pattern);
        conds.push(`genres ILIKE $${params.length}`);
        params.push(pattern);
        conds.push(`tropes ILIKE $${params.length}`);
      }
    }
    return `(${conds.join(" OR ")})`;
  };
  const genreCond = genre ? tagConds(genre, "genre") : null;
  if (genreCond) where.push(genreCond);
  const tropeCond = trope ? tagConds(trope, "trope") : null;
  if (tropeCond) where.push(tropeCond);
  if (platform) {
    const plats = platform.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 6);
    if (plats.length) {
      const ph = plats.map((p) => {
        params.push(p);
        return `$${params.length}`;
      });
      where.push(`platform IN (${ph.join(", ")})`);
    }
  }
  if (minRating > 0) {
    params.push(minRating);
    where.push(`imdb_rating >= $${params.length}`);
  }
  if (epRange === "short") where.push("episode_count IS NOT NULL AND episode_count < 40");
  else if (epRange === "medium") where.push("episode_count >= 40 AND episode_count <= 80");
  else if (epRange === "long") where.push("episode_count > 80");
  if (onlyWithVideos) where.push("has_videos = 1");
  if (onlyWithSubtitles) where.push("has_subtitles = 1");

  let orderBy =
    sort === "rating" ? "imdb_wr DESC NULLS LAST"
    : sort === "az" ? "title ASC"
    : sort === "za" ? "title DESC"
    : "has_videos DESC, scraped_at DESC";
  const relParams: (string | number)[] = [];
  if (q && (!sort || sort === "newest")) {
    relParams.push(`${q}%`, `%${q}%`, q);
    const base = params.length;
    orderBy = `CASE WHEN title ILIKE $${base + 1} THEN 0 WHEN title ILIKE $${base + 2} THEN 1 ELSE 2 END, similarity(title, $${base + 3}) DESC, imdb_wr DESC NULLS LAST, scraped_at DESC`;
  }

  const whereSql = where.join(" AND ");
  const offset = (page - 1) * perPage;
  const [dramas, countRows] = await Promise.all([
    sql.query(
      `SELECT ${CARD_COLS} FROM dramas WHERE ${whereSql} ORDER BY ${orderBy} LIMIT $${params.length + relParams.length + 1} OFFSET $${params.length + relParams.length + 2}`,
      [...params, ...relParams, perPage, offset]
    ),
    sql.query(`SELECT COUNT(*) AS c FROM dramas WHERE ${whereSql}`, params),
  ]);
  const total = Number((countRows as { c: string }[])[0]?.c ?? 0);
  let suggestions: { id: string; title: string }[] = [];
  if (q && total === 0) {
    suggestions = (await sql.query(
      `SELECT id, title FROM dramas WHERE COALESCE(is_duplicate,0) = 0 AND similarity(title, $1) > 0.15 ORDER BY similarity(title, $1) DESC LIMIT 3`,
      [q]
    )) as { id: string; title: string }[];
  }
  return { dramas: dramas as DramaRow[], total, suggestions };
  })();
}

/** Hidden Gems: highly rated dramas few people have saved — quality without the hype. */
export async function getHiddenGems(limit = 12, hideDm = false): Promise<DramaRow[]> {
  return cached(`gems:${limit}:${hideDm ? 1 : 0}`, async (): Promise<DramaRow[]> => {
  try {
    await ensureSavedTable();
    const dmFilter = hideDm ? `AND (d.alt_source IS NULL OR d.alt_source NOT LIKE 'dailymotion:%')` : "";
    const rows = (await sql.query(
      `SELECT ${CARD_COLS} FROM dramas d
      WHERE COALESCE(d.is_duplicate,0) = 0 AND ${THUMB_OK_D}
        AND d.imdb_wr IS NOT NULL AND d.imdb_votes >= 25 AND d.imdb_votes <= 5000
        AND NOT EXISTS (SELECT 1 FROM saved_dramas s WHERE s.drama_id = d.id)
        ${dmFilter}
      ORDER BY d.imdb_wr DESC
      LIMIT $1`,
      [limit]
    )) as DramaRow[];
    return rows;
  } catch {
    return [];
  }
  })();
}


/** Watchable canonical dramas added in the last 7 days (Monday intake signal). */
export async function getNewThisWeekCount(hideDm = false): Promise<number> {
  return cached(`newweek:${hideDm ? 1 : 0}`, async (): Promise<number> => {
    try {
      const rows = (await sql.query(
        `SELECT COUNT(*) AS c FROM dramas
         WHERE COALESCE(is_duplicate,0) = 0 AND has_videos = 1
           AND scraped_at::timestamp >= NOW() - INTERVAL '7 days'
           ${hideDm ? `AND ${NO_DM}` : ""}`,
        []
      )) as { c: string }[];
      return Number(rows[0]?.c ?? 0);
    } catch {
      return 0;
    }
  })();
}

export interface WatchStats {
  started: number;
  finished: number;
  episodesWatched: number;
  watchSeconds: number;
  activeThisWeek: number;
}

/** Personal watch stats derived from watch_progress (one row per drama). */
export async function getWatchStats(): Promise<WatchStats> {
  const empty: WatchStats = { started: 0, finished: 0, episodesWatched: 0, watchSeconds: 0, activeThisWeek: 0 };
  try {
    const rows = (await sql`
      SELECT
        COUNT(*) AS started,
        COUNT(*) FILTER (WHERE d.episode_count IS NOT NULL AND w.episode >= d.episode_count AND w.duration_seconds > 0 AND w.position_seconds >= 0.95 * w.duration_seconds) AS finished,
        COALESCE(SUM(w.episode - 1 + CASE WHEN w.duration_seconds > 0 THEN w.position_seconds::float / w.duration_seconds ELSE 0 END), 0) AS episodes,
        COALESCE(SUM(CASE WHEN w.duration_seconds > 0 THEN (w.episode - 1) * w.duration_seconds + w.position_seconds ELSE w.position_seconds END), 0) AS seconds,
        COUNT(*) FILTER (WHERE w.updated_at >= NOW() - INTERVAL '7 days') AS active_week
      FROM watch_progress w JOIN dramas d ON d.id = w.drama_id
      WHERE COALESCE(d.is_duplicate,0) = 0
    `) as { started: string; finished: string; episodes: string; seconds: string; active_week: string }[];
    const r = rows[0];
    if (!r) return empty;
    return {
      started: Number(r.started),
      finished: Number(r.finished),
      episodesWatched: Math.round(Number(r.episodes)),
      watchSeconds: Math.round(Number(r.seconds)),
      activeThisWeek: Number(r.active_week),
    };
  } catch {
    return empty;
  }
}
