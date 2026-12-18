"use client";

import { useCallback, useContext, createContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Poster } from "./Poster";
import { SaveButtons } from "./SavedLists";
import { useProgress } from "./Progress";
import { resolveStream, isResolvableSource, isVibeShortMapped } from "@/lib/stream";
import type Hls from "hls.js";
import { formatPlatform } from "@/lib/platforms";
import { themeMeta, type SiteTheme } from "@/lib/theme";
import { canonicalizeTagList } from "@/lib/tag-mapping";
import type { DramaRow } from "@/lib/types";

type ContinueItem = DramaRow & {
  episode: number;
  position_seconds: number;
  duration_seconds: number | null;
};

/** Minimal card shape (TopImdbEntry rows carry only these fields). */
export interface CardDrama {
  id: string;
  title: string;
  poster_url: string | null;
  episode_count: number | null;
  platform: string | null;
  has_videos: number;
  alt_source: string | null;
  genres?: string | null;
  has_subtitles?: number | null;
}

/** Active stream theme, for per-theme card badges/labels. */
const NfThemeCtx = createContext<SiteTheme>("netflix");

export interface NetflixHomeData {
  heroes: DramaRow[];
  previewUrls: Record<string, { url: string; format: "hls" | "mp4" } | null>;
  continueWatching: ContinueItem[];
  myList: DramaRow[];
  becauseYouWatched: { sourceTitle: string; sourceId: string; dramas: DramaRow[] } | null;
  dailyPicks: DramaRow[];
  dailyLabel: string;
  trending: DramaRow[];
  top10: CardDrama[];
  freshArrivals: DramaRow[];
  hiddenGems: DramaRow[];
  genreRows: { genre: string; dramas: DramaRow[] }[];
  subtitled?: DramaRow[];
}

interface DramaDetail {
  id: string;
  title: string;
  poster_url: string | null;
  synopsis: string | null;
  platform: string | null;
  episode_count: number;
  genres: string | null;
  tropes: string | null;
  has_videos: number;
  imdb_wr: number | null;
  imdb_rating: number | null;
}

function parseTags(raw: string | null, kind: "genre" | "trope"): string[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return canonicalizeTagList(list, kind).map((t) => t.canonical);
  } catch {
    return [];
  }
}

function genreLine(d: { genres?: string | null }): string {
  return parseTags(d.genres ?? null, "genre").slice(0, 3).join(" • ");
}

function watchHref(id: string, ep: number) {
  return `/watch/${encodeURIComponent(id)}/${ep}`;
}

/** Session cache for modal details — reopening a drama is instant. */
const detailCache = new Map<string, DramaDetail>();
const detailInflight = new Map<string, Promise<DramaDetail>>();

function fetchDetail(id: string): Promise<DramaDetail> {
  const hit = detailCache.get(id);
  if (hit) return Promise.resolve(hit);
  const pending = detailInflight.get(id);
  if (pending) return pending;
  const p = fetch(`/api/drama?id=${encodeURIComponent(id)}`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error("bad"))))
    .then((d: DramaDetail) => {
      detailCache.set(id, d);
      detailInflight.delete(id);
      return d;
    })
    .catch((e) => {
      detailInflight.delete(id);
      throw e;
    });
  detailInflight.set(id, p);
  return p;
}

/** Warm the cache on hover/focus intent so the modal opens with data. */
function prefetchDetail(id: string) {
  if (!detailCache.has(id)) fetchDetail(id).catch(() => {});
}

