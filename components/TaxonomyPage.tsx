import {
  getGenres,
  getTropes,
  getPlatforms,
  getExplorePosters,
  hideDailymotion,
} from "@/lib/db";
import { CANONICAL_GENRES, CANONICAL_TROPES } from "@/lib/tag-mapping";
import ExploreClient from "@/components/ExploreClient";

/** Dedicated /genres, /tropes, /platforms index — one section, no scrolling
 *  through the other two to reach it. */
export default async function TaxonomyPage({
  only,
  title,
  blurb,
}: {
  only: "genres" | "tropes" | "platforms";
  title: string;
  blurb: string;
}) {
  const hideDm = hideDailymotion();
  const [genres, tropes, platforms, posters] = await Promise.all([
    getGenres(hideDm),
    getTropes(hideDm),
    getPlatforms(hideDm),
    getExplorePosters(hideDm),
  ]);
  const knownGenres = new Set(genres.map((g) => g.genre));
  const knownTropes = new Set(tropes.map((t) => t.trope));

  return (
    <div className="space-y-10">
      <section>
        <h1 className="text-4xl font-bold sm:text-5xl">{title}</h1>
        <p className="mt-2 text-sm text-muted">{blurb}</p>
      </section>
      <ExploreClient
        only={only}
        genres={genres.map((g) => ({ name: g.genre, c: g.c }))}
        tropes={tropes.map((t) => ({ name: t.trope, c: t.c }))}
        platforms={platforms}
        missingGenres={CANONICAL_GENRES.filter((g) => !knownGenres.has(g))}
        missingTropes={CANONICAL_TROPES.filter((t) => !knownTropes.has(t))}
        posters={posters}
        topTropes={[]}
        topGenres={[]}
        watchedCount={0}
      />
    </div>
  );
}
