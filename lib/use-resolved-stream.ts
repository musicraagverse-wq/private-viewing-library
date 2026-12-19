"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { resolveStream, StreamResolveError, type ResolvedStream } from "./stream";

export type ResolveStatus = "idle" | "resolving" | "ready" | "error";

/**
 * Session cache of resolved streams. Signed stream URLs live for hours,
 * so caching 30 minutes makes episode re-clicks instant and lets us
 * prefetch the next episode while the current one plays.
 */
const TTL_MS = 30 * 60 * 1000;
const cache = new Map<string, { stream: ResolvedStream; at: number }>();
const inflight = new Map<string, Promise<ResolvedStream>>();

function key(dramaId: string, episode: number) {
  return `${dramaId}:${episode}`;
}

function resolveCached(dramaId: string, episode: number): Promise<ResolvedStream> {
  const k = key(dramaId, episode);
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.stream);
  const pending = inflight.get(k);
  if (pending) return pending;
  const p = resolveStream(dramaId, episode)
    .then((s) => {
      cache.set(k, { stream: s, at: Date.now() });
      inflight.delete(k);
      return s;
    })
    .catch((e) => {
      inflight.delete(k);
      throw e;
    });
  inflight.set(k, p);
  return p;
}

/** Warm the cache for an episode (e.g. the next one) without surfacing errors. */
export function prefetchStream(dramaId: string, episode: number) {
  resolveCached(dramaId, episode).catch(() => {});
}

/** Resolve the ChartDrama backup stream for one episode (player failover). */
export function resolveBackupStream(dramaId: string, episode: number): Promise<ResolvedStream> {
  const k = `${key(dramaId, episode)}:fd`;
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.stream);
  const pending = inflight.get(k);
  if (pending) return pending;
  const p = resolveStream(dramaId, episode, "finddrama")
    .then((s) => {
      cache.set(k, { stream: s, at: Date.now() });
      inflight.delete(k);
      return s;
    })
    .catch((e) => {
      inflight.delete(k);
      throw e;
    });
  inflight.set(k, p);
  return p;
}

/**
 * Resolve a fresh stream URL for one episode (resolvable rows only).
 * Enabled=false leaves the state idle. Re-runs when drama/episode change;
 * in-flight resolves are invalidated so a stale response never wins.
 */
export function useResolvedStream(dramaId: string, episode: number, enabled: boolean) {
  const [status, setStatus] = useState<ResolveStatus>("idle");
  const [stream, setStream] = useState<ResolvedStream | null>(null);
  const [error, setError] = useState<StreamResolveError | null>(null);
  const runRef = useRef(0);

  const run = useCallback(
    async (force = false) => {
      const runId = ++runRef.current;
      if (force) cache.delete(key(dramaId, episode));
      setStatus("resolving");
      setError(null);
      try {
        const s = await resolveCached(dramaId, episode);
        if (runRef.current !== runId) return;
        setStream(s);
        setStatus("ready");
      } catch (e) {
        if (runRef.current !== runId) return;
        setError(
          e instanceof StreamResolveError
            ? e
            : new StreamResolveError("upstream_unavailable", true)
        );
        setStatus("error");
      }
    },
    [dramaId, episode]
  );

  useEffect(() => {
    if (!enabled) {
      runRef.current++;
      setStatus("idle");
      setStream(null);
      setError(null);
      return;
    }
    setStream(null);
    run();
    return () => {
      runRef.current++;
    };
  }, [enabled, run]);

  const retry = useCallback(() => {
    run(true);
  }, [run]);

  return { status, stream, error, retry };
}