function NfCard({
  drama,
  resumeEp,
  progress,
  onOpen,
  fluid = false,
}: {
  drama: CardDrama;
  resumeEp?: number;
  progress?: number;
  onOpen: (id: string) => void;
  fluid?: boolean;
}) {
  const router = useRouter();
  const nfTheme = useContext(NfThemeCtx);
  const ep = resumeEp ?? 1;
  const ctxProgress = useProgress(drama.id);
  const shownProgress = progress ?? (ctxProgress != null ? ctxProgress * 100 : undefined);
  return (
    <div
      className={`group relative ${fluid ? "w-full" : "w-36 shrink-0 sm:w-44"}`}
      onMouseEnter={() => prefetchDetail(drama.id)}
      onFocus={() => prefetchDetail(drama.id)}
    >
      <div
        className="nf-card relative aspect-[3/4] cursor-pointer overflow-hidden rounded-md transition duration-300 group-hover:z-20 group-hover:scale-[1.12] group-hover:shadow-[0_16px_44px_rgba(0,0,0,0.85)] group-focus-within:z-20 group-focus-within:scale-[1.12]"
        onClick={() => onOpen(drama.id)}
      >
        <Poster
          title={drama.title}
          posterUrl={drama.poster_url}
          className="h-full w-full"
          sizes="(max-width: 640px) 144px, 176px"
        />
        {drama.has_videos ? (
          <span className="nf-free-badge absolute left-1.5 top-1.5 rounded bg-[var(--nf-accent)] px-1.5 py-0.5 text-[10px] font-bold text-white">
            {nfTheme === "prime" ? "Included" : nfTheme === "crunchyroll" ? "▶ Watch" : "▶ Free"}
          </span>
        ) : null}
        {drama.has_subtitles ? (
          <span className="nf-subs-badge absolute right-1.5 top-1.5 rounded bg-[var(--nf-accent)] px-1.5 py-0.5 text-[10px] font-bold text-[#04222a]">
            EN SUBS
          </span>
        ) : null}
        {drama.episode_count ? (
          <span className="nf-eps-chip absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold text-white">
            {drama.episode_count} eps
          </span>
        ) : null}
        {shownProgress != null && (
          <span className="absolute inset-x-0 bottom-0 z-10 h-1 bg-white/25">
            <span
              className="nf-progress-fill block h-full bg-[var(--nf-accent)]"
              style={{ width: `${Math.min(100, Math.max(2, shownProgress))}%` }}
            />
          </span>
        )}
        {/* Hover actions live inside the poster (bottom gradient) so the
            row's horizontal scroll container can never clip them. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/70 to-transparent p-2.5 pt-8 opacity-0 transition duration-200 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={`Play ${drama.title}`}
              onClick={(e) => {
                e.stopPropagation();
                router.push(watchHref(drama.id, ep));
              }}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-[11px] text-black hover:bg-white/75"
            >
              ▶
            </button>
            <button
              type="button"
              aria-label={`Details for ${drama.title}`}
              onClick={(e) => {
                e.stopPropagation();
                onOpen(drama.id);
              }}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-white/40 text-[11px] text-white hover:border-white"
            >
              ⌄
            </button>
            <span className="ml-auto text-[11px] font-semibold text-white/80">
              {drama.episode_count} eps
            </span>
          </div>
          <p className="mt-1.5 line-clamp-2 text-[12px] font-semibold leading-snug text-white">
            {drama.title}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-white/60">{genreLine(drama)}</p>
          {resumeEp != null && (
            <p className="mt-0.5 text-[11px] font-semibold text-[var(--nf-match)]">Resume Ep {resumeEp}</p>
          )}
        </div>
      </div>
    </div>
  );
}

function NfRow({
  title,
  subtitle,
  href,
  children,
}: {
  title: string;
  subtitle?: string;
  href?: string;
  children: React.ReactNode;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const scroll = (dir: 1 | -1) => {
    const el = trackRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  };
  return (
    <section
      className="nf-row relative mt-8 [content-visibility:auto] [contain-intrinsic-size:auto_320px]"
    >
      <h2 className="nf-row-title group/title mb-1 px-[4%] text-lg font-bold text-white sm:text-xl">
        {href ? (
          <Link href={href} className="hover:text-white/80">
            {title}
            <span className="ml-2 align-middle text-[11px] font-semibold text-[var(--nf-link)] opacity-0 transition group-hover/title:opacity-100">
              Explore All ›
            </span>
          </Link>
        ) : (
          <>
            {title}
            {subtitle && (
              <span className="ml-3 align-middle text-xs font-semibold text-white/50">
                {subtitle}
              </span>
            )}
          </>
        )}
      </h2>
      <div className="group/row relative">
        <button
          type="button"
          aria-label="Scroll left"
          onClick={() => scroll(-1)}
          className="absolute bottom-0 left-0 top-0 z-40 hidden w-[4%] min-w-9 bg-black/50 text-2xl text-white opacity-0 transition hover:bg-black/70 group-hover/row:opacity-100 sm:block"
        >
          ‹
        </button>
        <div
          ref={trackRef}
          className="no-scrollbar flex gap-2 overflow-x-auto px-[4%] py-4"
        >
          {children}
        </div>
        <button
          type="button"
          aria-label="Scroll right"
          onClick={() => scroll(1)}
          className="absolute bottom-0 right-0 top-0 z-40 hidden w-[4%] min-w-9 bg-black/50 text-2xl text-white opacity-0 transition hover:bg-black/70 group-hover/row:opacity-100 sm:block"
        >
          ›
        </button>
      </div>
    </section>
  );
}

function DetailModal({
  dramaId,
  resumeEp,
  moreLikeThis,
  onClose,
  onOpen,
}: {
  dramaId: string;
  resumeEp?: number;
  moreLikeThis: DramaRow[];
  onClose: () => void;
  onOpen: (id: string) => void;
}) {
  const router = useRouter();
  const [detail, setDetail] = useState<DramaDetail | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    const cached = detailCache.get(dramaId);
    setDetail(cached ?? null);
    setFailed(false);
    fetchDetail(dramaId)
      .then((d) => live && setDetail(d))
      .catch(() => live && !cached && setFailed(true));
    return () => {
      live = false;
    };
  }, [dramaId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  const ep = resumeEp ?? 1;
  const rating = detail?.imdb_wr ?? detail?.imdb_rating ?? null;
  const genres = detail ? parseTags(detail.genres, "genre") : [];
  const tropes = detail ? parseTags(detail.tropes, "trope") : [];
  const epCount = detail?.episode_count ?? 0;

  return (
    <div
      className="fixed inset-0 z-[100] overflow-y-auto bg-black/70"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label={detail?.title ?? "Drama details"}
    >
      <div className="nf-modal mx-auto my-8 w-[min(860px,94vw)] overflow-hidden rounded-lg bg-[var(--nf-surface)] shadow-[0_20px_60px_rgba(0,0,0,0.9)]">
        <div className="relative h-[340px] sm:h-[420px]">
          {detail?.poster_url ? (
            <Image
              src={detail.poster_url}
              alt=""
              fill
              sizes="(max-width: 900px) 94vw, 860px"
              className="object-cover object-[center_25%]"
            />
          ) : (
            <div className="h-full w-full bg-[#262626]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[var(--nf-surface)] via-transparent to-transparent" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-[var(--nf-surface)] text-white hover:bg-[#262626]"
          >
            ✕
          </button>
          <div className="absolute inset-x-6 bottom-6 sm:inset-x-10">
            <h2 className="text-3xl font-black text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.7)] sm:text-4xl">
              {detail?.title ?? "Loading…"}
            </h2>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => router.push(watchHref(dramaId, ep))}
                className="inline-flex items-center gap-2 rounded bg-white px-6 py-2 text-[15px] font-bold text-black hover:bg-white/75"
              >
                ▶ {resumeEp ? `Resume Ep ${ep}` : "Play"}
              </button>
              <SaveButtons dramaId={dramaId} />
              <Link
                href={`/drama/${encodeURIComponent(dramaId)}`}
                className="inline-flex items-center gap-2 rounded bg-[rgba(109,109,110,0.7)] px-5 py-2 text-[15px] font-bold text-white hover:bg-[rgba(109,109,110,0.4)]"
              >
                Full details
              </Link>
            </div>
          </div>
        </div>

        <div className="px-6 pb-10 pt-5 sm:px-10">
          {failed && (
            <p className="text-sm text-white/70">
              Couldn&apos;t load details — open the full page instead.
            </p>
          )}
          {detail && (
            <>
              <p className="text-sm text-white/85">
                {rating != null && (
                  <span className="mr-3 font-bold text-[var(--nf-match)]">
                    {Math.round(rating * 10)}% Match
                  </span>
                )}
                <span className="mr-3">{epCount} Episodes</span>
                {detail.platform && <span className="mr-3">{formatPlatform(detail.platform)}</span>}
                <span className="rounded border border-white/40 px-1.5 py-0.5 text-[11px]">HD</span>
              </p>
              {detail.synopsis && (
                <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-white/90">
                  {detail.synopsis}
                </p>
              )}
              {(genres.length > 0 || tropes.length > 0) && (
                <p className="mt-3 text-[13px] text-white/60">
                  {genres.length > 0 && (
                    <>
                      <span className="text-white/40">Genres: </span>
                      {genres.slice(0, 5).join(", ")}
                    </>
                  )}
                  {tropes.length > 0 && (
                    <>
                      <br />
                      <span className="text-white/40">Tropes: </span>
                      {tropes.slice(0, 5).join(", ")}
                    </>
                  )}
                </p>
              )}

              <h3 className="mb-2 mt-8 text-xl font-bold text-white">Episodes</h3>
              <div>
                {Array.from({ length: Math.min(epCount, 10) }, (_, i) => i + 1).map((n) => (
                  <Link
                    key={n}
                    href={watchHref(dramaId, n)}
                    className="flex items-center gap-4 border-t border-white/15 px-2 py-3 hover:bg-white/5"
                  >
                    <span className="w-6 text-center text-lg text-white/60">{n}</span>
                    <span className="flex h-[54px] w-24 shrink-0 items-center justify-center rounded bg-[#262626] text-white">
                      ▶
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-white">
                        Episode {n}
                        {resumeEp === n && (
                          <span className="ml-2 text-xs font-bold text-[var(--nf-match)]">Resume</span>
                        )}
                      </span>
                      <span className="block truncate text-[13px] text-white/50">{detail.title}</span>
                    </span>
                  </Link>
                ))}
                {epCount > 10 && (
                  <Link
                    href={`/drama/${encodeURIComponent(dramaId)}`}
                    className="mt-3 inline-block text-sm font-semibold text-[var(--nf-link)] hover:underline"
                  >
                    See all {epCount} episodes →
                  </Link>
                )}
              </div>
            </>
          )}

          {moreLikeThis.length > 0 && (
            <>
              <h3 className="mb-3 mt-8 text-xl font-bold text-white">More Like This</h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {moreLikeThis.slice(0, 6).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => onOpen(d.id)}
                    className="overflow-hidden rounded-md bg-[#2f2f2f] text-left hover:bg-[#3a3a3a]"
                  >
                    <span className="relative block aspect-[16/10]">
                      <Poster title={d.title} posterUrl={d.poster_url} className="h-full w-full" />
                    </span>
                    <span className="block p-2.5">
                      <span className="line-clamp-2 block text-[13px] font-semibold text-white">
                        {d.title}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-white/55">
                        {d.episode_count} episodes
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Netflix-style billboard preview: after a short dwell, episode 1 plays
 * muted over the hero poster. Pauses rotation while playing, stops on
 * modal open / tab hide / after 40s. Skipped for reduced-motion and
 * Save-Data users.
 */
function HeroPreview({
  hero,
  previewUrl,
  paused,
  onActiveChange,
}: {
  hero: DramaRow;
  previewUrl: { url: string; format: "hls" | "mp4" } | null;
  paused: boolean;
  onActiveChange: (active: boolean) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);
  const [muted, setMuted] = useState(true);
  const activeRef = useRef(false);

  const setActive = useCallback(
    (v: boolean) => {
      if (activeRef.current !== v) {
        activeRef.current = v;
        onActiveChange(v);
      }
    },
    [onActiveChange]
  );

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const conn = (navigator as { connection?: { saveData?: boolean } }).connection;
    if (conn?.saveData) return;

    let hls: Hls | null = null;
    let cancelled = false;
    let stopTimer: ReturnType<typeof setTimeout> | null = null;

    const startPlayback = () => {
      if (cancelled) return;
      video
        .play()
        .then(() => {
          if (cancelled) return;
          setVisible(true);
          setActive(true);
          stopTimer = setTimeout(() => {
            video.pause();
            setVisible(false);
            setActive(false);
          }, 40000);
        })
        .catch(() => {});
    };

    const attach = (url: string, format: "hls" | "mp4") => {
      if (cancelled) return;
      if (format === "hls" && !video.canPlayType("application/vnd.apple.mpegurl")) {
        import("hls.js")
          .then(({ default: HlsCtor }) => {
            if (cancelled) return;
            if (HlsCtor.isSupported()) {
              hls = new HlsCtor({ maxBufferLength: 15, capLevelToPlayerSize: true });
              hls.loadSource(url);
              hls.attachMedia(video);
              hls.on(HlsCtor.Events.MANIFEST_PARSED, startPlayback);
            } else {
              video.src = url;
              startPlayback();
            }
          })
          .catch(() => {});
      } else {
        video.src = url;
        startPlayback();
      }
    };

    const dwell = setTimeout(() => {
      if (cancelled) return;
      if (previewUrl) {
        attach(previewUrl.url, previewUrl.format);
      } else if (isResolvableSource(hero.source) || isVibeShortMapped(hero.alt_source)) {
        resolveStream(hero.id, 1)
          .then((s) => attach(s.url, s.format))
          .catch(() => {});
      }
    }, 2500);

    const onVis = () => {
      if (document.hidden) video.pause();
      else if (activeRef.current) video.play().catch(() => {});
    };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      cancelled = true;
      clearTimeout(dwell);
      if (stopTimer) clearTimeout(stopTimer);
      document.removeEventListener("visibilitychange", onVis);
      hls?.destroy();
      setActive(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hero.id]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (paused) video.pause();
    else if (activeRef.current) video.play().catch(() => {});
  }, [paused]);

  return (
    <>
      <video
        ref={videoRef}
        className={`absolute inset-0 h-full w-full object-cover object-[center_25%] brightness-[0.72] transition-opacity duration-700 ${
          visible ? "opacity-100" : "opacity-0"
        }`}
        muted={muted}
        playsInline
        preload="none"
        aria-hidden="true"
      />
      {visible && (
        <button
          type="button"
          onClick={() => setMuted((m) => !m)}
          className="absolute bottom-[30%] right-[4%] z-20 flex h-10 w-10 items-center justify-center rounded-full border border-white/50 bg-black/40 text-base text-white hover:border-white"
          aria-label={muted ? "Unmute preview" : "Mute preview"}
        >
          {muted ? "🔇" : "🔊"}
        </button>
      )}
    </>
  );
}

export default function NetflixHome({
  data,
  theme = "netflix",
}: {
  data: NetflixHomeData;
  theme?: SiteTheme;
}) {
  if (theme === "disney") return <DisneyHomeView data={data} />;
  return <StreamHomeView data={data} theme={theme} />;
}

function StreamHomeView({
  data,
  theme = "netflix",
}: {
  data: NetflixHomeData;
  theme?: SiteTheme;
}) {
  const router = useRouter();
  const [heroIdx, setHeroIdx] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [previewActive, setPreviewActive] = useState(false);

  const resumeMap = useMemo(() => {
    const m = new Map<string, ContinueItem>();
    for (const c of data.continueWatching) m.set(c.id, c);
    return m;
  }, [data.continueWatching]);

  useEffect(() => {
    if (data.heroes.length < 2 || openId || previewActive) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      if (!document.hidden) setHeroIdx((i) => (i + 1) % data.heroes.length);
    }, 9000);
    return () => clearInterval(t);
  }, [data.heroes.length, openId, previewActive]);

  const hero = data.heroes[heroIdx] ?? data.heroes[0];
  const open = useCallback((id: string) => setOpenId(id), []);
  const progressOf = (c: ContinueItem) =>
    c.duration_seconds && c.duration_seconds > 0
      ? (c.position_seconds / c.duration_seconds) * 100
      : c.episode_count
        ? (c.episode / c.episode_count) * 100
        : undefined;

  const cwTitle = theme === "apple" ? "Up Next" : theme === "hulu" ? "Keep Watching" : "Continue Watching";
  const gridDramas = useMemo(() => {
    const seen = new Set<string>();
    const out: DramaRow[] = [];
    for (const d of [...data.trending, ...data.dailyPicks, ...data.freshArrivals, ...data.hiddenGems]) {
      if (!seen.has(d.id)) {
        seen.add(d.id);
        out.push(d);
      }
    }
    return out.slice(0, 24);
  }, [data.trending, data.dailyPicks, data.freshArrivals, data.hiddenGems]);

  return (
    <NfThemeCtx.Provider value={theme}>
    <div className="nf-home relative left-1/2 -mt-[81px] w-screen -translate-x-1/2 bg-[var(--nf-bg)] pb-16 text-white">
      {theme === "youtube" ? (
        /* YouTube style: chip filter bar + rows, no billboard. */
        <div className="px-[4%] pt-[104px]">
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            <Link
              href="/browse"
              className="shrink-0 rounded-lg bg-white px-3.5 py-1.5 text-[13px] font-semibold text-black"
            >
              All
            </Link>
            {data.genreRows.map((row) => (
              <Link
                key={row.genre}
                href={`/genre/${encodeURIComponent(row.genre)}`}
                className="shrink-0 rounded-lg bg-white/10 px-3.5 py-1.5 text-[13px] font-semibold text-white transition hover:bg-white/20"
              >
                {row.genre}
              </Link>
            ))}
            <Link
              href="/new"
              className="shrink-0 rounded-lg bg-white/10 px-3.5 py-1.5 text-[13px] font-semibold text-white transition hover:bg-white/20"
            >
              New
            </Link>
            <Link
              href="/top-imdb"
              className="shrink-0 rounded-lg bg-white/10 px-3.5 py-1.5 text-[13px] font-semibold text-white transition hover:bg-white/20"
            >
              Top Rated
            </Link>
          </div>
        </div>
      ) : (
        hero && (
        <header className="relative h-[68svh] min-h-[480px] overflow-hidden sm:h-[92vh] sm:min-h-[540px]">
          {data.heroes.map((h, i) =>
            h.poster_url ? (
              <Image
                key={h.id}
                src={h.poster_url}
                alt=""
                fill
                priority={i === 0}
                sizes="100vw"
                className={`object-cover object-[center_20%] brightness-[0.72] transition-opacity duration-700 ${
                  i === heroIdx ? "opacity-100" : "opacity-0"
                }`}
              />
            ) : null
          )}
          <HeroPreview
            key={hero.id}
            hero={hero}
            previewUrl={data.previewUrls[hero.id] ?? null}
            paused={!!openId}
            onActiveChange={setPreviewActive}
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[var(--nf-bg)]/95 via-[var(--nf-bg)]/55 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-[var(--nf-bg)] via-transparent to-transparent" />
          <div className="absolute bottom-[20%] left-[4%] z-10 max-w-xl">
            <p className="mb-2 text-[13px] font-extrabold tracking-[3px] text-[var(--nf-accent)]">
              {themeMeta(theme).kicker}
            </p>
            <h1 className="nf-hero-title text-4xl font-black leading-[1.05] drop-shadow-[0_2px_12px_rgba(0,0,0,0.6)] sm:text-5xl">
              {hero.title}
            </h1>
            <p className="mt-3 text-[15px] text-white/90">
              <span className="mr-3 font-bold text-[var(--nf-match)]">{hero.episode_count} Episodes</span>
              {hero.platform && <span className="mr-3">{formatPlatform(hero.platform)}</span>}
              <span>{genreLine(hero)}</span>
            </p>
            {hero.synopsis && (
              <p className="nf-hero-synopsis mt-2 line-clamp-3 text-[15px] leading-relaxed text-white/85">
                {hero.synopsis}
              </p>
            )}
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={() =>
                  router.push(watchHref(hero.id, resumeMap.get(hero.id)?.episode ?? 1))
                }
                className="nf-hero-play inline-flex items-center gap-2 rounded bg-white px-7 py-2.5 text-[17px] font-bold text-black hover:bg-white/75"
              >
                ▶ Play
              </button>
              <button
                type="button"
                onClick={() => open(hero.id)}
                className="inline-flex items-center gap-2 rounded bg-[rgba(109,109,110,0.7)] px-6 py-2.5 text-[17px] font-bold text-white hover:bg-[rgba(109,109,110,0.4)]"
              >
                ⓘ More Info
              </button>
            </div>
          </div>
          <span className="absolute bottom-[24%] right-0 border-l-[3px] border-white bg-black/40 py-1.5 pl-3 pr-10 text-sm">
            HD
          </span>
        </header>
        )
      )}

      <main className={`relative z-10 ${theme === "youtube" ? "mt-6" : "-mt-28"}`}>
        {theme === "disney" && data.genreRows.length > 0 && (
          /* Disney+ style: genre tiles under the billboard. */
          <div className="mb-2 grid grid-cols-2 gap-3 px-[4%] pt-10 sm:grid-cols-4">
            {data.genreRows.slice(0, 4).map((row, i) => (
              <Link
                key={row.genre}
                href={`/genre/${encodeURIComponent(row.genre)}`}
                className="rounded-xl border border-[var(--nf-accent)]/30 px-4 py-5 text-center text-sm font-extrabold uppercase tracking-wider text-white transition hover:scale-[1.03] hover:border-[var(--nf-accent)]"
                style={{
                  background: [
                    "linear-gradient(135deg,#123a7a,#0c1226)",
                    "linear-gradient(135deg,#3a2a7a,#14102e)",
                    "linear-gradient(135deg,#7a2a3a,#2e1016)",
                    "linear-gradient(135deg,#2a7a5e,#0e2e22)",
                  ][i % 4],
                }}
              >
                {row.genre}
              </Link>
            ))}
          </div>
        )}
        {data.continueWatching.length > 0 && (
          <NfRow title={cwTitle}>
            {data.continueWatching.map((c) => (
              <NfCard
                key={c.id}
                drama={c}
                resumeEp={c.episode}
                progress={progressOf(c)}
                onOpen={open}
              />
            ))}
          </NfRow>
        )}

        {theme === "youtube" && gridDramas.length > 0 && (
          /* YouTube style: recommended grid instead of a billboard. */
          <section className="nf-row relative mt-8 px-[4%]">
            <h2 className="nf-row-title mb-3 text-lg font-bold text-white sm:text-xl">Recommended</h2>
            <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {gridDramas.map((d) => (
                <NfCard key={d.id} drama={d} resumeEp={resumeMap.get(d.id)?.episode} onOpen={open} fluid />
              ))}
            </div>
          </section>
        )}

        {data.myList.length > 0 && (
          <NfRow title="My List" href="/favourites">
            {data.myList.map((d) => (
              <NfCard key={d.id} drama={d} resumeEp={resumeMap.get(d.id)?.episode} onOpen={open} />
            ))}
          </NfRow>
        )}

        {data.dailyPicks.length > 0 && (
          <NfRow title="Today's Picks" subtitle={data.dailyLabel}>
            {data.dailyPicks.map((d) => (
              <NfCard key={d.id} drama={d} onOpen={open} />
            ))}
          </NfRow>
        )}

        {data.becauseYouWatched && data.becauseYouWatched.dramas.length > 0 && (
          <NfRow title={`Because you watched “${data.becauseYouWatched.sourceTitle}”`}>
            {data.becauseYouWatched.dramas.map((d) => (
              <NfCard key={d.id} drama={d} resumeEp={resumeMap.get(d.id)?.episode} onOpen={open} />
            ))}
          </NfRow>
        )}

        {theme === "viki" && data.subtitled && data.subtitled.length > 0 && (
          <NfRow title="Subtitled Dramas" href="/subtitles">
            {data.subtitled.map((d) => (
              <NfCard key={d.id} drama={d} resumeEp={resumeMap.get(d.id)?.episode} onOpen={open} />
            ))}
          </NfRow>
        )}

        {data.trending.length > 0 && (
          <NfRow title="Trending Now" href="/explore">
            {data.trending.map((d) => (
              <NfCard key={d.id} drama={d} resumeEp={resumeMap.get(d.id)?.episode} onOpen={open} />
            ))}
          </NfRow>
        )}

        {theme !== "youtube" && data.top10.length > 0 && (
          <NfRow title="Top 10 Series Today" href="/top-imdb">
            {data.top10.slice(0, 10).map((d, i) => (
              <div key={d.id} className="flex shrink-0 items-end">
                <span
                  aria-hidden="true"
                  className={`z-0 font-black leading-[0.78] text-transparent ${
                    i === 9 ? "-mr-7 tracking-tighter" : "-mr-4"
                  } text-[clamp(110px,16vw,190px)] [text-shadow:0_0_2px_var(--nf-top10),0_0_2px_var(--nf-top10),0_0_2px_var(--nf-top10),0_0_2px_var(--nf-top10)] [-webkit-text-stroke:3px_var(--nf-top10)]`}
                >
                  {i + 1}
                </span>
                <div className="z-10 w-28 sm:w-32">
                  <NfCard drama={d} resumeEp={resumeMap.get(d.id)?.episode} onOpen={open} />
                </div>
              </div>
            ))}
          </NfRow>
        )}

        {data.freshArrivals.length > 0 && (
          <NfRow title="New Arrivals" href="/new">
            {data.freshArrivals.map((d) => (
              <NfCard key={d.id} drama={d} resumeEp={resumeMap.get(d.id)?.episode} onOpen={open} />
            ))}
          </NfRow>
        )}

        {data.hiddenGems.length > 0 && (
          <NfRow title="Hidden Gems" href="/top-imdb">
            {data.hiddenGems.map((d) => (
              <NfCard key={d.id} drama={d} resumeEp={resumeMap.get(d.id)?.episode} onOpen={open} />
            ))}
          </NfRow>
        )}

        {data.genreRows.map((row) => (
          <NfRow
            key={row.genre}
            title={`${row.genre} Dramas`}
            href={`/genre/${encodeURIComponent(row.genre)}`}
          >
            {row.dramas.map((d) => (
              <NfCard key={d.id} drama={d} resumeEp={resumeMap.get(d.id)?.episode} onOpen={open} />
            ))}
          </NfRow>
        ))}
      </main>

      {openId && (
        <DetailModal
          dramaId={openId}
          resumeEp={resumeMap.get(openId)?.episode}
          moreLikeThis={data.trending.filter((d) => d.id !== openId)}
          onClose={() => setOpenId(null)}
          onOpen={open}
        />
      )}
    </div>
    </NfThemeCtx.Provider>
  );
}

