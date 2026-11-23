import { browseFiltered, hideDailymotion, type FilterOpts } from "@/lib/db";
import DramaCard from "@/components/DramaCard";
import Pagination from "@/components/Pagination";
import Link from "next/link";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "With Subtitles",
  description: "Short dramas with subtitle tracks, including English — browse every title you can watch with subtitles.",
};

const PER_PAGE = 24;

export default async function SubtitlesPage({
  searchParams,
}: {
  searchParams: Record<string, string | undefined>;
}) {
  const sort = (["newest", "rating", "az", "za"] as const).includes(searchParams.sort as any)
    ? (searchParams.sort as FilterOpts["sort"])
    : "newest";
  const page = Math.max(1, parseInt(searchParams.page ?? "1", 10) || 1);

  const opts: FilterOpts = {
    q: "",
    genre: "",
    trope: "",
    platform: "",
    minRating: 0,
    epRange: "",
    onlyWithVideos: true,
    onlyWithSubtitles: true,
    sort,
    page,
    perPage: PER_PAGE,
    hideDm: hideDailymotion(),
  };

  let dramas: Awaited<ReturnType<typeof browseFiltered>>["dramas"] = [];
  let total = 0;
  let dbError = false;
  try {
    const result = await browseFiltered(opts);
    dramas = result.dramas;
    total = result.total;
  } catch {
    dbError = true;
  }

  const sortHref = (s: string) => {
    const params = new URLSearchParams();
    if (s !== "newest") params.set("sort", s);
    const q = params.toString();
    return `/subtitles${q ? `?${q}` : ""}`;
  };

  const buildHref = (p: number) => {
    const params = new URLSearchParams();
    if (sort !== "newest") params.set("sort", sort);
    if (p > 1) params.set("page", String(p));
    const s = params.toString();
    return `/subtitles${s ? `?${s}` : ""}`;
  };

  return (
    <div className="space-y-6">
      <div>
        <Link href="/explore" className="text-sm text-muted hover:text-primary">← Explore</Link>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">With Subtitles</h1>
        <p className="mt-1 text-sm text-muted">
          {dbError
            ? "Database is busy — please refresh in a moment."
            : `${total.toLocaleString()} titles with subtitle tracks, including English`}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {(["newest", "rating", "az", "za"] as const).map((s) => (
          <Link
            key={s}
            href={sortHref(s)}
            className={`rounded-full border px-4 py-2 text-sm font-semibold capitalize ${
              s === sort
                ? "border-primary bg-primary text-white"
                : "border-border bg-surface text-text hover:border-primary hover:text-primary"
            }`}
          >
            {s === "newest" ? "Newest" : s === "rating" ? "Top rated" : s === "az" ? "A–Z" : "Z–A"}
          </Link>
        ))}
      </div>

      {dramas.length === 0 && !dbError ? (
        <div className="rounded-2xl border border-border bg-surface p-10 text-center">
          <p className="text-muted">No subtitled titles yet — the subtitle scan is still running. Check back soon.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {dramas.map((d) => (
              <DramaCard key={d.id} drama={d} />
            ))}
          </div>
          <Pagination page={page} total={total} perPage={PER_PAGE} buildHref={buildHref} />
        </>
      )}
    </div>
  );
}
