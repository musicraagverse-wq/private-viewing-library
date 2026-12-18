import { NextRequest, NextResponse } from "next/server";
import { getDrama } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Drama detail JSON for the Netflix-theme detail modal.
 * GET /api/drama?id=<id>
 */
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }
  let drama;
  try {
    drama = await getDrama(id);
  } catch {
    return NextResponse.json({ error: "db unavailable" }, { status: 503 });
  }
  if (!drama) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const anyDrama = drama as typeof drama & {
    imdb_wr?: number | null;
    imdb_rating?: number | null;
  };
  const out = NextResponse.json({
    id: drama.id,
    title: drama.title,
    poster_url: drama.poster_url,
    synopsis: drama.synopsis,
    platform: drama.platform,
    episode_count: drama.episode_count,
    genres: drama.genres,
    tropes: drama.tropes,
    has_videos: drama.has_videos,
    alt_source: drama.alt_source,
    imdb_wr: anyDrama.imdb_wr ?? null,
    imdb_rating: anyDrama.imdb_rating ?? null,
  });
  // Personal, password-gated site: let the browser cache detail JSON
  // briefly so reopening a modal is instant.
  out.headers.set("Cache-Control", "private, max-age=300, stale-while-revalidate=600");
  return out;
}
