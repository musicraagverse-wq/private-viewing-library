"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import type Hls from "hls.js";

export interface MiniState {
  dramaId: string;
  episode: number;
  totalEps: number;
  title: string;
  posterUrl: string | null;
  videoUrl: string;
  format?: "hls" | "mp4";
  position: number;
  autoplay: boolean;
}

interface MiniApi {
  current: MiniState | null;
  open: (s: MiniState) => void;
  close: () => void;
}

const MiniContext = createContext<MiniApi>({ current: null, open: () => {}, close: () => {} });

export function useMiniPlayer(): MiniApi {
  return useContext(MiniContext);
}

const STORE_KEY = "sd_mini";

function saveProgress(s: MiniState, position: number, duration?: number) {
  fetch("/api/progress", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      drama_id: s.dramaId,
      episode: s.episode,
      position_seconds: Math.floor(position),
      duration_seconds: duration ? Math.floor(duration) : undefined,
    }),
  }).catch(() => {});
}

/**
 * Floating mini-player: keeps an episode playing in the corner while the
 * user browses. Opened by the watch page when it unmounts mid-play (or
 * via the player's pop-out button). Lives in the layout so it survives
 * in-app navigation; a sessionStorage copy restores it (paused) after a
 * full page reload.
 */
export function MiniPlayerProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<MiniState | null>(null);
  const currentRef = useRef<MiniState | null>(null);
  currentRef.current = current;
  const pathname = usePathname();
  const router = useRouter();

  const persist = useCallback((s: MiniState | null) => {
    try {
      if (s) sessionStorage.setItem(STORE_KEY, JSON.stringify(s));
      else sessionStorage.removeItem(STORE_KEY);
    } catch {}
  }, []);

  const open = useCallback(
    (s: MiniState) => {
      setCurrent(s);
      persist(s);
    },
    [persist]
  );

  const close = useCallback(() => {
    setCurrent(null);
    persist(null);
  }, [persist]);

  // Restore after a full reload (paused — autoplay with sound is blocked).
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(STORE_KEY);
      if (raw) {
        const s = JSON.parse(raw) as MiniState;
        if (s?.dramaId && s?.videoUrl) setCurrent({ ...s, autoplay: false });
      }
    } catch {}
  }, []);

  // Entering any watch page hands playback to the full player.
  useEffect(() => {
    if (pathname?.startsWith("/watch/") && currentRef.current) close();
  }, [pathname, close]);

  return (
    <MiniContext.Provider value={{ current, open, close }}>
      {children}
      {current && (
        <MiniPlayerUI
          key={`${current.dramaId}:${current.episode}:${current.videoUrl}`}
          state={current}
          onClose={close}
          onExpand={async (position, duration) => {
            saveProgress(current, position, duration);
            const target = `/watch/${encodeURIComponent(current.dramaId)}/${current.episode}`;
            close();
            router.push(target);
          }}
          onEndedNext={(position, duration) => {
            saveProgress(current, position, duration);
            if (current.totalEps === 0 || current.episode < current.totalEps) {
              const target = `/watch/${encodeURIComponent(current.dramaId)}/${current.episode + 1}`;
              close();
              router.push(target);
            } else {
              close();
            }
          }}
          onPosition={(position) => {
            const s = currentRef.current;
            if (s) persist({ ...s, position });
          }}
        />
      )}
    </MiniContext.Provider>
  );
}

