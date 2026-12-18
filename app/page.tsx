import Link from "next/link";
import { cookies } from "next/headers";
import { browseDramas, countDramas, getPlatforms, getContinueWatching, getGenres, getTropes, getTopImdb, getFeaturedDrama, getTrending, getFreshArrivals, getHiddenGems, getDailyPicks, getMyList, getBecauseYouWatched, getHeroPreviewUrls, getSubtitledDramas, getNewThisWeekCount, getWatchStats, browseByGenre, hideDailymotion, COLLECTIONS } from "@/lib/db";
import { dailyShuffle, istDayNumber, istTodayLabel } from "@/lib/daily";
import { isSiteTheme } from "@/lib/theme";
import { MOODS } from "@/lib/moods";
import DramaCard from "@/components/DramaCard";
import Pagination from "@/components/Pagination";
import ContinueWatching from "@/components/ContinueWatching";
import dynamicImport from "next/dynamic";
import SortSelect from "@/components/SortSelect";
import EpRangeSelect from "@/components/EpRangeSelect";
import Hero from "@/components/Hero";
import NetflixHome, { type NetflixHomeData } from "@/components/NetflixHome";
import Rail from "@/components/Rail";
import { platformLogo, platformInitial, formatPlatform, sortPlatforms } from "@/lib/platforms";
import { genreIcon, tropeIcon } from "@/lib/tag-icons";
import { CANONICAL_GENRES, CANONICAL_TROPES } from "@/lib/tag-mapping";

export const dynamic = "force-dynamic";

// Personalized, below-the-fold widgets: load their JS lazily so the home
// page's initial bundle and hydration stay lean.
const TasteQuiz = dynamicImport(() => import("@/components/TasteQuiz"));
const ForYou = dynamicImport(() => import("@/components/ForYou"));

const PER_PAGE = 24;

/** Daily rotation slot — heroes and picks refresh every IST day. */
function rotationSlot() {
  return istDayNumber() % 10;
}

function href(params: Record<string, string | undefined>, overrides: Record<string, string | undefined> = {}) {
  const merged = { ...params, ...overrides };
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(merged)) {
    if (v) qs.set(k, v);
  }
  const s = qs.toString();
  return s ? `/?${s}` : "/";
}

