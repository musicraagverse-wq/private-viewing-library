"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * Per-drama watched fractions (0..1), hydrated once from the server in
 * the layout — the same pattern as SavedListsProvider. Cards read their
 * fraction to render a Netflix-style progress bar.
 */
const ProgressContext = createContext<Record<string, number>>({});

export function ProgressProvider({
  initial,
  children,
}: {
  initial: Record<string, number>;
  children: ReactNode;
}) {
  return <ProgressContext.Provider value={initial}>{children}</ProgressContext.Provider>;
}

export function useProgress(dramaId: string): number | null {
  const map = useContext(ProgressContext);
  return map[dramaId] ?? null;
}

/** Thin progress bar pinned to a poster's bottom edge. */
export function ProgressBar({ fraction }: { fraction: number }) {
  return (
    <div className="absolute inset-x-0 bottom-0 z-10 h-[3px] bg-white/25" aria-hidden="true">
      <div
        className="h-full bg-primary"
        style={{ width: `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%` }}
      />
    </div>
  );
}