/* ------------------------------------------------------------------ */
/* Disney+ homepage replica                                            */
/* Layout follows Disney+ web: full-bleed hero carousel with indicator */
/* dashes, brand-tile row, landscape 16:9 row cards with titles below. */
/* Branding stays ShortDrama's own (no Disney marks/assets).            */
/* ------------------------------------------------------------------ */

const DISNEY_TILES: { label: string; href: string; art: string }[] = [
  { label: "ROMANCE", href: "/genre/Romance", art: "linear-gradient(135deg,#123a7a,#0c1226)" },
  { label: "CEO", href: "/genre/CEO%20Romance", art: "linear-gradient(135deg,#3a2a7a,#14102e)" },
  { label: "REVENGE", href: "/genre/Revenge", art: "linear-gradient(135deg,#7a2a3a,#2e1016)" },
  { label: "FANTASY", href: "/genre/Fantasy", art: "linear-gradient(135deg,#2a7a5e,#0e2e22)" },
  { label: "ORIGINALS", href: "/top-imdb", art: "linear-gradient(135deg,#7a5a12,#2e230c)" },
];

function DisneyCard({
  drama,
  resumeEp,
  progress,
  onOpen,
}: {
  drama: CardDrama;
  resumeEp?: number;
  progress?: number;
  onOpen: (id: string) => void;
}) {
  const router = useRouter();
  const ep = resumeEp ?? 1;
  const ctxProgress = useProgress(drama.id);
  const shownProgress = progress ?? (ctxProgress != null ? ctxProgress * 100 : undefined);
  return (
    <div
      className="group w-64 shrink-0 sm:w-72"
      onMouseEnter={() => prefetchDetail(drama.id)}
      onFocus={() => prefetchDetail(drama.id)}
    >
      <div
        className="relative aspect-video cursor-pointer overflow-hidden rounded-lg transition duration-300 group-hover:scale-[1.04] group-hover:shadow-[0_0_0_2px_rgba(255,255,255,0.85),0_18px_40px_rgba(0,0,0,0.8)]"
        onClick={() => onOpen(drama.id)}
      >
        <Poster
          title={drama.title}
          posterUrl={drama.poster_url}
          className="h-full w-full"
          sizes="(max-width: 640px) 256px, 288px"
        />
        {shownProgress != null && (
          <span className="absolute inset-x-0 bottom-0 z-10 h-1 bg-white/25">
            <span
              className="block h-full bg-[#2f80ed]"
              style={{ width: `${Math.min(100, Math.max(2, shownProgress))}%` }}
            />
          </span>
        )}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition duration-200 group-hover:opacity-100">
          <button
            type="button"
            aria-label={`Play ${drama.title}`}
            onClick={(e) => {
              e.stopPropagation();
              router.push(watchHref(drama.id, ep));
            }}
            className="pointer-events-auto flex h-12 w-12 items-center justify-center rounded-full bg-white text-lg text-black transition hover:bg-white/80"
          >
            ▶
          </button>
        </div>
      </div>
      <p className="mt-2 line-clamp-1 text-sm font-semibold text-white">{drama.title}</p>
      <p className="mt-0.5 text-xs text-white/55">
        {drama.episode_count ? `${drama.episode_count} Episodes` : ""}
        {drama.episode_count && genreLine(drama) ? " · " : ""}
        {genreLine(drama)}
      </p>
    </div>
  );
}

