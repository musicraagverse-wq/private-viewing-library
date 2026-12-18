"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { currentTheme, setTheme, themeMeta, THEMES, THEME_EVENT, type SiteTheme } from "@/lib/theme";

/**
 * Theme picker for the site chrome: a dropdown listing every theme with its
 * accent dot. Selecting one writes the cookie and refreshes so the server
 * re-renders the active branch.
 */
export default function ThemeToggle() {
  const router = useRouter();
  const [theme, setLocal] = useState<SiteTheme>("netflix");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sync = () => setLocal(currentTheme());
    sync();
    window.addEventListener(THEME_EVENT, sync);
    return () => window.removeEventListener(THEME_EVENT, sync);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const pick = (t: SiteTheme) => {
    setOpen(false);
    if (t === theme) return;
    setTheme(t);
    // Server renders only the active theme branch — refresh to swap it.
    router.refresh();
  };

  const meta = themeMeta(theme);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={`Theme: ${meta.label} — change theme`}
        className="flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-muted transition-colors hover:text-text"
      >
        <span
          aria-hidden="true"
          className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/25"
          style={{ background: meta.dot }}
        />
        <span className="hidden sm:inline">{meta.label}</span>
        <span aria-hidden="true" className="text-[9px]">▾</span>
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Choose theme"
          className="absolute right-0 top-full z-[95] mt-2 max-h-[70vh] w-52 overflow-y-auto rounded-xl border border-border bg-surface p-1.5 shadow-[0_16px_48px_rgba(0,0,0,0.7)]"
        >
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="menuitemradio"
              aria-checked={t.id === theme}
              onClick={() => pick(t.id)}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold transition-colors hover:bg-card ${
                t.id === theme ? "text-text" : "text-muted"
              }`}
            >
              <span
                aria-hidden="true"
                className="h-3 w-3 shrink-0 rounded-full ring-1 ring-white/25"
                style={{ background: t.dot }}
              />
              <span className="flex-1">{t.label}</span>
              {t.id === theme && <span aria-hidden="true" className="text-primary">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