export default async function Home({
  searchParams,
}: {
  searchParams: { q?: string; platform?: string; page?: string; videos?: string; sort?: string; ep?: string };
}) {
  const q = (searchParams.q ?? "").trim();
  const platform = searchParams.platform ?? "";
  const page = Math.max(1, parseInt(searchParams.page ?? "1", 10) || 1);
  const onlyWithVideos = searchParams.videos === "1";
  const sort = searchParams.sort === "rating" ? "rating" : "newest";
  const epRange = (["short", "medium", "long"] as const).includes(searchParams.ep as any)
    ? (searchParams.ep as "short" | "medium" | "long")
    : "";
  const hideDm = hideDailymotion();
  const themeCookie = cookies().get("sd_theme")?.value;
  const isStreamTheme = themeCookie !== "classic";

  let dramas: Awaited<ReturnType<typeof browseDramas>> = [];
  let total = 0;
  let platforms: Awaited<ReturnType<typeof getPlatforms>> = [];
  let continueWatching: Awaited<ReturnType<typeof getContinueWatching>> = [];
  let trending: Awaited<ReturnType<typeof getTrending>> = [];
  let freshArrivals: Awaited<ReturnType<typeof getFreshArrivals>> = [];
  let topImdb: Awaited<ReturnType<typeof getTopImdb>> = [];
  let genres: Awaited<ReturnType<typeof getGenres>> = [];
  let tropes: Awaited<ReturnType<typeof getTropes>> = [];
  let featured: Awaited<ReturnType<typeof getFeaturedDrama>> = null;
  let hiddenGems: Awaited<ReturnType<typeof getHiddenGems>> = [];
  let dailyPicks: Awaited<ReturnType<typeof getDailyPicks>> = [];
  let myList: Awaited<ReturnType<typeof getMyList>> = [];
  let becauseYouWatched: Awaited<ReturnType<typeof getBecauseYouWatched>> = null;
  let newThisWeek = 0;
  let watchStats: Awaited<ReturnType<typeof getWatchStats>> | null = null;
  let netflixData: NetflixHomeData | null = null;
  let dbError = false;

  try {
    [dramas, total, platforms, freshArrivals, genres, tropes, topImdb] = await Promise.all([
      browseDramas({ q, source: "", platform, page, perPage: PER_PAGE, onlyWithVideos, sort, epRange, hideDm }),
      countDramas(q, "", platform, epRange, hideDm),
      getPlatforms(hideDm),
      getFreshArrivals(18, hideDm),
      getGenres(hideDm),
      getTropes(hideDm),
      getTopImdb(20, "weighted", hideDm),
    ]);
    if (!q && !platform && page === 1) {
      // Independent sections — one failing query must not kill the others.
      const [cw, tr, ft, hg, dp, ml, byw, nw, ws] = await Promise.allSettled([
        getContinueWatching(12, hideDm),
        getTrending(18, hideDm),
        getFeaturedDrama(rotationSlot()),
        getHiddenGems(18, hideDm),
        getDailyPicks(18, hideDm),
        getMyList(24),
        getBecauseYouWatched(hideDm),
        getNewThisWeekCount(hideDm),
        getWatchStats(),
      ]);
      newThisWeek = nw.status === "fulfilled" ? nw.value : 0;
      watchStats = ws.status === "fulfilled" ? ws.value : null;
      continueWatching = cw.status === "fulfilled" ? cw.value : [];
      trending = tr.status === "fulfilled" ? tr.value : [];
      featured = ft.status === "fulfilled" ? ft.value : null;
      hiddenGems = hg.status === "fulfilled" ? hg.value : [];
      dailyPicks = dp.status === "fulfilled" ? dp.value : [];
      myList = ml.status === "fulfilled" ? ml.value : [];
      becauseYouWatched = byw.status === "fulfilled" ? byw.value : null;

      // Home shows only dramas with a thumbnail. res.chartdrama.com
      // posters load via the /api/poster proxy (hotlink Referer), so only
      // truly posterless dramas are excluded from home.
      const hasThumb = (d: { poster_url?: string | null }) => !!d.poster_url;
      continueWatching = continueWatching.filter(hasThumb).slice(0, 10);
      trending = trending.filter(hasThumb).slice(0, 12);
      freshArrivals = freshArrivals.filter(hasThumb).slice(0, 12);
      hiddenGems = hiddenGems.filter(hasThumb).slice(0, 12);
      dailyPicks = dailyPicks.filter(hasThumb).slice(0, 14);
      myList = myList.filter(hasThumb).slice(0, 20);
      topImdb = topImdb.filter(hasThumb).slice(0, 12);
      if (becauseYouWatched) {
        const dramas = becauseYouWatched.dramas.filter(hasThumb);
        becauseYouWatched = dramas.length > 0 ? { ...becauseYouWatched, dramas } : null;
      }
      if (featured && !hasThumb(featured)) {
        featured = trending[0] ?? null;
      }

      // Netflix-theme home data (only fetched in that theme): rotating
      // heroes + top genre rows.
      if (isStreamTheme) {
        const slot = rotationSlot();
        // Genre rows rotate daily too: 5 of the top 10 genres, date-seeded.
        const todaysGenres = dailyShuffle(genres.slice(0, 10), 11).slice(0, 5);
        const [h2, h3, genreRowResults] = await Promise.allSettled([
          getFeaturedDrama(slot + 1),
          getFeaturedDrama(slot + 2),
          Promise.all(
            todaysGenres.map(async (g) => ({
              genre: g.genre,
              dramas: (await browseByGenre(g.genre, 1, 30, hideDm)).dramas
                .filter(hasThumb)
                .slice(0, 14),
            }))
          ),
        ]);
        let heroes = [
          featured,
          h2.status === "fulfilled" ? h2.value : null,
          h3.status === "fulfilled" ? h3.value : null,
        ].filter((d): d is NonNullable<typeof d> => !!d && hasThumb(d));
        if (heroes.length === 0) heroes = trending.slice(0, 3);
        const previewUrls = await getHeroPreviewUrls(heroes.map((h) => h.id)).catch(() => ({}));
        const subtitled =
          themeCookie === "viki"
            ? (await getSubtitledDramas(20, hideDm).catch(() => [])).filter(hasThumb).slice(0, 14)
            : [];
        netflixData = {
          heroes,
          previewUrls,
          subtitled,
          continueWatching,
          myList,
          becauseYouWatched,
          dailyPicks,
          dailyLabel: istTodayLabel(),
          trending,
          top10: topImdb.slice(0, 10),
          newThisWeek,
          freshArrivals,
          hiddenGems,
          genreRows:
            genreRowResults.status === "fulfilled"
              ? genreRowResults.value.filter((r) => r.dramas.length >= 4)
              : [],
        };
      }
    }
  } catch {
    dbError = true;
  }

  const base = { q: q || undefined, platform: platform || undefined, videos: onlyWithVideos ? "1" : undefined, sort: sort === "rating" ? "rating" : undefined, ep: epRange || undefined };
  const isHome = !q && !platform && page === 1;

  return (
    <div className="space-y-10">
      {dbError && (
        <div className="callout-info text-center" role="status">
          Busy right now — please refresh in a moment.
        </div>
      )}

      {isHome ? (
        isStreamTheme ? (
          netflixData ? (
            <NetflixHome data={netflixData} theme={isSiteTheme(themeCookie) ? themeCookie : "netflix"} />
          ) : (
            <div className="callout-info text-center" role="status">
              Busy right now — please refresh in a moment.
            </div>
          )
        ) : (
          <>
          {/* Cinematic hero */}
          {featured && <Hero drama={featured} />}

          {/* Continue Watching */}
          {continueWatching.length > 0 && <ContinueWatching items={continueWatching} />}

          {/* Watch stats */}
          {watchStats && watchStats.started > 0 && (
            <section aria-label="Your watch stats">
              <h2 className="mb-3 text-xl font-bold tracking-tight sm:text-2xl">Your Watch Stats</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { label: "Watch time", value: watchStats.watchSeconds >= 86400 ? `${Math.floor(watchStats.watchSeconds / 86400)}d ${Math.round((watchStats.watchSeconds % 86400) / 3600)}h` : `${(watchStats.watchSeconds / 3600).toFixed(1)} hrs` },
                  { label: "Episodes watched", value: watchStats.episodesWatched.toLocaleString() },
                  { label: "Dramas finished", value: watchStats.finished.toLocaleString() },
                  { label: "Active this week", value: `${watchStats.activeThisWeek.toLocaleString()} ${watchStats.activeThisWeek === 1 ? "drama" : "dramas"}` },
                ].map((st) => (
                  <div key={st.label} className="rounded-2xl border border-border bg-surface p-4">
                    <p className="text-2xl font-extrabold text-primary">{st.value}</p>
                    <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-muted">{st.label}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* My List */}
          {myList.length > 0 && (
            <Rail title="My List" href="/favourites">
              {myList.map((d) => (
                <DramaCard key={d.id} drama={d} fixedWidth />
              ))}
            </Rail>
          )}

          {/* Because you watched */}
          {becauseYouWatched && becauseYouWatched.dramas.length > 0 && (
            <Rail title={`Because you watched “${becauseYouWatched.sourceTitle}”`}>
              {becauseYouWatched.dramas.map((d) => (
                <DramaCard key={d.id} drama={d} fixedWidth />
              ))}
            </Rail>
          )}

          {/* Today's Picks — refreshes every day */}
          {dailyPicks.length > 0 && (
            <Rail title="Today's Picks" subtitle={istTodayLabel()}>
              {dailyPicks.map((d) => (
                <DramaCard key={d.id} drama={d} fixedWidth />
              ))}
            </Rail>
          )}

          {/* Top 10 — Netflix-style numerals */}
          {topImdb.length > 0 && (
            <Rail title="Top 10 Series Today" href="/top-imdb">
              {topImdb.slice(0, 10).map((d, i) => (
                <div key={d.id} className="flex shrink-0 items-end">
                  <span
                    aria-hidden="true"
                    className={`z-0 font-black leading-[0.78] text-transparent ${i === 9 ? "-mr-6 tracking-tighter" : "-mr-3"} text-[clamp(90px,13vw,150px)] [-webkit-text-stroke:3px_rgb(var(--c-primary))]`}
                  >
                    {i + 1}
                  </span>
                  <div className="z-10 w-28 sm:w-32">
                    <DramaCard drama={d} />
                  </div>
                </div>
              ))}
            </Rail>
          )}

          {/* Taste quiz — cold-start personalization */}
          <TasteQuiz tropes={tropes} />

          {/* For You — personalized rows */}
          <ForYou />

          {/* Trending — most-saved (real signal) */}
          {trending.length > 0 && (
            <Rail title="Trending Now" href="/explore">
              {trending.map((d) => (
                <DramaCard key={d.id} drama={d} fixedWidth />
              ))}
            </Rail>
          )}

          {/* Browse by Mood */}
          <section aria-label="Browse by mood" id="moods" className="scroll-mt-24">
            <div className="mb-4 flex items-baseline justify-between">
              <h2 className="text-xl font-bold tracking-tight sm:text-2xl">Watch by Mood</h2>
            </div>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              {MOODS.map((m) => (
                <Link
                  key={m.slug}
                  href={`/mood/${m.slug}`}
                  className="card-hover group rounded-2xl border border-border bg-surface p-5 text-center"
                >
                  <div className="text-3xl" aria-hidden="true">{m.icon}</div>
                  <h3 className="mt-2 text-sm font-bold text-text group-hover:text-primary">{m.title}</h3>
                </Link>
              ))}
            </div>
          </section>

          {/* Curated collections — editorial */}
          <section aria-label="Curated collections" id="collections" className="scroll-mt-24">
            <div className="mb-4 flex items-baseline justify-between">
              <h2 className="text-xl font-bold tracking-tight sm:text-2xl">Curated Collections</h2>
              <Link href="/explore" className="shrink-0 text-sm font-semibold text-primary hover:underline">
                View all →
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {COLLECTIONS.map((c) => (
                <Link
                  key={c.slug}
                  href={`/collection/${c.slug}`}
                  className="card-hover group overflow-hidden rounded-2xl border border-border bg-surface p-5"
                >
                  <div className="text-3xl" aria-hidden="true">{c.icon}</div>
                  <h3 className="mt-3 text-lg font-bold text-text group-hover:text-primary">{c.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted">{c.description}</p>
                  <p className="mt-3 border-l-2 border-primary/50 pl-3 text-sm italic leading-relaxed text-text/80">
                    {c.note}
                  </p>
                  <span className="mt-3 inline-block text-sm font-semibold text-primary">
                    Explore →
                  </span>
                </Link>
              ))}
            </div>
          </section>

          {/* Top rated */}
          {topImdb.length > 0 && (
            <Rail title="Top Rated" href="/top-imdb">
              {topImdb.slice(0, 12).map((d, i) => (
                <div key={d.id} className="relative w-36 shrink-0 sm:w-40">
                  <span className="absolute left-2 top-2 z-10 rounded-md bg-primary px-2 py-0.5 text-sm font-extrabold text-white" aria-label={`Rank ${i + 1}`}>
                    {i + 1}
                  </span>
                  <DramaCard drama={d} fixedWidth />
                </div>
              ))}
            </Rail>
          )}

          {/* New arrivals */}
          {freshArrivals.length > 0 && (
            <Rail title="New Arrivals" subtitle={newThisWeek > 0 ? `${newThisWeek.toLocaleString()} added this week` : undefined} href="/new">
              {freshArrivals.map((d) => (
                <DramaCard key={d.id} drama={d} fixedWidth />
              ))}
            </Rail>
          )}

          {/* Hidden gems — highly rated, rarely saved */}
          {hiddenGems.length > 0 && (
            <Rail title="Hidden Gems" subtitle="Highly rated dramas flying under the radar" href="/top-imdb">
              {hiddenGems.map((d) => (
                <DramaCard key={d.id} drama={d} fixedWidth />
              ))}
            </Rail>
          )}

          {/* Browse by Trope */}
          <section aria-label="Browse by trope">
            <h2 className="mb-4 text-xl font-bold tracking-tight sm:text-2xl">Browse by Trope</h2>
            <div className="flex flex-wrap gap-2">
              {tropes.slice(0, 20).map((t) => {
                const icon = tropeIcon(t.trope);
                return (
                  <Link
                    key={t.trope}
                    href={`/trope/${encodeURIComponent(t.trope)}`}
                    className="flex items-center gap-1.5 rounded-full border border-border bg-surface px-4 py-2 text-sm font-semibold hover:border-primary hover:text-primary"
                  >
                    {icon && <span aria-hidden="true">{icon}</span>}
                    {t.trope} <span className="text-muted">({t.c.toLocaleString()})</span>
                  </Link>
                );
              })}
            </div>
            <Link href="/explore#tropes" className="mt-3 inline-block text-sm font-semibold text-primary hover:underline">
              View all {CANONICAL_TROPES.length} tropes →
            </Link>
          </section>

          {/* Browse by Genre */}
          <section aria-label="Browse by genre">
            <h2 className="mb-4 text-xl font-bold tracking-tight sm:text-2xl">Browse by Genre</h2>
            <div className="flex flex-wrap gap-2">
              {genres.slice(0, 20).map((g) => {
                const icon = genreIcon(g.genre);
                return (
                  <Link
                    key={g.genre}
                    href={`/genre/${encodeURIComponent(g.genre)}`}
                    className="flex items-center gap-1.5 rounded-full border border-border bg-surface px-4 py-2 text-sm font-semibold hover:border-primary hover:text-primary"
                  >
                    {icon && <span aria-hidden="true">{icon}</span>}
                    {g.genre} <span className="text-muted">({g.c.toLocaleString()})</span>
                  </Link>
                );
              })}
            </div>
            <Link href="/explore#genres" className="mt-3 inline-block text-sm font-semibold text-primary hover:underline">
              View all {CANONICAL_GENRES.length} genres →
            </Link>
          </section>

          {/* Browse by Platform */}
          <section aria-label="Browse by platform">
            <h2 className="mb-4 text-xl font-bold tracking-tight sm:text-2xl">Browse by Platform</h2>
            <div className="flex flex-wrap gap-2">
              {sortPlatforms(platforms).slice(0, 20).map((p) => {
                const logo = platformLogo(p.platform);
                return (
                  <Link
                    key={p.platform}
                    href={href(base, { platform: p.platform, page: undefined })}
                    className="flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 text-sm font-semibold hover:border-primary hover:text-primary"
                  >
                    {logo ? (
                      <img src={logo} alt="" className="h-4 w-4 rounded-sm" loading="lazy" />
                    ) : (
                      <span className="flex h-4 w-4 items-center justify-center rounded-sm bg-primary text-[10px] font-bold text-white" aria-hidden="true">
                        {platformInitial(p.platform)}
                      </span>
                    )}
                    {formatPlatform(p.platform)} <span className="text-muted">({p.c.toLocaleString()})</span>
                  </Link>
                );
              })}
            </div>
          </section>
          </>
        )
      ) : (
        <>
          {/* Search/Browse results */}
          <section aria-label="Search results">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-2xl font-bold">
                {q ? `Results for "${q}"` : platform ? formatPlatform(platform) : "All Dramas"}
                <span className="ml-2 text-sm font-normal text-muted">({total.toLocaleString()})</span>
              </h2>
              <div className="flex items-center gap-2">
                <SortSelect value={sort} />
                <EpRangeSelect value={epRange} />
                <Link
                  href={href(base, { videos: onlyWithVideos ? undefined : "1", page: undefined })}
                  className={`rounded-full border px-4 py-1.5 text-xs font-bold ${onlyWithVideos ? "border-primary bg-primary/10 text-primary" : "border-border text-muted hover:text-primary"}`}
                >
                  ▶ Watchable only
                </Link>
              </div>
            </div>
            {platform && (
              <div className="mb-4">
                <Link href="/" className="text-sm text-primary hover:underline">← Clear filter</Link>
              </div>
            )}
            {dramas.length === 0 && !dbError ? (
              <div className="rounded-lg border border-border bg-surface p-10 text-center">
                <p className="text-base font-semibold text-text">No dramas found</p>
                <p className="mx-auto mt-2 max-w-md text-sm text-muted">
                  {q
                    ? `Nothing matches "${q}". Try a different title, an actor's name, or browse by trope or genre instead.`
                    : "Try clearing the filters or browsing a different platform."}
                </p>
                <Link href="/" className="mt-4 inline-block rounded-full bg-primary px-6 py-2 text-sm font-bold text-white hover:bg-primaryhover">
                  Browse all dramas
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                {dramas.map((d) => (
                  <DramaCard key={d.id} drama={d} />
                ))}
              </div>
            )}
            <Pagination page={page} total={total} perPage={PER_PAGE} buildHref={(p) => href(base, { page: p === 1 ? undefined : String(p) })} />
          </section>
        </>
      )}
    </div>
  );
}