function DisneyRow({
  title,
  href,
  children,
}: {
  title: string;
  href?: string;
  children: React.ReactNode;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const scroll = (dir: 1 | -1) => {
    const el = trackRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  };
  return (
    <section className="relative mt-10 [content-visibility:auto] [contain-intrinsic-size:auto_300px]">
      <h2 className="px-[4%] text-xl font-bold text-white">
        {href ? (
          <Link href={href} className="hover:text-white/80">
            {title}
          </Link>
        ) : (
          title
        )}
      </h2>
      <div className="group/row relative">
        <button
          type="button"
          aria-label="Scroll left"
          onClick={() => scroll(-1)}
          className="absolute bottom-6 left-0 top-0 z-40 hidden w-[4%] min-w-9 bg-black/40 text-2xl text-white opacity-0 transition hover:bg-black/60 group-hover/row:opacity-100 sm:block"
        >
          ‹
        </button>
        <div ref={trackRef} className="no-scrollbar flex gap-3 overflow-x-auto px-[4%] py-4">
          {children}
        </div>
        <button
          type="button"
          aria-label="Scroll right"
          onClick={() => scroll(1)}
          className="absolute bottom-6 right-0 top-0 z-40 hidden w-[4%] min-w-9 bg-black/40 text-2xl text-white opacity-0 transition hover:bg-black/60 group-hover/row:opacity-100 sm:block"
        >
          ›
        </button>
      </div>
    </section>
  );
}

function DisneyHomeView({ data }: { data: NetflixHomeData }) {
  const router = useRouter();
  const [heroIdx, setHeroIdx] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [previewActive, setPreviewActive] = useState(false);

  const resumeMap = useMemo(() => {
    const m = new Map<string, ContinueItem>();
    for (const c of data.continueWatching) m.set(c.id, c);
    return m;
  }, [data.continueWatching]);

  useEffect(() => {
    if (data.heroes.length < 2 || openId || previewActive) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      if (!document.hidden) setHeroIdx((i) => (i + 1) % data.heroes.length);
    }, 8000);
    return () => clearInterval(t);
  }, [data.heroes.length, openId, previewActive]);

  const hero = data.heroes[heroIdx] ?? data.heroes[0];
  const open = useCallback((id: string) => setOpenId(id), []);
  const progressOf = (c: ContinueItem) =>
    c.duration_seconds && c.duration_seconds > 0
      ? (c.position_seconds / c.duration_seconds) * 100
      : c.episode_count
        ? (c.episode / c.episode_count) * 100
        : undefined;

  return (
    <div className="nf-home relative left-1/2 -mt-[81px] w-screen -translate-x-1/2 bg-[var(--nf-bg)] pb-16 text-white">
      {hero && (
        <header className="relative h-[72svh] min-h-[500px] overflow-hidden sm:h-[88vh]">
          {data.heroes.map((h, i) =>
            h.poster_url ? (
              <Image
                key={h.id}
                src={h.poster_url}
                alt=""
                fill
                priority={i === 0}
                sizes="100vw"
                className={`object-cover object-[center_20%] brightness-[0.8] transition-opacity duration-700 ${
                  i === heroIdx ? "opacity-100" : "opacity-0"
                }`}
              />
            ) : null
          )}
          <HeroPreview
            key={hero.id}
            hero={hero}
            previewUrl={data.previewUrls[hero.id] ?? null}
            paused={!!openId}
            onActiveChange={setPreviewActive}
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#040714]/90 via-[#040714]/40 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#040714] via-transparent to-transparent" />
          <div className="absolute bottom-[16%] left-[4%] z-10 max-w-2xl">
            <p className="mb-2 text-[12px] font-extrabold tracking-[3px] text-[#6db3ff]">
              SHORTDRAMAS ORIGINAL
            </p>
            <h1 className="text-4xl font-black uppercase leading-[1.02] tracking-tight drop-shadow-[0_2px_16px_rgba(0,0,0,0.7)] sm:text-6xl">
              {hero.title}
            </h1>
            <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-white/90">
              <span className="rounded border border-white/40 px-1.5 py-0.5 text-[11px] font-bold">HD</span>
              <span>{hero.episode_count} Episodes</span>
              {hero.platform && <span>{formatPlatform(hero.platform)}</span>}
              <span>{genreLine(hero)}</span>
            </p>
            {hero.synopsis && (
              <p className="mt-2 line-clamp-2 max-w-xl text-[15px] leading-relaxed text-white/85">
                {hero.synopsis}
              </p>
            )}
            <div className="mt-5 flex items-center gap-3">
              <button
                type="button"
                onClick={() => router.push(watchHref(hero.id, resumeMap.get(hero.id)?.episode ?? 1))}
                className="inline-flex items-center gap-2 rounded-full bg-white px-8 py-2.5 text-[16px] font-bold text-black transition hover:bg-white/80"
              >
                ▶ Play
              </button>
              <button
                type="button"
                onClick={() => open(hero.id)}
                aria-label={`Details for ${hero.title}`}
                className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-white/70 text-xl text-white transition hover:border-white hover:bg-white/10"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => open(hero.id)}
                className="text-[15px] font-semibold text-white/90 transition hover:text-white"
              >
                Details
              </button>
            </div>
          </div>
          {data.heroes.length > 1 && (
            <div className="absolute bottom-8 right-[4%] z-10 flex gap-1.5">
              {data.heroes.map((h, i) => (
                <button
                  key={h.id}
                  type="button"
                  aria-label={`Show featured ${i + 1}`}
                  onClick={() => setHeroIdx(i)}
                  className={`h-1 rounded-full transition-all duration-300 ${
                    i === heroIdx ? "w-8 bg-white" : "w-4 bg-white/40 hover:bg-white/70"
                  }`}
                />
              ))}
            </div>
          )}
        </header>
      )}

      <main className="relative z-10 -mt-16">
        {/* Brand tiles (genre collections in Disney+ brand-tile style). */}
        <div className="grid grid-cols-2 gap-3 px-[4%] sm:grid-cols-3 lg:grid-cols-5">
          {DISNEY_TILES.map((t) => (
            <Link
              key={t.label}
              href={t.href}
              className="group flex aspect-[16/9] items-center justify-center rounded-xl border border-white/15 text-base font-black tracking-[0.18em] text-white transition duration-300 hover:scale-[1.04] hover:border-white/60 hover:shadow-[0_0_24px_rgba(47,128,237,0.45)]"
              style={{ background: t.art }}
            >
              {t.label}
            </Link>
          ))}
        </div>

        {data.continueWatching.length > 0 && (
          <DisneyRow title="Continue Watching">
            {data.continueWatching.map((c) => (
              <DisneyCard key={c.id} drama={c} resumeEp={c.episode} progress={progressOf(c)} onOpen={open} />
            ))}
          </DisneyRow>
        )}

        {data.myList.length > 0 && (
          <DisneyRow title="My Watchlist" href="/favourites">
            {data.myList.map((d) => (
              <DisneyCard key={d.id} drama={d} resumeEp={resumeMap.get(d.id)?.episode} onOpen={open} />
            ))}
          </DisneyRow>
        )}

        {data.becauseYouWatched && data.becauseYouWatched.dramas.length > 0 && (
          <DisneyRow title={`Because You Watched ${data.becauseYouWatched.sourceTitle}`}>
            {data.becauseYouWatched.dramas.map((d) => (
              <DisneyCard key={d.id} drama={d} resumeEp={resumeMap.get(d.id)?.episode} onOpen={open} />
            ))}
          </DisneyRow>
        )}

        {data.trending.length > 0 && (
          <DisneyRow title="Recommended For You" href="/explore">
            {data.trending.map((d) => (
              <DisneyCard key={d.id} drama={d} resumeEp={resumeMap.get(d.id)?.episode} onOpen={open} />
            ))}
          </DisneyRow>
        )}

        {data.freshArrivals.length > 0 && (
          <DisneyRow title="New to ShortDrama" href="/new">
            {data.freshArrivals.map((d) => (
              <DisneyCard key={d.id} drama={d} resumeEp={resumeMap.get(d.id)?.episode} onOpen={open} />
            ))}
          </DisneyRow>
        )}

        {data.dailyPicks.length > 0 && (
          <DisneyRow title="Today's Picks">
            {data.dailyPicks.map((d) => (
              <DisneyCard key={d.id} drama={d} onOpen={open} />
            ))}
          </DisneyRow>
        )}

        {data.genreRows.map((row) => (
          <DisneyRow key={row.genre} title={row.genre} href={`/genre/${encodeURIComponent(row.genre)}`}>
            {row.dramas.map((d) => (
              <DisneyCard key={d.id} drama={d} resumeEp={resumeMap.get(d.id)?.episode} onOpen={open} />
            ))}
          </DisneyRow>
        ))}
      </main>

      {openId && (
        <DetailModal
          dramaId={openId}
          resumeEp={resumeMap.get(openId)?.episode}
          moreLikeThis={data.trending.filter((d) => d.id !== openId)}
          onClose={() => setOpenId(null)}
          onOpen={open}
        />
      )}
    </div>
  );
}
