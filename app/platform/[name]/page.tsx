import Link from "next/link";
import { notFound } from "next/navigation";
import { browseByPlatform, hideDailymotion } from "@/lib/db";
import { platformLogo, platformInitial, formatPlatform } from "@/lib/platforms";
import DramaCard from "@/components/DramaCard";
import Pagination from "@/components/Pagination";

export const dynamic = "force-dynamic";

const PER_PAGE = 24;

export default async function PlatformPage({
  params,
  searchParams,
}: {
  params: { name: string };
  searchParams: { page?: string };
}) {
  const platform = decodeURIComponent(params.name);
  const page = Math.max(1, parseInt(searchParams.page ?? "1", 10) || 1);
  const { dramas, total, watchable } = await browseByPlatform(
    platform,
    page,
    PER_PAGE,
    hideDailymotion()
  );
  if (total === 0) notFound();

  const logo = platformLogo(platform);
  return (
    <div className="space-y-6">
      <div>
        <Link href="/explore#platforms" className="text-sm text-muted hover:text-primary">
          ← Explore
        </Link>
        <div className="mt-2 flex items-center gap-3">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="h-10 w-10 rounded-lg" />
          ) : (
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-lg font-bold text-white">
              {platformInitial(platform)}
            </span>
          )}
          <h1 className="text-3xl font-bold">{formatPlatform(platform)}</h1>
        </div>
        <p className="mt-1 text-sm text-muted">
          {watchable.toLocaleString()} watchable
          {total > watchable ? ` · ${total.toLocaleString()} total in library` : ""}
        </p>
        <Link
          href={`/browse?platform=${encodeURIComponent(platform)}&videos=1`}
          className="mt-2 inline-block text-sm font-semibold text-primary hover:underline"
        >
          Combine with genres &amp; tropes →
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
        {dramas.map((d) => (
          <DramaCard key={d.id} drama={d} />
        ))}
      </div>
      <Pagination
        page={page}
        total={total}
        perPage={PER_PAGE}
        buildHref={(p) =>
          `/platform/${encodeURIComponent(platform)}${p === 1 ? "" : `?page=${p}`}`
        }
      />
    </div>
  );
}