function MiniPlayerUI({
  state,
  onClose,
  onExpand,
  onEndedNext,
  onPosition,
}: {
  state: MiniState;
  onClose: () => void;
  onExpand: (position: number, duration?: number) => void;
  onEndedNext: (position: number, duration?: number) => void;
  onPosition: (position: number) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(() => {
    if (typeof window === "undefined") return 1;
    const v = parseFloat(localStorage.getItem("sd_volume") ?? "1");
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
  });
  const [needsUnmute, setNeedsUnmute] = useState(false);
  const [frac, setFrac] = useState(0);

  // Attach stream (hls.js on demand, same as the main player).
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let hls: Hls | null = null;
    let cancelled = false;
    const isHls = state.format === "hls" || state.videoUrl.includes(".m3u8");
    const start = () => {
      if (cancelled) return;
      video.playbackRate = (() => {
        const v = parseFloat(localStorage.getItem("sd_speed") ?? "1");
        return [0.5, 0.75, 1, 1.25, 1.5, 2].includes(v) ? v : 1;
      })();
      video.volume = volume;
      if (!state.autoplay) return;
      video
        .play()
        .catch(() => {
          // Sound blocked: fall back to muted playback with an unmute chip.
          video.muted = true;
          setMuted(true);
          setNeedsUnmute(true);
          video.play().catch(() => {});
        });
    };
    if (isHls && !video.canPlayType("application/vnd.apple.mpegurl")) {
      import("hls.js")
        .then(({ default: HlsCtor }) => {
          if (cancelled) return;
          if (HlsCtor.isSupported()) {
            hls = new HlsCtor({ maxBufferLength: 20 });
            hls.loadSource(state.videoUrl);
            hls.attachMedia(video);
            hls.on(HlsCtor.Events.MANIFEST_PARSED, start);
          } else {
            video.src = state.videoUrl;
            start();
          }
        })
        .catch(() => {
          video.src = state.videoUrl;
          start();
        });
    } else {
      video.src = state.videoUrl;
      start();
    }
    return () => {
      cancelled = true;
      hls?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.videoUrl]);

  // Periodic progress save while playing.
  useEffect(() => {
    const id = setInterval(() => {
      const v = videoRef.current;
      if (v && !v.paused && !v.ended) {
        saveProgress(state, v.currentTime, v.duration || undefined);
        onPosition(v.currentTime);
      }
    }, 10000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };

  const closeWithSave = () => {
    const v = videoRef.current;
    if (v) saveProgress(state, v.currentTime, v.duration || undefined);
    onClose();
  };

  return (
    <div className="fixed bottom-4 right-4 z-[90] w-[210px] overflow-hidden rounded-xl bg-black shadow-2xl ring-1 ring-white/20 sm:w-[250px]">
      <div className="relative aspect-[9/16] max-h-[52vh] w-full">
        <video
          ref={videoRef}
          className="h-full w-full object-contain"
          poster={state.posterUrl ?? undefined}
          playsInline
          onClick={toggle}
          onLoadedMetadata={(e) => {
            if (state.position > 0) e.currentTarget.currentTime = state.position;
          }}
          onPlay={() => setPlaying(true)}
          onPause={(e) => {
            setPlaying(false);
            saveProgress(state, e.currentTarget.currentTime, e.currentTarget.duration || undefined);
            onPosition(e.currentTarget.currentTime);
          }}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            setFrac(v.duration ? v.currentTime / v.duration : 0);
          }}
          onEnded={(e) => onEndedNext(e.currentTarget.duration || 0, e.currentTarget.duration || undefined)}
        />
        {!playing && (
          <button
            onClick={toggle}
            className="absolute inset-0 flex items-center justify-center bg-black/30 text-4xl text-white"
            aria-label="Play"
          >
            ▶
          </button>
        )}
        {needsUnmute && (
          <button
            onClick={() => {
              const v = videoRef.current;
              if (v) {
                v.muted = false;
                setMuted(false);
                setNeedsUnmute(false);
              }
            }}
            className="absolute left-2 top-2 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-bold text-white"
          >
            🔇 Tap to unmute
          </button>
        )}
        <div className="absolute right-2 top-2 flex gap-1.5">
          <button
            onClick={() => {
              const v = videoRef.current;
              onExpand(v?.currentTime ?? state.position, v?.duration || undefined);
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black/90"
            aria-label="Expand to full player"
            title="Expand"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} className="h-4 w-4" aria-hidden="true">
              <path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            onClick={closeWithSave}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black/90"
            aria-label="Close mini player"
            title="Close"
          >
            ✕
          </button>
        </div>
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-3 pb-2.5 pt-8">
          <p className="truncate text-xs font-bold text-white">{state.title}</p>
          <div className="mt-0.5 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-white/70">Episode {state.episode}</span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => {
                  const v = videoRef.current;
                  if (!v) return;
                  v.muted = !v.muted;
                  setMuted(v.muted);
                  if (!v.muted) setNeedsUnmute(false);
                  try {
                    localStorage.setItem("sd_muted", v.muted ? "1" : "0");
                  } catch {}
                }}
                className="rounded px-1 text-sm text-white hover:bg-white/10"
                aria-label={muted ? "Unmute" : "Mute"}
              >
                {muted || volume === 0 ? "🔇" : "🔊"}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={muted ? 0 : Math.round(volume * 100)}
                onChange={(e) => {
                  const v = videoRef.current;
                  const val = Number(e.target.value) / 100;
                  setVolume(val);
                  if (v) {
                    v.volume = val;
                    v.muted = val === 0;
                    setMuted(val === 0);
                    if (val > 0) setNeedsUnmute(false);
                  }
                  try {
                    localStorage.setItem("sd_volume", String(val));
                    localStorage.setItem("sd_muted", val === 0 ? "1" : "0");
                  } catch {}
                }}
                className="w-14 cursor-pointer accent-primary"
                aria-label="Volume"
                title="Volume"
              />
            </div>
          </div>
          <div
            className="mt-1.5 h-1 cursor-pointer rounded bg-white/25"
            onClick={(e) => {
              const v = videoRef.current;
              if (!v || !v.duration) return;
              const rect = e.currentTarget.getBoundingClientRect();
              v.currentTime = ((e.clientX - rect.left) / rect.width) * v.duration;
            }}
            role="progressbar"
            aria-label="Seek"
          >
            <div className="h-full rounded bg-primary" style={{ width: `${Math.round(frac * 100)}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}
