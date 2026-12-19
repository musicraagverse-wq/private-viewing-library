"use client";

import { Fragment, useCallback, useContext, createContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Poster } from "./Poster";
import { SaveButtons, useSavedLists } from "./SavedLists";
import { useProgress } from "./Progress";
import { resolveStream, isResolvableSource, isVibeShortMapped, isFindDramaMapped } from "@/lib/stream";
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
  imdb_wr?: number | null;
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
  newThisWeek: number;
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
  onRemove,
}: {
  drama: CardDrama;
  resumeEp?: number;
  progress?: number;
  onOpen: (id: string) => void;
  fluid?: boolean;
  onRemove?: () => void;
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
        {onRemove && <RemoveCwButton title={drama.title} onRemove={onRemove} />}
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
            <ListToggle dramaId={drama.id} title={drama.title} />
            <button
              type="button"
              aria-label={`Details for ${drama.title}`}
              onClick={(e) => {
                e.stopPropagation();
                onOpen(drama.id);
              }}
              className="ml-auto flex h-7 w-7 items-center justify-center rounded-full border border-white/40 text-[11px] text-white hover:border-white"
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
  children: ReactNode;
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
      } else if (isResolvableSource(hero.source) || isVibeShortMapped(hero.alt_source) || isFindDramaMapped(hero.alt_source)) {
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
  switch (theme) {
    case "disney":
      return <DisneyHomeView data={data} />;
    case "youtube":
      return <YouTubeHomeView data={data} />;
    case "prime":
      return <PrimeHomeView data={data} />;
    case "apple":
      return <AppleHomeView data={data} />;
    case "max":
      return <MaxHomeView data={data} />;
    case "hulu":
      return <HuluHomeView data={data} />;
    case "crunchyroll":
      return <CrunchyHomeView data={data} />;
    case "peacock":
      return <PeacockHomeView data={data} />;
    case "paramount":
      return <ParamountHomeView data={data} />;
    case "viki":
      return <VikiHomeView data={data} />;
    case "hotstar":
    case "zee5":
    case "sonyliv":
      return <IndianAppHomeView data={data} theme={theme} />;
    default:
      return <StreamHomeView data={data} theme={theme} />;
  }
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

  const [cwItems, setCwItems] = useState<ContinueItem[]>(data.continueWatching);
  const [removedCw, setRemovedCw] = useState<{ item: ContinueItem; index: number } | null>(null);
  const cwTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const removeCw = useCallback((id: string) => {
    setCwItems((prev) => {
      const index = prev.findIndex((c) => c.id === id);
      if (index === -1) return prev;
      setRemovedCw({ item: prev[index], index });
      return prev.filter((c) => c.id !== id);
    });
    fetch("/api/progress", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ drama_id: id }),
    }).catch(() => {});
    if (cwTimer.current) clearTimeout(cwTimer.current);
    cwTimer.current = setTimeout(() => setRemovedCw(null), 6000);
  }, []);
  const undoCw = useCallback(() => {
    setRemovedCw((r) => {
      if (!r) return null;
      const { item, index } = r;
      setCwItems((prev) => {
        const next = [...prev];
        next.splice(Math.min(index, next.length), 0, item);
        return next;
      });
      fetch("/api/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          drama_id: item.id,
          episode: item.episode,
          position_seconds: item.position_seconds,
          duration_seconds: item.duration_seconds ?? undefined,
        }),
      }).catch(() => {});
      return null;
    });
    if (cwTimer.current) clearTimeout(cwTimer.current);
  }, []);
  const resumeMap = useMemo(() => {
    const m = new Map<string, ContinueItem>();
    for (const c of cwItems) m.set(c.id, c);
    return m;
  }, [cwItems]);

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

  const cwTitle = "Continue Watching";

  return (
    <NfThemeCtx.Provider value={theme}>
    <div className="nf-home relative left-1/2 -mt-[81px] w-screen -translate-x-1/2 bg-[var(--nf-bg)] pb-16 text-white">
      {hero && (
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
        )}

      <main className="relative z-10 -mt-28">
        {cwItems.length > 0 && (
          <NfRow title={cwTitle}>
            {cwItems.map((c) => (
              <NfCard
                key={c.id}
                drama={c}
                resumeEp={c.episode}
                progress={progressOf(c)}
                onOpen={open}
                onRemove={() => removeCw(c.id)}
              />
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

        {data.trending.length > 0 && (
          <NfRow title="Trending Now" href="/explore">
            {data.trending.map((d) => (
              <NfCard key={d.id} drama={d} resumeEp={resumeMap.get(d.id)?.episode} onOpen={open} />
            ))}
          </NfRow>
        )}

        {data.top10.length > 0 && (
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

        {data.myList.length > 0 && (
          <NfRow title="My List" href="/favourites">
            {data.myList.map((d) => (
              <NfCard key={d.id} drama={d} resumeEp={resumeMap.get(d.id)?.episode} onOpen={open} />
            ))}
          </NfRow>
        )}

        {data.freshArrivals.length > 0 && (
          <NfRow title={freshTitle("New Releases", data.newThisWeek)} href="/new">
            {data.freshArrivals.map((d) => (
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
    <CwToast removedCw={removedCw} undoCw={undoCw} />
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
  onRemove,
}: {
  drama: CardDrama;
  resumeEp?: number;
  progress?: number;
  onOpen: (id: string) => void;
  onRemove?: () => void;
}) {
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
          fillMode="blur"
        />
        {onRemove && <RemoveCwButton title={drama.title} onRemove={onRemove} />}
        {shownProgress != null && (
          <span className="absolute inset-x-0 bottom-0 z-10 h-1 bg-white/25">
            <span
              className="block h-full bg-[#2f80ed]"
              style={{ width: `${Math.min(100, Math.max(2, shownProgress))}%` }}
            />
          </span>
        )}
        <CardActions drama={drama} ep={ep} onOpen={onOpen} resumeEp={resumeEp} />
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
  children: ReactNode;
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

  const [cwItems, setCwItems] = useState<ContinueItem[]>(data.continueWatching);
  const [removedCw, setRemovedCw] = useState<{ item: ContinueItem; index: number } | null>(null);
  const cwTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const removeCw = useCallback((id: string) => {
    setCwItems((prev) => {
      const index = prev.findIndex((c) => c.id === id);
      if (index === -1) return prev;
      setRemovedCw({ item: prev[index], index });
      return prev.filter((c) => c.id !== id);
    });
    fetch("/api/progress", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ drama_id: id }),
    }).catch(() => {});
    if (cwTimer.current) clearTimeout(cwTimer.current);
    cwTimer.current = setTimeout(() => setRemovedCw(null), 6000);
  }, []);
  const undoCw = useCallback(() => {
    setRemovedCw((r) => {
      if (!r) return null;
      const { item, index } = r;
      setCwItems((prev) => {
        const next = [...prev];
        next.splice(Math.min(index, next.length), 0, item);
        return next;
      });
      fetch("/api/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          drama_id: item.id,
          episode: item.episode,
          position_seconds: item.position_seconds,
          duration_seconds: item.duration_seconds ?? undefined,
        }),
      }).catch(() => {});
      return null;
    });
    if (cwTimer.current) clearTimeout(cwTimer.current);
  }, []);
  const resumeMap = useMemo(() => {
    const m = new Map<string, ContinueItem>();
    for (const c of cwItems) m.set(c.id, c);
    return m;
  }, [cwItems]);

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

        {cwItems.length > 0 && (
          <DisneyRow title="Continue Watching">
            {cwItems.map((c) => (
              <DisneyCard key={c.id} drama={c} resumeEp={c.episode} progress={progressOf(c)} onOpen={open} onRemove={() => removeCw(c.id)} />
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
          <DisneyRow title={freshTitle("New to ShortDrama", data.newThisWeek)} href="/new">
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

        <Top10Row top10={data.top10} resumeMap={resumeMap} open={open} />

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
      <CwToast removedCw={removedCw} undoCw={undoCw} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Replica framework — shared pieces for per-app homepage replicas.    */
/* Every replica keeps ShortDrama's specials: Continue Watching with   */
/* exact resume, Because You Watched, My List, Today's Picks (daily   */
/* rotation), hero autoplay preview, detail modal, progress bars.      */
/* ------------------------------------------------------------------ */

function useHomeState(data: NetflixHomeData) {
  const [heroIdx, setHeroIdx] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [previewActive, setPreviewActive] = useState(false);
  const [cwItems, setCwItems] = useState<ContinueItem[]>(data.continueWatching);
  const [removedCw, setRemovedCw] = useState<{ item: ContinueItem; index: number } | null>(null);
  const cwTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const removeCw = useCallback((id: string) => {
    setCwItems((prev) => {
      const index = prev.findIndex((c) => c.id === id);
      if (index === -1) return prev;
      setRemovedCw({ item: prev[index], index });
      return prev.filter((c) => c.id !== id);
    });
    fetch("/api/progress", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ drama_id: id }),
    }).catch(() => {});
    if (cwTimer.current) clearTimeout(cwTimer.current);
    cwTimer.current = setTimeout(() => setRemovedCw(null), 6000);
  }, []);
  const undoCw = useCallback(() => {
    setRemovedCw((r) => {
      if (!r) return null;
      const { item, index } = r;
      setCwItems((prev) => {
        const next = [...prev];
        next.splice(Math.min(index, next.length), 0, item);
        return next;
      });
      fetch("/api/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          drama_id: item.id,
          episode: item.episode,
          position_seconds: item.position_seconds,
          duration_seconds: item.duration_seconds ?? undefined,
        }),
      }).catch(() => {});
      return null;
    });
    if (cwTimer.current) clearTimeout(cwTimer.current);
  }, []);
  const resumeMap = useMemo(() => {
    const m = new Map<string, ContinueItem>();
    for (const c of cwItems) m.set(c.id, c);
    return m;
  }, [cwItems]);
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
  return { heroIdx, setHeroIdx, hero, openId, setOpenId, open, previewActive, setPreviewActive, resumeMap, progressOf, cwItems, removeCw, removedCw, undoCw };
}

type HomeState = ReturnType<typeof useHomeState>;

function ReplicaShell({ children, theme }: { children: ReactNode; theme: SiteTheme }) {
  return (
    <NfThemeCtx.Provider value={theme}>
      <div className="nf-home relative left-1/2 -mt-[81px] w-screen -translate-x-1/2 bg-[var(--nf-bg)] pb-16 text-white">
        {children}
      </div>
    </NfThemeCtx.Provider>
  );
}

function HomeModal({ data, s }: { data: NetflixHomeData; s: HomeState }) {
  if (!s.openId) return null;
  return (
    <DetailModal
      dramaId={s.openId}
      resumeEp={s.resumeMap.get(s.openId)?.episode}
      moreLikeThis={data.trending.filter((d) => d.id !== s.openId)}
      onClose={() => s.setOpenId(null)}
      onOpen={s.open}
    />
  );
}

/** Fresh-row title with this week's intake count. */
function freshTitle(base: string, n: number): string {
  return n > 0 ? `${base} · ${n.toLocaleString()} this week` : base;
}

/** Netflix-style "+ My List" toggle for card hover bars. */
function ListToggle({ dramaId, title }: { dramaId: string; title: string }) {
  const { watchlater, toggle } = useSavedLists();
  const inList = watchlater.has(dramaId);
  return (
    <button
      type="button"
      aria-label={inList ? `Remove ${title} from My List` : `Add ${title} to My List`}
      title={inList ? "Remove from My List" : "Add to My List"}
      onClick={(e) => {
        e.stopPropagation();
        toggle(dramaId, "watchlater");
      }}
      className={`flex h-8 w-8 items-center justify-center rounded-full border text-sm transition ${inList ? "border-white bg-white text-black" : "border-white/50 text-white hover:border-white"}`}
    >
      {inList ? "✓" : "+"}
    </button>
  );
}

/** Netflix-style hover action bar: Play, My List, More Info + meta. */
function CardActions({
  drama,
  ep,
  onOpen,
  resumeEp,
}: {
  drama: CardDrama;
  ep: number;
  onOpen: (id: string) => void;
  resumeEp?: number;
}) {
  const router = useRouter();
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/70 to-transparent p-2.5 pt-8 opacity-0 transition duration-200 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`Play ${drama.title}`}
          onClick={(e) => {
            e.stopPropagation();
            router.push(watchHref(drama.id, ep));
          }}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[12px] text-black transition hover:bg-white/75"
        >
          ▶
        </button>
        <ListToggle dramaId={drama.id} title={drama.title} />
        <button
          type="button"
          aria-label={`Details for ${drama.title}`}
          onClick={(e) => {
            e.stopPropagation();
            onOpen(drama.id);
          }}
          className="ml-auto flex h-8 w-8 items-center justify-center rounded-full border border-white/50 text-[12px] text-white transition hover:border-white"
        >
          ⌄
        </button>
      </div>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[11px] font-semibold">
        {drama.imdb_wr ? <span className="text-[var(--nf-match)]">★ {drama.imdb_wr.toFixed(1)}</span> : null}
        {drama.episode_count ? <span className="text-white/85">{drama.episode_count} eps</span> : null}
        {resumeEp != null && <span className="text-[var(--nf-match)]">Resume Ep {resumeEp}</span>}
      </p>
      <p className="mt-0.5 truncate text-[11px] text-white/60">{genreLine(drama)}</p>
    </div>
  );
}

/** ✕ button to remove a drama from Continue Watching. */
function RemoveCwButton({ title, onRemove }: { title: string; onRemove: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Remove ${title} from Continue Watching`}
      title="Remove from Continue Watching"
      onClick={(e) => {
        e.stopPropagation();
        onRemove();
      }}
      className="absolute right-1.5 top-1.5 z-20 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-[12px] font-bold text-white backdrop-blur transition hover:bg-[var(--nf-accent)] md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
    >
      ✕
    </button>
  );
}

/** Undo toast after removing a Continue Watching item. */
function CwToast({ removedCw, undoCw }: { removedCw: { item: ContinueItem } | null; undoCw: () => void }) {
  if (!removedCw) return null;
  return (
    <div className="fixed bottom-6 left-1/2 z-[80] flex -translate-x-1/2 items-center gap-4 rounded-full bg-[#1f1f1f] py-2.5 pl-5 pr-2.5 text-sm text-white shadow-2xl ring-1 ring-white/15" role="status">
      <span className="max-w-[50vw] truncate">Removed “{removedCw.item.title}”</span>
      <button
        type="button"
        onClick={undoCw}
        className="rounded-full bg-white px-4 py-1.5 font-bold text-black transition hover:bg-white/80"
      >
        Undo
      </button>
    </div>
  );
}

/** Netflix-style Top 10 row with giant numerals (all themes). */
function Top10Row({
  top10,
  resumeMap,
  open,
}: {
  top10: CardDrama[];
  resumeMap: Map<string, ContinueItem>;
  open: (id: string) => void;
}) {
  if (top10.length === 0) return null;
  return (
    <HomeRow title="Top 10 Series Today" href="/top-imdb">
      {top10.slice(0, 10).map((d, i) => (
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
    </HomeRow>
  );
}

function HomeRow({
  title,
  href,
  subtitle,
  titleClass = "text-lg font-bold sm:text-xl",
  children,
}: {
  title: string;
  href?: string;
  subtitle?: string;
  titleClass?: string;
  children: ReactNode;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const scroll = (dir: 1 | -1) => {
    const el = trackRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  };
  return (
    <section className="nf-row relative mt-8 [content-visibility:auto] [contain-intrinsic-size:auto_320px]">
      <h2 className={`nf-row-title px-[4%] text-white ${titleClass}`}>
        {href ? (
          <Link href={href} className="hover:text-white/80">
            {title}
          </Link>
        ) : (
          title
        )}
        {subtitle && <span className="ml-3 text-sm font-medium text-white/50">{subtitle}</span>}
      </h2>
      <div className="group/row relative">
        <button
          type="button"
          aria-label="Scroll left"
          onClick={() => scroll(-1)}
          className="absolute bottom-2 left-0 top-0 z-40 hidden w-[4%] min-w-9 bg-black/40 text-2xl text-white opacity-0 transition hover:bg-black/60 group-hover/row:opacity-100 sm:block"
        >
          ‹
        </button>
        <div ref={trackRef} className="no-scrollbar flex gap-2.5 overflow-x-auto px-[4%] py-3">
          {children}
        </div>
        <button
          type="button"
          aria-label="Scroll right"
          onClick={() => scroll(1)}
          className="absolute bottom-2 right-0 top-0 z-40 hidden w-[4%] min-w-9 bg-black/40 text-2xl text-white opacity-0 transition hover:bg-black/60 group-hover/row:opacity-100 sm:block"
        >
          ›
        </button>
      </div>
    </section>
  );
}

/** Landscape 16:9 card with title + meta below (Disney/Prime/Apple/Hulu style). */
function LandCard({
  drama,
  resumeEp,
  progress,
  onOpen,
  ribbon,
  widthClass = "w-64 sm:w-72",
  metaExtra,
  onRemove,
}: {
  drama: CardDrama;
  resumeEp?: number;
  progress?: number;
  onOpen: (id: string) => void;
  ribbon?: string;
  widthClass?: string;
  metaExtra?: string;
  onRemove?: () => void;
}) {
  const ep = resumeEp ?? 1;
  const ctxProgress = useProgress(drama.id);
  const shownProgress = progress ?? (ctxProgress != null ? ctxProgress * 100 : undefined);
  return (
    <div
      className={`group shrink-0 ${widthClass}`}
      onMouseEnter={() => prefetchDetail(drama.id)}
      onFocus={() => prefetchDetail(drama.id)}
    >
      <div
        className="nf-card relative aspect-video cursor-pointer overflow-hidden rounded-lg transition duration-300 group-hover:z-20 group-hover:scale-[1.08] group-hover:shadow-[0_16px_44px_rgba(0,0,0,0.85)]"
        onClick={() => onOpen(drama.id)}
      >
        <Poster title={drama.title} posterUrl={drama.poster_url} className="h-full w-full" sizes="(max-width: 640px) 256px, 320px" fillMode="blur" />
        {onRemove && <RemoveCwButton title={drama.title} onRemove={onRemove} />}
        {ribbon && drama.has_videos ? (
          <span className="absolute left-0 top-2 rounded-r bg-[var(--nf-accent)] px-2 py-0.5 text-[11px] font-bold text-white shadow">
            {ribbon}
          </span>
        ) : null}
        {shownProgress != null && (
          <span className="absolute inset-x-0 bottom-0 z-10 h-1 bg-white/25">
            <span className="nf-progress-fill block h-full bg-[var(--nf-accent)]" style={{ width: `${Math.min(100, Math.max(2, shownProgress))}%` }} />
          </span>
        )}
        <CardActions drama={drama} ep={ep} onOpen={onOpen} resumeEp={resumeEp} />
      </div>
      <p className="mt-2 line-clamp-1 text-sm font-semibold text-white">{drama.title}</p>
      <p className="mt-0.5 text-xs text-white/55">
        {metaExtra ??
          [
            drama.episode_count ? `${drama.episode_count} Episodes` : "",
            genreLine(drama),
            drama.imdb_wr ? `★ ${drama.imdb_wr.toFixed(1)}` : "",
          ]
            .filter(Boolean)
            .join(" · ")}
      </p>
    </div>
  );
}

function ReplicaHero({
  data,
  s,
  kicker,
  heightClass = "h-[68svh] min-h-[480px] sm:h-[92vh] sm:min-h-[540px]",
  indicators = "dots",
  ctaClass = "bg-white text-black hover:bg-white/75",
  ctaLabel = "▶ Play",
  titleClass = "text-4xl font-black leading-[1.05] sm:text-5xl",
  showSynopsis = true,
  overlayClass = "from-[var(--nf-bg)]/95 via-[var(--nf-bg)]/55",
}: {
  data: NetflixHomeData;
  s: HomeState;
  kicker: string;
  heightClass?: string;
  indicators?: "dashes" | "dots" | "thumbs" | "none";
  ctaClass?: string;
  ctaLabel?: string;
  titleClass?: string;
  showSynopsis?: boolean;
  overlayClass?: string;
}) {
  const router = useRouter();
  const hero = s.hero;
  if (!hero) return null;
  return (
    <header className={`relative overflow-hidden ${heightClass}`}>
      {data.heroes.map((h, i) =>
        h.poster_url ? (
          <Image
            key={h.id}
            src={h.poster_url}
            alt=""
            fill
            priority={i === 0}
            sizes="100vw"
            className={`object-cover object-[center_20%] brightness-[0.75] transition-opacity duration-700 ${i === s.heroIdx ? "opacity-100" : "opacity-0"}`}
          />
        ) : null
      )}
      <HeroPreview key={hero.id} hero={hero} previewUrl={data.previewUrls[hero.id] ?? null} paused={!!s.openId} onActiveChange={s.setPreviewActive} />
      <div className={`absolute inset-0 bg-gradient-to-r ${overlayClass} to-transparent`} />
      <div className="absolute inset-0 bg-gradient-to-t from-[var(--nf-bg)] via-transparent to-transparent" />
      <div className="absolute bottom-[20%] left-[4%] z-10 max-w-2xl">
        <p className="mb-2 text-[13px] font-extrabold tracking-[3px] text-[var(--nf-accent)]">{kicker}</p>
        <h1 className={`nf-hero-title drop-shadow-[0_2px_12px_rgba(0,0,0,0.6)] ${titleClass}`}>{hero.title}</h1>
        <p className="mt-3 flex flex-wrap items-center gap-x-3 text-[15px] text-white/90">
          <span className="font-bold text-[var(--nf-match)]">{hero.episode_count} Episodes</span>
          {hero.platform && <span>{formatPlatform(hero.platform)}</span>}
          <span>{genreLine(hero)}</span>
          {hero.imdb_wr ? <span>★ {hero.imdb_wr.toFixed(1)}</span> : null}
        </p>
        {showSynopsis && hero.synopsis && (
          <p className="nf-hero-synopsis mt-2 line-clamp-3 text-[15px] leading-relaxed text-white/85">{hero.synopsis}</p>
        )}
        <div className="mt-5 flex items-center gap-3">
          <button
            type="button"
            onClick={() => router.push(watchHref(hero.id, s.resumeMap.get(hero.id)?.episode ?? 1))}
            className={`nf-hero-play inline-flex items-center gap-2 rounded px-7 py-2.5 text-[17px] font-bold transition ${ctaClass}`}
          >
            {ctaLabel}
          </button>
          <button
            type="button"
            onClick={() => s.open(hero.id)}
            className="inline-flex items-center gap-2 rounded bg-[rgba(109,109,110,0.7)] px-6 py-2.5 text-[17px] font-bold text-white hover:bg-[rgba(109,109,110,0.4)]"
          >
            ⓘ More Info
          </button>
        </div>
      </div>
      {indicators === "dashes" && data.heroes.length > 1 && (
        <div className="absolute bottom-8 right-[4%] z-10 flex gap-1.5">
          {data.heroes.map((h, i) => (
            <button key={h.id} type="button" aria-label={`Show featured ${i + 1}`} onClick={() => s.setHeroIdx(i)} className={`h-1 rounded-full transition-all duration-300 ${i === s.heroIdx ? "w-8 bg-white" : "w-4 bg-white/40 hover:bg-white/70"}`} />
          ))}
        </div>
      )}
      {indicators === "dots" && data.heroes.length > 1 && (
        <div className="absolute bottom-8 right-[4%] z-10 flex gap-2">
          {data.heroes.map((h, i) => (
            <button key={h.id} type="button" aria-label={`Show featured ${i + 1}`} onClick={() => s.setHeroIdx(i)} className={`h-2.5 w-2.5 rounded-full transition ${i === s.heroIdx ? "bg-[var(--nf-accent)]" : "bg-white/40 hover:bg-white/70"}`} />
          ))}
        </div>
      )}
      {indicators === "thumbs" && data.heroes.length > 1 && (
        <div className="absolute bottom-6 right-[4%] z-10 hidden gap-2 sm:flex">
          {data.heroes.map((h, i) =>
            h.poster_url ? (
              <button key={h.id} type="button" aria-label={`Show featured ${i + 1}`} onClick={() => s.setHeroIdx(i)} className={`relative h-12 w-20 overflow-hidden rounded transition ${i === s.heroIdx ? "ring-2 ring-white" : "opacity-60 hover:opacity-100"}`}>
                <Image src={h.poster_url} alt="" fill sizes="80px" className="object-cover" />
              </button>
            ) : null
          )}
        </div>
      )}
    </header>
  );
}

function ChipsRow({ items }: { items: { label: string; href: string }[] }) {
  return (
    <div className="no-scrollbar flex gap-2 overflow-x-auto px-[4%] py-3">
      {items.map((c, i) => (
        <Link
          key={c.label + c.href}
          href={c.href}
          className={`shrink-0 rounded-full px-4 py-1.5 text-[13px] font-semibold transition ${i === 0 ? "bg-white text-black" : "bg-white/10 text-white hover:bg-white/20"}`}
        >
          {c.label}
        </Link>
      ))}
    </div>
  );
}

const TILE_ARTS = [
  "linear-gradient(135deg,#123a7a,#0c1226)",
  "linear-gradient(135deg,#3a2a7a,#14102e)",
  "linear-gradient(135deg,#7a2a3a,#2e1016)",
  "linear-gradient(135deg,#2a7a5e,#0e2e22)",
  "linear-gradient(135deg,#7a5a12,#2e230c)",
];

function TilesRow({ tiles }: { tiles: { label: string; href: string }[] }) {
  const padded = [...tiles];
  for (const t of DISNEY_TILES) {
    if (padded.length >= 5) break;
    if (!padded.some((p) => p.href === t.href)) padded.push({ label: t.label, href: t.href });
  }
  return (
    <div className="grid grid-cols-2 gap-3 px-[4%] pt-4 sm:grid-cols-3 lg:grid-cols-5">
      {padded.slice(0, 5).map((t, i) => (
        <Link
          key={t.label}
          href={t.href}
          className="flex aspect-[16/9] items-center justify-center rounded-xl border border-white/15 px-2 text-center text-sm font-black uppercase tracking-[0.14em] text-white transition duration-300 hover:scale-[1.04] hover:border-white/60 hover:shadow-[0_0_24px_rgba(255,255,255,0.18)]"
          style={{ background: TILE_ARTS[i % TILE_ARTS.length] }}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}

/** Specials rows shared by replicas, rendered with the app's card component. */
function SpecialRows({
  data,
  s,
  cwLabel = "Continue Watching",
  listLabel = "My List",
  renderCard,
  renderCwCard,
}: {
  data: NetflixHomeData;
  s: HomeState;
  cwLabel?: string;
  listLabel?: string;
  renderCard: (d: CardDrama) => ReactNode;
  renderCwCard?: (c: ContinueItem) => ReactNode;
}) {
  return (
    <>
      {s.cwItems.length > 0 && (
        <HomeRow title={cwLabel}>
          {s.cwItems.map((c) =>
            renderCwCard ? (
              <Fragment key={c.id}>{renderCwCard(c)}</Fragment>
            ) : (
              <Fragment key={c.id}>{renderCard(c)}</Fragment>
            )
          )}
        </HomeRow>
      )}
      {data.becauseYouWatched && data.becauseYouWatched.dramas.length > 0 && (
        <HomeRow title={`Because you watched “${data.becauseYouWatched.sourceTitle}”`}>
          {data.becauseYouWatched.dramas.map((d) => (
            <Fragment key={d.id}>{renderCard(d)}</Fragment>
          ))}
        </HomeRow>
      )}
      {data.myList.length > 0 && (
        <HomeRow title={listLabel} href="/favourites">
          {data.myList.map((d) => (
            <Fragment key={d.id}>{renderCard(d)}</Fragment>
          ))}
        </HomeRow>
      )}
      {data.dailyPicks.length > 0 && (
        <HomeRow title="Today's Picks" subtitle={data.dailyLabel}>
          {data.dailyPicks.map((d) => (
            <Fragment key={d.id}>{renderCard(d)}</Fragment>
          ))}
        </HomeRow>
      )}
    </>
  );
}

function GenreRows({ data, renderCard, suffix = "Dramas" }: { data: NetflixHomeData; renderCard: (d: CardDrama) => ReactNode; suffix?: string }) {
  return (
    <>
      {data.genreRows.map((row) => (
        <HomeRow key={row.genre} title={suffix ? `${row.genre} ${suffix}` : row.genre} href={`/genre/${encodeURIComponent(row.genre)}`}>
          {row.dramas.map((d) => (
            <Fragment key={d.id}>{renderCard(d)}</Fragment>
          ))}
        </HomeRow>
      ))}
    </>
  );
}

/* ---------------- Prime Video replica ---------------- */
function PrimeHomeView({ data }: { data: NetflixHomeData }) {
  const s = useHomeState(data);
  const card = (d: CardDrama) => (
    <LandCard drama={d} resumeEp={s.resumeMap.get(d.id)?.episode} onOpen={s.open} ribbon="Included" />
  );
  const cwCard = (c: ContinueItem) => (
    <LandCard drama={c} resumeEp={c.episode} progress={s.progressOf(c)} onOpen={s.open} ribbon="Included" metaExtra={`S1 E${c.episode}${c.episode_count ? ` of ${c.episode_count}` : ""}`} onRemove={() => s.removeCw(c.id)} />
  );
  return (
    <ReplicaShell theme="prime">
      <ReplicaHero
        data={data}
        s={s}
        kicker="SHORTDRAMA ORIGINALS"
        heightClass="h-[62svh] min-h-[440px] sm:h-[72vh]"
        indicators="thumbs"
        ctaClass="bg-[#00a8e1] text-white hover:bg-[#33bcf0] !rounded-full"
        ctaLabel="▶ Play"
      />
      <main className="relative z-10 -mt-10">
        <SpecialRows data={data} s={s} listLabel="Your Watchlist" renderCard={card} renderCwCard={cwCard} />
        {data.trending.length > 0 && (
          <HomeRow title="Dramas we think you'll like" href="/explore">
            {data.trending.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.freshArrivals.length > 0 && (
          <HomeRow title={freshTitle("New Releases", data.newThisWeek)} href="/new">
            {data.freshArrivals.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.hiddenGems.length > 0 && (
          <HomeRow title="Popular on ShortDrama" href="/top-imdb">
            {data.hiddenGems.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        <Top10Row top10={data.top10} resumeMap={s.resumeMap} open={s.open} />
        <GenreRows data={data} renderCard={card} suffix="" />
      </main>
      <HomeModal data={data} s={s} />
      <CwToast removedCw={s.removedCw} undoCw={s.undoCw} />
    </ReplicaShell>
  );
}

/* ---------------- Apple TV+ replica ---------------- */
function AppleHomeView({ data }: { data: NetflixHomeData }) {
  const s = useHomeState(data);
  const card = (d: CardDrama) => (
    <LandCard drama={d} resumeEp={s.resumeMap.get(d.id)?.episode} onOpen={s.open} widthClass="w-72 sm:w-80" />
  );
  const upNext = (c: ContinueItem) => (
    <LandCard
      drama={c}
      resumeEp={c.episode}
      progress={s.progressOf(c)}
      onOpen={s.open}
      onRemove={() => s.removeCw(c.id)}
      widthClass="w-80 sm:w-96"
      metaExtra={`Episode ${c.episode}${c.episode_count ? ` of ${c.episode_count}` : ""} · ${genreLine(c)}`}
    />
  );
  return (
    <ReplicaShell theme="apple">
      <ReplicaHero
        data={data}
        s={s}
        kicker="SHORTDRAMA TV+"
        heightClass="h-[100svh] min-h-[560px]"
        indicators="none"
        ctaClass="bg-white text-black hover:bg-white/80 !rounded-full"
        titleClass="text-5xl font-black leading-[1.02] sm:text-7xl"
        showSynopsis={false}
        overlayClass="from-black/70 via-black/25"
      />
      <main className="relative z-10 -mt-24">
        {s.cwItems.length > 0 && (
          <HomeRow title="Up Next" titleClass="text-2xl font-bold">
            {s.cwItems.map((c) => (
              <Fragment key={c.id}>{upNext(c)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.becauseYouWatched && data.becauseYouWatched.dramas.length > 0 && (
          <HomeRow title={`Because You Watched “${data.becauseYouWatched.sourceTitle}”`} titleClass="text-2xl font-bold">
            {data.becauseYouWatched.dramas.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.trending.length > 0 && (
          <HomeRow title="Trending Now" href="/explore" titleClass="text-2xl font-bold">
            {data.trending.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.myList.length > 0 && (
          <HomeRow title="My List" href="/favourites" titleClass="text-2xl font-bold">
            {data.myList.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.dailyPicks.length > 0 && (
          <HomeRow title="Today's Picks" subtitle={data.dailyLabel} titleClass="text-2xl font-bold">
            {data.dailyPicks.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.freshArrivals.length > 0 && (
          <HomeRow title={freshTitle("New Releases", data.newThisWeek)} href="/new" titleClass="text-2xl font-bold">
            {data.freshArrivals.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        <Top10Row top10={data.top10} resumeMap={s.resumeMap} open={s.open} />
        <GenreRows data={data} renderCard={card} />
      </main>
      <HomeModal data={data} s={s} />
      <CwToast removedCw={s.removedCw} undoCw={s.undoCw} />
    </ReplicaShell>
  );
}

/* ---------------- Max replica ---------------- */
function MaxHomeView({ data }: { data: NetflixHomeData }) {
  const s = useHomeState(data);
  const card = (d: CardDrama) => <NfCard drama={d} resumeEp={s.resumeMap.get(d.id)?.episode} onOpen={s.open} />;
  const cwCard = (c: ContinueItem) => <NfCard drama={c} resumeEp={c.episode} progress={s.progressOf(c)} onOpen={s.open} onRemove={() => s.removeCw(c.id)} />;
  const spotlight = data.trending[0];
  return (
    <ReplicaShell theme="max">
      <ReplicaHero
        data={data}
        s={s}
        kicker="SHORTDRAMA ORIGINALS"
        indicators="dashes"
        ctaClass="bg-[#1ce783] text-[#04150b] hover:bg-[#4deea0] !rounded-full"
        overlayClass="from-black/95 via-black/50"
      />
      <main className="relative z-10 -mt-16">
        {spotlight && (
          <HomeRow title="Spotlight" href="/explore">
            <LandCard drama={spotlight} resumeEp={s.resumeMap.get(spotlight.id)?.episode} onOpen={s.open} widthClass="w-[30rem] max-w-[86vw] sm:w-[36rem]" />
            {data.trending.slice(1, 6).map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        <SpecialRows data={data} s={s} renderCard={card} renderCwCard={cwCard} />
        {data.freshArrivals.length > 0 && (
          <HomeRow title={freshTitle("Just Added", data.newThisWeek)} href="/new">
            {data.freshArrivals.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.trending.length > 0 && (
          <HomeRow title="Trending Now" href="/explore">
            {data.trending.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        <Top10Row top10={data.top10} resumeMap={s.resumeMap} open={s.open} />
        <GenreRows data={data} renderCard={card} />
      </main>
      <HomeModal data={data} s={s} />
      <CwToast removedCw={s.removedCw} undoCw={s.undoCw} />
    </ReplicaShell>
  );
}

/* ---------------- Hulu replica ---------------- */
function HuluHomeView({ data }: { data: NetflixHomeData }) {
  const s = useHomeState(data);
  const card = (d: CardDrama) => (
    <LandCard drama={d} resumeEp={s.resumeMap.get(d.id)?.episode} onOpen={s.open} />
  );
  const cwCard = (c: ContinueItem) => (
    <LandCard drama={c} resumeEp={c.episode} progress={s.progressOf(c)} onOpen={s.open} metaExtra={`S1 E${c.episode}${c.episode_count ? ` of ${c.episode_count}` : ""}`} onRemove={() => s.removeCw(c.id)} />
  );
  return (
    <ReplicaShell theme="hulu">
      <ReplicaHero
        data={data}
        s={s}
        kicker="SHORTDRAMA ORIGINALS"
        heightClass="h-[64svh] min-h-[460px] sm:h-[78vh]"
        indicators="dots"
        ctaClass="bg-white text-black hover:bg-white/80 !rounded-full"
        overlayClass="from-[#04150b]/95 via-[#04150b]/50"
      />
      <main className="relative z-10 -mt-12">
        <SpecialRows data={data} s={s} cwLabel="Keep Watching" listLabel="My Stuff" renderCard={card} renderCwCard={cwCard} />
        <TilesRow
          tiles={data.genreRows.slice(0, 5).map((r) => ({ label: r.genre, href: `/genre/${encodeURIComponent(r.genre)}` }))}
        />
        {data.trending.length > 0 && (
          <HomeRow title="Trending Now" href="/explore">
            {data.trending.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.freshArrivals.length > 0 && (
          <HomeRow title={freshTitle("New This Week", data.newThisWeek)} href="/new">
            {data.freshArrivals.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        <Top10Row top10={data.top10} resumeMap={s.resumeMap} open={s.open} />
        <GenreRows data={data} renderCard={card} />
      </main>
      <HomeModal data={data} s={s} />
      <CwToast removedCw={s.removedCw} undoCw={s.undoCw} />
    </ReplicaShell>
  );
}

/* ---------------- Crunchyroll replica ---------------- */
function CrunchyHomeView({ data }: { data: NetflixHomeData }) {
  const s = useHomeState(data);
  const card = (d: CardDrama) => <NfCard drama={d} resumeEp={s.resumeMap.get(d.id)?.episode} onOpen={s.open} />;
  const cwCard = (c: ContinueItem) => <NfCard drama={c} resumeEp={c.episode} progress={s.progressOf(c)} onOpen={s.open} onRemove={() => s.removeCw(c.id)} />;
  return (
    <ReplicaShell theme="crunchyroll">
      <ReplicaHero
        data={data}
        s={s}
        kicker="NEW THIS SEASON"
        heightClass="h-[60svh] min-h-[420px] sm:h-[72vh]"
        indicators="dots"
        ctaClass="bg-[#f47521] text-white hover:bg-[#ff8a3d] !rounded-full"
        ctaLabel="▶ Watch Now"
      />
      <main className="relative z-10 -mt-12">
        <SpecialRows data={data} s={s} listLabel="My Watchlist" renderCard={card} renderCwCard={cwCard} />
        {data.trending.length > 0 && (
          <HomeRow title="Most Popular" href="/explore">
            {data.trending.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.freshArrivals.length > 0 && (
          <HomeRow title={freshTitle("New Episodes", data.newThisWeek)} href="/new">
            {data.freshArrivals.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.top10.length > 0 && (
          <HomeRow title="Top Rated" href="/top-imdb">
            {data.top10.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        <Top10Row top10={data.top10} resumeMap={s.resumeMap} open={s.open} />
        <GenreRows data={data} renderCard={card} suffix="" />
      </main>
      <HomeModal data={data} s={s} />
      <CwToast removedCw={s.removedCw} undoCw={s.undoCw} />
    </ReplicaShell>
  );
}

/* ---------------- Peacock replica ---------------- */
function PeacockHomeView({ data }: { data: NetflixHomeData }) {
  const s = useHomeState(data);
  const card = (d: CardDrama) => <NfCard drama={d} resumeEp={s.resumeMap.get(d.id)?.episode} onOpen={s.open} />;
  const cwCard = (c: ContinueItem) => <NfCard drama={c} resumeEp={c.episode} progress={s.progressOf(c)} onOpen={s.open} onRemove={() => s.removeCw(c.id)} />;
  return (
    <ReplicaShell theme="peacock">
      <ReplicaHero
        data={data}
        s={s}
        kicker="PEACOCK-STYLE PICKS"
        indicators="dots"
        ctaClass="bg-white text-black hover:bg-white/80 !rounded-full"
      />
      <main className="relative z-10 -mt-16">
        <SpecialRows data={data} s={s} renderCard={card} renderCwCard={cwCard} />
        {data.trending.length > 0 && (
          <HomeRow title="Trending Now" href="/explore">
            {data.trending.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.freshArrivals.length > 0 && (
          <HomeRow title={freshTitle("New on ShortDrama", data.newThisWeek)} href="/new">
            {data.freshArrivals.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        <Top10Row top10={data.top10} resumeMap={s.resumeMap} open={s.open} />
        <GenreRows data={data} renderCard={card} />
      </main>
      <HomeModal data={data} s={s} />
      <CwToast removedCw={s.removedCw} undoCw={s.undoCw} />
    </ReplicaShell>
  );
}

/* ---------------- Paramount+ replica ---------------- */
function ParamountHomeView({ data }: { data: NetflixHomeData }) {
  const s = useHomeState(data);
  const card = (d: CardDrama) => <NfCard drama={d} resumeEp={s.resumeMap.get(d.id)?.episode} onOpen={s.open} />;
  const cwCard = (c: ContinueItem) => <NfCard drama={c} resumeEp={c.episode} progress={s.progressOf(c)} onOpen={s.open} onRemove={() => s.removeCw(c.id)} />;
  return (
    <ReplicaShell theme="paramount">
      <ReplicaHero
        data={data}
        s={s}
        kicker="PARAMOUNT-STYLE ORIGINALS"
        indicators="dots"
        ctaClass="bg-[#0064ff] text-white hover:bg-[#3385ff] !rounded-full"
        overlayClass="from-[#000428]/95 via-[#001a4d]/55"
      />
      <main className="relative z-10 -mt-12">
        <TilesRow
          tiles={data.genreRows.slice(0, 5).map((r) => ({ label: r.genre, href: `/genre/${encodeURIComponent(r.genre)}` }))}
        />
        <SpecialRows data={data} s={s} renderCard={card} renderCwCard={cwCard} />
        {data.trending.length > 0 && (
          <HomeRow title="Popular Now" href="/explore">
            {data.trending.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.freshArrivals.length > 0 && (
          <HomeRow title={freshTitle("New Episodes", data.newThisWeek)} href="/new">
            {data.freshArrivals.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        <Top10Row top10={data.top10} resumeMap={s.resumeMap} open={s.open} />
        <GenreRows data={data} renderCard={card} />
      </main>
      <HomeModal data={data} s={s} />
      <CwToast removedCw={s.removedCw} undoCw={s.undoCw} />
    </ReplicaShell>
  );
}

/* ---------------- Viki replica ---------------- */
function VikiCard({
  drama,
  resumeEp,
  progress,
  onOpen,
  onRemove,
}: {
  drama: CardDrama;
  resumeEp?: number;
  progress?: number;
  onOpen: (id: string) => void;
  onRemove?: () => void;
}) {
  const ep = resumeEp ?? 1;
  const ctxProgress = useProgress(drama.id);
  const shownProgress = progress ?? (ctxProgress != null ? ctxProgress * 100 : undefined);
  return (
    <div
      className="group w-36 shrink-0 sm:w-44"
      onMouseEnter={() => prefetchDetail(drama.id)}
      onFocus={() => prefetchDetail(drama.id)}
    >
      <div
        className="nf-card relative aspect-[3/4] cursor-pointer overflow-hidden rounded-lg transition duration-300 group-hover:scale-[1.04] group-hover:shadow-[0_14px_36px_rgba(0,0,0,0.75)]"
        onClick={() => onOpen(drama.id)}
      >
        <Poster title={drama.title} posterUrl={drama.poster_url} className="h-full w-full" sizes="(max-width: 640px) 144px, 176px" />
        {onRemove && <RemoveCwButton title={drama.title} onRemove={onRemove} />}
        {drama.has_subtitles ? (
          <span className="absolute right-1.5 top-1.5 rounded bg-[#00c3d4] px-1.5 py-0.5 text-[10px] font-bold text-[#04222a]">EN SUBS</span>
        ) : null}
        {shownProgress != null && (
          <span className="absolute inset-x-0 bottom-0 z-10 h-1 bg-white/25">
            <span className="block h-full bg-[#00c3d4]" style={{ width: `${Math.min(100, Math.max(2, shownProgress))}%` }} />
          </span>
        )}
        <CardActions drama={drama} ep={ep} onOpen={onOpen} resumeEp={resumeEp} />
      </div>
      <p className="mt-2 line-clamp-1 text-sm font-semibold text-white">{drama.title}</p>
      <p className="mt-0.5 text-xs text-white/55">
        {drama.imdb_wr ? <span className="font-semibold text-[#ffd34d]">★ {drama.imdb_wr.toFixed(1)}</span> : null}
        {drama.imdb_wr && drama.episode_count ? " · " : ""}
        {drama.episode_count ? `${drama.episode_count} eps` : ""}
        {genreLine(drama) ? ` · ${genreLine(drama)}` : ""}
      </p>
    </div>
  );
}

function VikiHomeView({ data }: { data: NetflixHomeData }) {
  const s = useHomeState(data);
  const card = (d: CardDrama) => <VikiCard drama={d} resumeEp={s.resumeMap.get(d.id)?.episode} onOpen={s.open} />;
  const cwCard = (c: ContinueItem) => <VikiCard drama={c} resumeEp={c.episode} progress={s.progressOf(c)} onOpen={s.open} onRemove={() => s.removeCw(c.id)} />;
  return (
    <ReplicaShell theme="viki">
      <ReplicaHero
        data={data}
        s={s}
        kicker="VIKI-STYLE ORIGINALS"
        indicators="dots"
        ctaClass="bg-[#00c3d4] text-[#04222a] hover:bg-[#33d3e2] !rounded-full"
      />
      <main className="relative z-10 -mt-16">
        <SpecialRows data={data} s={s} renderCard={card} renderCwCard={cwCard} />
        {data.subtitled && data.subtitled.length > 0 && (
          <HomeRow title="Subtitled Dramas" href="/subtitles">
            {data.subtitled.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.top10.length > 0 && (
          <HomeRow title="Top Rated" href="/top-imdb">
            {data.top10.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.trending.length > 0 && (
          <HomeRow title="Trending" href="/explore">
            {data.trending.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.freshArrivals.length > 0 && (
          <HomeRow title={freshTitle("New Releases", data.newThisWeek)} href="/new">
            {data.freshArrivals.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        <Top10Row top10={data.top10} resumeMap={s.resumeMap} open={s.open} />
        <GenreRows data={data} renderCard={card} suffix="" />
      </main>
      <HomeModal data={data} s={s} />
      <CwToast removedCw={s.removedCw} undoCw={s.undoCw} />
    </ReplicaShell>
  );
}

/* ---------------- Indian apps replica (JioHotstar / Zee5 / SonyLIV) ---------------- */
const INDIAN_CONFIG: Record<string, { kicker: string; freshLabel: string; trendLabel: string; cta: string }> = {
  hotstar: { kicker: "SHORTDRAMA SPECIALS", freshLabel: "Latest Releases", trendLabel: "Popular Now", cta: "bg-[#1f80e0] text-white hover:bg-[#4a9be8] !rounded-full" },
  zee5: { kicker: "SHORTDRAMA ORIGINALS", freshLabel: "New Releases", trendLabel: "Trending Now", cta: "bg-[#8230c6] text-white hover:bg-[#9a4ed8] !rounded-full" },
  sonyliv: { kicker: "SHORTDRAMA ORIGINALS", freshLabel: "Latest Episodes", trendLabel: "Trending Now", cta: "bg-[#00b8f0] text-white hover:bg-[#33c6f5] !rounded-full" },
};

function IndianAppHomeView({ data, theme }: { data: NetflixHomeData; theme: SiteTheme }) {
  const s = useHomeState(data);
  const cfg = INDIAN_CONFIG[theme] ?? INDIAN_CONFIG.hotstar;
  const card = (d: CardDrama) => <NfCard drama={d} resumeEp={s.resumeMap.get(d.id)?.episode} onOpen={s.open} />;
  const cwCard = (c: ContinueItem) => <NfCard drama={c} resumeEp={c.episode} progress={s.progressOf(c)} onOpen={s.open} onRemove={() => s.removeCw(c.id)} />;
  return (
    <ReplicaShell theme={theme}>
      <ReplicaHero data={data} s={s} kicker={cfg.kicker} indicators="dots" ctaClass={cfg.cta} heightClass="h-[60svh] min-h-[420px] sm:h-[74vh]" />
      <main className="relative z-10 -mt-10">
        <ChipsRow
          items={[
            { label: "All", href: "/browse" },
            ...data.genreRows.map((r) => ({ label: r.genre, href: `/genre/${encodeURIComponent(r.genre)}` })),
            { label: "New", href: "/new" },
            { label: "Top Rated", href: "/top-imdb" },
          ]}
        />
        <SpecialRows data={data} s={s} renderCard={card} renderCwCard={cwCard} />
        {data.freshArrivals.length > 0 && (
          <HomeRow title={freshTitle(cfg.freshLabel, data.newThisWeek)} href="/new">
            {data.freshArrivals.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        {data.trending.length > 0 && (
          <HomeRow title={cfg.trendLabel} href="/explore">
            {data.trending.map((d) => (
              <Fragment key={d.id}>{card(d)}</Fragment>
            ))}
          </HomeRow>
        )}
        <TilesRow
          tiles={data.genreRows.slice(0, 5).map((r) => ({ label: r.genre, href: `/genre/${encodeURIComponent(r.genre)}` }))}
        />
        <Top10Row top10={data.top10} resumeMap={s.resumeMap} open={s.open} />
        <GenreRows data={data} renderCard={card} />
      </main>
      <HomeModal data={data} s={s} />
      <CwToast removedCw={s.removedCw} undoCw={s.undoCw} />
    </ReplicaShell>
  );
}

/* ---------------- YouTube replica ---------------- */
function YtCard({
  drama,
  resumeEp,
  progress,
  onOpen,
  onRemove,
}: {
  drama: CardDrama;
  resumeEp?: number;
  progress?: number;
  onOpen: (id: string) => void;
  onRemove?: () => void;
}) {
  const ep = resumeEp ?? 1;
  const ctxProgress = useProgress(drama.id);
  const shownProgress = progress ?? (ctxProgress != null ? ctxProgress * 100 : undefined);
  const channel = drama.platform ? formatPlatform(drama.platform) : "ShortDrama";
  return (
    <div className="group" onMouseEnter={() => prefetchDetail(drama.id)} onFocus={() => prefetchDetail(drama.id)}>
      <div
        className="relative aspect-video cursor-pointer overflow-hidden rounded-xl transition duration-200 hover:rounded-none"
        onClick={() => onOpen(drama.id)}
      >
        <Poster title={drama.title} posterUrl={drama.poster_url} className="h-full w-full" sizes="(max-width: 640px) 50vw, 320px" fillMode="blur" />
        {onRemove && <RemoveCwButton title={drama.title} onRemove={onRemove} />}
        {drama.episode_count ? (
          <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-semibold text-white">
            {drama.episode_count} eps
          </span>
        ) : null}
        {shownProgress != null && (
          <span className="absolute inset-x-0 bottom-0 z-10 h-1 bg-white/25">
            <span className="block h-full bg-[#ff0033]" style={{ width: `${Math.min(100, Math.max(2, shownProgress))}%` }} />
          </span>
        )}
        <CardActions drama={drama} ep={ep} onOpen={onOpen} resumeEp={resumeEp} />
      </div>
      <div className="mt-2.5 flex gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-sm font-bold text-white" aria-hidden="true">
          {channel.charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="line-clamp-2 text-sm font-semibold leading-snug text-white">{drama.title}</p>
          <p className="mt-0.5 text-xs text-white/55">{channel}</p>
          <p className="text-xs text-white/55">
            {[drama.episode_count ? `${drama.episode_count} episodes` : "", drama.imdb_wr ? `★ ${drama.imdb_wr.toFixed(1)}` : "", genreLine(drama)].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>
    </div>
  );
}

const YT_SIDEBAR: { label: string; href: string; glyph: string }[] = [
  { label: "Home", href: "/", glyph: "⌂" },
  { label: "Shorts", href: "/new", glyph: "▶" },
  { label: "Subscriptions", href: "/explore", glyph: "▦" },
  { label: "You", href: "/favourites", glyph: "◉" },
  { label: "Watch Later", href: "/watch-later", glyph: "◷" },
  { label: "Top Rated", href: "/top-imdb", glyph: "★" },
  { label: "Browse All", href: "/browse", glyph: "≡" },
];

function YouTubeHomeView({ data }: { data: NetflixHomeData }) {
  const s = useHomeState(data);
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
  const card = (d: CardDrama) => <YtCard drama={d} resumeEp={s.resumeMap.get(d.id)?.episode} onOpen={s.open} />;
  return (
    <ReplicaShell theme="youtube">
      <div className="flex pt-[81px]">
        <aside className="sticky top-[81px] hidden h-[calc(100vh-81px)] w-60 shrink-0 overflow-y-auto px-3 py-4 lg:block" aria-label="YouTube-style sidebar">
          {YT_SIDEBAR.map((item, i) => (
            <Link
              key={item.label}
              href={item.href}
              className={`flex items-center gap-5 rounded-lg px-3 py-2.5 text-sm ${i === 0 ? "bg-white/10 font-semibold text-white" : "text-white/85 hover:bg-white/10"}`}
            >
              <span className="w-5 text-center text-base" aria-hidden="true">{item.glyph}</span>
              {item.label}
            </Link>
          ))}
          <div className="my-3 border-t border-white/10" />
          <p className="px-3 py-1 text-sm font-semibold text-white">Genres</p>
          {data.genreRows.map((r) => (
            <Link key={r.genre} href={`/genre/${encodeURIComponent(r.genre)}`} className="flex items-center gap-5 rounded-lg px-3 py-2 text-sm text-white/85 hover:bg-white/10">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/15 text-[11px] font-bold" aria-hidden="true">{r.genre.charAt(0)}</span>
              {r.genre}
            </Link>
          ))}
        </aside>
        <main className="min-w-0 flex-1 px-4 sm:px-6">
          <ChipsRow
            items={[
              { label: "All", href: "/browse" },
              ...data.genreRows.map((r) => ({ label: r.genre, href: `/genre/${encodeURIComponent(r.genre)}` })),
              { label: "New", href: "/new" },
              { label: "Top Rated", href: "/top-imdb" },
            ]}
          />
          {s.cwItems.length > 0 && (
            <section className="mt-4">
              <h2 className="mb-3 text-lg font-bold text-white">Continue watching</h2>
              <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 xl:grid-cols-4">
                {s.cwItems.slice(0, 8).map((c) => (
                  <YtCard key={c.id} drama={c} resumeEp={c.episode} progress={s.progressOf(c)} onOpen={s.open} onRemove={() => s.removeCw(c.id)} />
                ))}
              </div>
            </section>
          )}
          <section className="mt-8">
            <h2 className="mb-3 text-lg font-bold text-white">Recommended</h2>
            <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 xl:grid-cols-4">
              {gridDramas.map((d) => (
                <Fragment key={d.id}>{card(d)}</Fragment>
              ))}
            </div>
          </section>
          {data.dailyPicks.length > 0 && (
            <section className="mt-10">
              <h2 className="mb-3 text-lg font-bold text-white">Today's Picks <span className="ml-2 text-sm font-medium text-white/50">{data.dailyLabel}</span></h2>
              <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 xl:grid-cols-4">
                {data.dailyPicks.slice(0, 8).map((d) => (
                  <Fragment key={d.id}>{card(d)}</Fragment>
                ))}
              </div>
            </section>
          )}
          {data.becauseYouWatched && data.becauseYouWatched.dramas.length > 0 && (
            <section className="mt-10">
              <h2 className="mb-3 text-lg font-bold text-white">Because you watched “{data.becauseYouWatched.sourceTitle}”</h2>
              <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 xl:grid-cols-4">
                {data.becauseYouWatched.dramas.slice(0, 8).map((d) => (
                  <Fragment key={d.id}>{card(d)}</Fragment>
                ))}
              </div>
            </section>
          )}
          {data.myList.length > 0 && (
            <section className="mt-10">
              <h2 className="mb-3 text-lg font-bold text-white">Your library</h2>
              <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 xl:grid-cols-4">
                {data.myList.slice(0, 8).map((d) => (
                  <Fragment key={d.id}>{card(d)}</Fragment>
                ))}
              </div>
            </section>
          )}
          {data.freshArrivals.length > 0 && (
            <section className="mt-10">
              <h2 className="mb-3 text-lg font-bold text-white">{freshTitle("New this week", data.newThisWeek)}</h2>
              <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 xl:grid-cols-4">
                {data.freshArrivals.slice(0, 8).map((d) => (
                  <YtCard key={d.id} drama={d} resumeEp={s.resumeMap.get(d.id)?.episode} onOpen={s.open} />
                ))}
              </div>
            </section>
          )}
          {data.top10.length > 0 && (
            <section className="mt-10">
              <h2 className="mb-3 text-lg font-bold text-white">Top 10 Series Today</h2>
              <div className="no-scrollbar flex gap-3 overflow-x-auto pb-2">
                {data.top10.slice(0, 10).map((d, i) => (
                  <div key={d.id} className="flex shrink-0 items-end">
                    <span aria-hidden="true" className={`z-0 font-black leading-[0.78] text-transparent ${i === 9 ? "-mr-6 tracking-tighter" : "-mr-3"} text-[clamp(90px,12vw,150px)] [-webkit-text-stroke:3px_#f5f5f1]`}>{i + 1}</span>
                    <div className="z-10 w-52 sm:w-60">
                      <YtCard drama={d} resumeEp={s.resumeMap.get(d.id)?.episode} onOpen={s.open} />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
          {data.genreRows.map((row) => (
            <section key={row.genre} className="mt-10">
              <h2 className="mb-3 text-lg font-bold text-white">
                <Link href={`/genre/${encodeURIComponent(row.genre)}`} className="hover:text-white/80">{row.genre}</Link>
              </h2>
              <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 xl:grid-cols-4">
                {row.dramas.slice(0, 8).map((d) => (
                  <Fragment key={d.id}>{card(d)}</Fragment>
                ))}
              </div>
            </section>
          ))}
        </main>
      </div>
      <HomeModal data={data} s={s} />
      <CwToast removedCw={s.removedCw} undoCw={s.undoCw} />
    </ReplicaShell>
  );
}
