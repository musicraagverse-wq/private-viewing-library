import { getSavedDramas, getSavedIds, getWatchStats } from "@/lib/db";
import DramaCard from "@/components/DramaCard";
import Pagination from "@/components/Pagination";
import ShareButton from "@/components/ShareButton";

export const dynamic = "force-dynamic";

const PER_PAGE = 24;

export default async function FavouritesPage({
  searchParams,
}: {
  searchParams?: { page?: string };
}) {
  const page = Math.max(1, parseInt(searchParams?.page ?? "1", 10) || 1);
  const [{ dramas, total }, saved, stats] = await Promise.all([
    getSavedDramas("favourite", page, PER_PAGE),
    getSavedIds(),
    getWatchStats(),
  ]);

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold sm:text-4xl">♥ Favourites</h1>
          <p className="mt-2 text-sm text-muted">
            {total === 0
              ? "Nothing saved yet — tap the ♥ on any drama tile to add it here."
              : `${total.toLocaleString()} saved ${total === 1 ? "drama" : "dramas"}`}
          </p>
        </div>
        <ShareButton dramaIds={saved.favourite} label="Favourites" />
      </div>

      {stats.started > 0 && (
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: "Watch time", value: stats.watchSeconds >= 86400 ? `${Math.floor(stats.watchSeconds / 86400)}d ${Math.round((stats.watchSeconds % 86400) / 3600)}h` : `${(stats.watchSeconds / 3600).toFixed(1)} hrs` },
            { label: "Episodes watched", value: stats.episodesWatched.toLocaleString() },
            { label: "Dramas finished", value: stats.finished.toLocaleString() },
            { label: "Active this week", value: `${stats.activeThisWeek.toLocaleString()} ${stats.activeThisWeek === 1 ? "drama" : "dramas"}` },
          ].map((st) => (
            <div key={st.label} className="rounded-2xl border border-border bg-surface p-4">
              <p className="text-2xl font-extrabold text-primary">{st.value}</p>
              <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-muted">{st.label}</p>
            </div>
          ))}
        </div>
      )}

      {dramas.length > 0 ? (
        <>
          <div className="mt-6 grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
            {dramas.map((d) => (
              <DramaCard key={d.id} drama={d} />
            ))}
          </div>
          <div className="mt-8">
            <Pagination page={page} total={total} perPage={PER_PAGE} buildHref={(p) => `/favourites?page=${p}`} />
          </div>
        </>
      ) : null}
    </div>
  );
}
