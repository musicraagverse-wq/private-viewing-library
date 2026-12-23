"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Poster } from "@/components/Poster";
import { platformLogo, platformInitial, formatPlatform, sortPlatforms } from "@/lib/platforms";
import { genreIcon, tropeIcon } from "@/lib/tag-icons";

type TagItem = { name: string; c: number };
type PlatformItem = { platform: string; c: number };

const chip =
  "rounded-full border border-border bg-surface px-4 py-2 text-sm font-semibold text-text transition hover:border-primary hover:text-primary";
const zeroChip =
  "flex items-center gap-1.5 rounded-full border border-border bg-surface px-4 py-2 text-sm font-semibold text-muted opacity-60";

const TILE_COUNT = 12;

function Tile({
  href,
  label,
  count,
  poster,
  icon,
}: {
  href: string;
  label: string;
  count: number;
  poster?: string;
  icon?: string | null;
}) {
  return (
    <Link
      href={href}
      className="group relative block overflow-hidden rounded-xl border border-border bg-surface"
    >
      <div className="relative aspect-[16/10] w-full">
        <Poster title={label} posterUrl={poster ?? null} fillMode="blur" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-3">
          <div className="flex items-center gap-1.5 text-sm font-bold text-white sm:text-base">
            {icon && <span aria-hidden="true">{icon}</span>}
            <span className="line-clamp-1">{label}</span>
          </div>
          <div className="text-xs font-semibold text-white/75">
            {count.toLocaleString()} watchable
          </div>
        </div>
      </div>
    </Link>
  );
}

function Section({
  id,
  title,
  blurb,
  tiles,
  chips,
  zeroLabels,
  showZero,
}: {
  id: string;
  title: string;
  blurb?: string;
  tiles: React.ReactNode;
  chips: React.ReactNode;
  zeroLabels: string[];
  showZero: boolean;
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="text-2xl font-bold">{title}</h2>
      {blurb && <p className="mb-4 mt-1 text-sm text-muted">{blurb}</p>}
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {tiles}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {chips}
        {showZero &&
          zeroLabels.map((g) => (
            <span
              key={g}
              title="No watchable titles yet — part of the catalogue, fills in as dramas are tagged"
              className={zeroChip}
            >
              {g} <span>(0)</span>
            </span>
          ))}
      </div>
    </section>
  );
}

