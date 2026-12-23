import Link from "next/link";
import {
  getGenres,
  getTropes,
  getPlatforms,
  getExplorePosters,
  getUserTopTags,
  hideDailymotion,
  COLLECTIONS,
} from "@/lib/db";
import { CANONICAL_GENRES, CANONICAL_TROPES } from "@/lib/tag-mapping";
import ExploreClient from "@/components/ExploreClient";

export const dynamic = "force-dynamic";

export default async function ExplorePage() {
  const hideDm = hideDailymotion();
  const [genres, tropes, platforms, posters, topTags] = await Promise.all([
    getGenres(hideDm),
    getTropes(hideDm),
    getPlatforms(hideDm),
    getExplorePosters(hideDm),
    getUserTopTags(),
  ]);
  // Canonical labels with no watchable dramas yet are part of the catalogue —
  // hidden behind the "Empty labels" toggle in the client.
  const knownGenres = new Set(genres.map((g) => g.genre));
  const missingGenres = CANONICAL_GENRES.filter((g) => !knownGenres.has(g));
  const knownTropes = new Set(tropes.map((t) => t.trope));
  const missingTropes = CANONICAL_TROPES.filter((t) => !knownTropes.has(t));

  return (
    <div className="space-y-10">
      <section>
        <h1 className="text-4xl font-bold sm:text-5xl">Explore</h1>
        <p className="mt-2 text-sm text-muted">
          Browse by genre, platform, or trope — counts are watchable titles only.
        </p>
      </section>

      <section>
        <h2 className="mb-4 text-2xl font-bold">Curated Collections</h2>
        <p className="mb-4 text-sm text-muted">
          Hand-picked themes from your personal collection.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {COLLECTIONS.map((c) => (
            <Link
              key={c.slug}
              href={`/collection/${c.slug}`}
              className="card-hover rounded-xl border border-border bg-surface p-5"
            >
              <div className="text-3xl">{c.icon}</div>
              <h3 className="mt-2 text-lg font-bold text-primary">{c.title}</h3>
              <p className="mt-1 text-xs text-muted">{c.description}</p>
            </Link>
          ))}
        </div>
      </section>

      <ExploreClient
        genres={genres.map((g) => ({ name: g.genre, c: g.c }))}
        tropes={tropes.map((t) => ({ name: t.trope, c: t.c }))}
        platforms={platforms}
        missingGenres={missingGenres}
        missingTropes={missingTropes}
        posters={posters}
        topTropes={topTags.tropes}
        topGenres={topTags.genres}
        watchedCount={topTags.watched}
      />
    </div>
  );
}
