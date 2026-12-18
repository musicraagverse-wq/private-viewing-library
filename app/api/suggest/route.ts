import { NextRequest, NextResponse } from "next/server";
import { browseDramas, hideDailymotion } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Lightweight typeahead: top title matches for the search box. */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  if (q.length < 2) return NextResponse.json({ results: [] });
  try {
    const dramas = await browseDramas({ q, source: "", platform: "", page: 1, perPage: 6, onlyWithVideos: false, hideDm: hideDailymotion() });
    return NextResponse.json(
      {
        results: dramas.map((d) => ({
          id: d.id,
          title: d.title,
          poster_url: d.poster_url,
          episode_count: d.episode_count,
        })),
      },
      { headers: { "Cache-Control": "private, max-age=60" } }
    );
  } catch {
    return NextResponse.json({ results: [] });
  }
}