export default function ExploreClient({
  genres,
  tropes,
  platforms,
  missingGenres,
  missingTropes,
  posters,
  topTropes,
  topGenres,
  watchedCount,
  only,
}: {
  genres: TagItem[];
  tropes: TagItem[];
  platforms: PlatformItem[];
  missingGenres: string[];
  missingTropes: string[];
  posters: {
    genres: Record<string, string>;
    tropes: Record<string, string>;
    platforms: Record<string, string>;
  };
  topTropes: { name: string; score: number }[];
  topGenres: { name: string; score: number }[];
  watchedCount: number;
  /** Dedicated /genres, /tropes, /platforms pages render one section only. */
  only?: "genres" | "tropes" | "platforms";
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"count" | "az">("count");
  const [showZero, setShowZero] = useState(false);
  const [pickGenre, setPickGenre] = useState<string[]>([]);
  const [pickTrope, setPickTrope] = useState<string[]>([]);
  const [pickPlatform, setPickPlatform] = useState<string[]>([]);

  const q = query.trim().toLowerCase();
  const match = (name: string) => !q || name.toLowerCase().includes(q);
  const sorted = <T extends { name: string; c: number }>(items: T[]): T[] =>
    sort === "az"
      ? [...items].sort((a, b) => a.name.localeCompare(b.name))
      : [...items].sort((a, b) => b.c - a.c);

  const gItems = useMemo(() => sorted(genres.filter((g) => match(g.name))), [genres, q, sort]);
  const tItems = useMemo(() => sorted(tropes.filter((t) => match(t.name))), [tropes, q, sort]);
  const pItems = useMemo(() => {
    const base = platforms.filter((p) => match(formatPlatform(p.platform)) || match(p.platform));
    return sort === "az"
      ? [...base].sort((a, b) => formatPlatform(a.platform).localeCompare(formatPlatform(b.platform)))
      : sortPlatforms(base);
  }, [platforms, q, sort]);

  const toggle = (
    list: string[],
    set: (v: string[]) => void,
    value: string
  ) => set(list.includes(value) ? list.filter((v) => v !== value) : [...list, value].slice(0, 6));

  const combineHref = useMemo(() => {
    const params = new URLSearchParams();
    if (pickGenre.length) params.set("genre", pickGenre.join(","));
    if (pickTrope.length) params.set("trope", pickTrope.join(","));
    if (pickPlatform.length) params.set("platform", pickPlatform.join(","));
    params.set("videos", "1");
    return `/browse?${params.toString()}`;
  }, [pickGenre, pickTrope, pickPlatform]);
  const pickCount = pickGenre.length + pickTrope.length + pickPlatform.length;

  const picker = (
    label: string,
    options: { value: string; label: string }[],
    picked: string[],
    set: (v: string[]) => void
  ) => (
    <div>
      <label className="mb-1 block text-xs font-semibold text-muted">{label}</label>
      <select
        value=""
        onChange={(e) => e.target.value && toggle(picked, set, e.target.value)}
        className="w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
      >
        <option value="">Add {label.toLowerCase()}…</option>
        {options
          .filter((o) => !picked.includes(o.value))
          .map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
      </select>
      {picked.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {picked.map((v) => (
            <button
              key={v}
              onClick={() => toggle(picked, set, v)}
              className="flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-semibold text-primary"
            >
              {options.find((o) => o.value === v)?.label ?? v} <span aria-hidden="true">✕</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-10">
      {/* Search / sort / zero toggle */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={only ? `Search ${only}…` : "Search genres, tropes, platforms…"}
          className="min-w-56 flex-1 rounded-full border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-muted focus:border-primary focus:outline-none"
        />
        <div className="flex overflow-hidden rounded-full border border-border">
          {(
            [
              ["count", "Most titles"],
              ["az", "A–Z"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              onClick={() => setSort(value)}
              aria-pressed={sort === value}
              className={`px-4 py-2.5 text-sm font-semibold transition ${
                sort === value ? "bg-primary text-white" : "bg-surface text-muted hover:text-primary"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          onClick={() => setShowZero(!showZero)}
          aria-pressed={showZero}
          className={`rounded-full border px-4 py-2.5 text-sm font-semibold transition ${
            showZero
              ? "border-primary bg-primary/15 text-primary"
              : "border-border bg-surface text-muted hover:text-primary"
          }`}
        >
          Empty labels {showZero ? "shown" : "hidden"}
        </button>
      </div>

      {/* Your top tropes */}
      {!only && watchedCount >= 3 && (topTropes.length > 0 || topGenres.length > 0) && (
        <section>
          <h2 className="text-2xl font-bold">Your top tropes</h2>
          <p className="mb-4 mt-1 text-sm text-muted">
            From the {watchedCount.toLocaleString()} dramas you&apos;ve started — weighted by episodes watched.
          </p>
          <div className="flex flex-wrap gap-2">
            {topTropes.map((t) => (
              <Link
                key={t.name}
                href={`/trope/${encodeURIComponent(t.name)}`}
                className={`${chip} flex items-center gap-1.5`}
              >
                {tropeIcon(t.name) && <span>{tropeIcon(t.name)}</span>}
                {t.name}
              </Link>
            ))}
            {topGenres.map((g) => (
              <Link
                key={g.name}
                href={`/genre/${encodeURIComponent(g.name)}`}
                className={`${chip} flex items-center gap-1.5`}
              >
                {genreIcon(g.name) && <span>{genreIcon(g.name)}</span>}
                {g.name}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Combine filters */}
      {!only && (
      <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
        <h2 className="text-xl font-bold">Combine filters</h2>
        <p className="mb-4 mt-1 text-sm text-muted">
          Stack genres, tropes and platforms — matches any pick inside a group, all groups together. Watchable titles only.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          {picker(
            "Genres",
            genres.map((g) => ({ value: g.name, label: `${g.name} (${g.c.toLocaleString()})` })),
            pickGenre,
            setPickGenre
          )}
          {picker(
            "Tropes",
            tropes.map((t) => ({ value: t.name, label: `${t.name} (${t.c.toLocaleString()})` })),
            pickTrope,
            setPickTrope
          )}
          {picker(
            "Platforms",
            platforms.map((p) => ({
              value: p.platform,
              label: `${formatPlatform(p.platform)} (${p.c.toLocaleString()})`,
            })),
            pickPlatform,
            setPickPlatform
          )}
        </div>
        <div className="mt-4 flex items-center gap-3">
          <Link
            href={combineHref}
            aria-disabled={pickCount === 0}
            className={`rounded-full px-6 py-2.5 text-sm font-bold text-white transition ${
              pickCount === 0 ? "pointer-events-none bg-muted/50" : "bg-primary hover:bg-primaryhover"
            }`}
          >
            Show matches{pickCount > 0 ? ` (${pickCount} picked)` : ""}
          </Link>
          {pickCount > 0 && (
            <button
              onClick={() => {
                setPickGenre([]);
                setPickTrope([]);
                setPickPlatform([]);
              }}
              className="text-xs font-semibold text-muted underline hover:text-primary"
            >
              Clear picks
            </button>
          )}
        </div>
      </section>
      )}

      {(!only || only === "genres") && (
      <Section
        id="genres"
        title="Genres"
        blurb="Counts are watchable titles — every number plays."
        zeroLabels={missingGenres.filter(match)}
        showZero={showZero}
        tiles={gItems.slice(0, TILE_COUNT).map((g) => (
          <Tile
            key={g.name}
            href={`/genre/${encodeURIComponent(g.name)}`}
            label={g.name}
            count={g.c}
            poster={posters.genres[g.name]}
            icon={genreIcon(g.name)}
          />
        ))}
        chips={gItems.slice(TILE_COUNT).map((g) => (
          <Link
            key={g.name}
            href={`/genre/${encodeURIComponent(g.name)}`}
            className={`${chip} flex items-center gap-1.5`}
          >
            {genreIcon(g.name) && <span>{genreIcon(g.name)}</span>}
            {g.name} <span className="text-muted">({g.c.toLocaleString()})</span>
          </Link>
        ))}
      />

      )}

      {(!only || only === "platforms") && (
      <Section
        id="platforms"
        title="Platforms"
        blurb="The app each drama originally comes from."
        zeroLabels={[]}
        showZero={false}
        tiles={pItems.slice(0, TILE_COUNT).map((p) => (
          <Tile
            key={p.platform}
            href={`/platform/${encodeURIComponent(p.platform)}`}
            label={formatPlatform(p.platform)}
            count={p.c}
            poster={posters.platforms[p.platform]}
          />
        ))}
        chips={pItems.slice(TILE_COUNT).map((p) => {
          const logo = platformLogo(p.platform);
          return (
            <Link
              key={p.platform}
              href={`/platform/${encodeURIComponent(p.platform)}`}
              className={`${chip} flex items-center gap-2`}
            >
              {logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logo} alt="" className="h-4 w-4 rounded-sm" loading="lazy" />
              ) : (
                <span className="flex h-4 w-4 items-center justify-center rounded-sm bg-primary text-[10px] font-bold text-white">
                  {platformInitial(p.platform)}
                </span>
              )}
              {formatPlatform(p.platform)} <span className="text-muted">({p.c.toLocaleString()})</span>
            </Link>
          );
        })}
      />

      )}

      {(!only || only === "tropes") && (
      <Section
        id="tropes"
        title="Tropes"
        blurb="The classic drama formulas — spotted in titles & synopses."
        zeroLabels={missingTropes.filter(match)}
        showZero={showZero}
        tiles={tItems.slice(0, TILE_COUNT).map((t) => (
          <Tile
            key={t.name}
            href={`/trope/${encodeURIComponent(t.name)}`}
            label={t.name}
            count={t.c}
            poster={posters.tropes[t.name]}
            icon={tropeIcon(t.name)}
          />
        ))}
        chips={tItems.slice(TILE_COUNT).map((t) => (
          <Link
            key={t.name}
            href={`/trope/${encodeURIComponent(t.name)}`}
            className={`${chip} flex items-center gap-1.5`}
          >
            {tropeIcon(t.name) && <span>{tropeIcon(t.name)}</span>}
            {t.name} <span className="text-muted">({t.c.toLocaleString()})</span>
          </Link>
        ))}
      />

      )}

      {q && gItems.length === 0 && tItems.length === 0 && pItems.length === 0 && (
        <p className="text-sm text-muted">
          Nothing matches “{query}” in genres, tropes or platforms.
        </p>
      )}
    </div>
  );
}
