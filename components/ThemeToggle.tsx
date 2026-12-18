"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { currentTheme, setTheme, THEME_EVENT, type SiteTheme } from "@/lib/theme";

const ORDER: SiteTheme[] = ["classic", "netflix", "max"];
const LABELS: Record<SiteTheme, string> = {
  classic: "Classic",
  netflix: "Netflix",
  max: "Max",
};

/** Classic / Netflix / Max theme switch for the site chrome (cycles). */
export default function ThemeToggle() {
  const router = useRouter();
  const [theme, setLocal] = useState<SiteTheme>("classic");

  useEffect(() => {
    const sync = () => setLocal(currentTheme());
    sync();
    window.addEventListener(THEME_EVENT, sync);
    return () => window.removeEventListener(THEME_EVENT, sync);
  }, []);

  const next = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length];
  const flip = () => {
    setTheme(next);
    // Server renders only the active theme branch — refresh to swap it.
    router.refresh();
  };

  return (
    <button
      type="button"
      onClick={flip}
      aria-pressed={theme !== "classic"}
      title={`Theme: ${LABELS[theme]} — switch to ${LABELS[next]}`}
      className="flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-muted transition-colors hover:text-text"
    >
      <span aria-hidden="true">{theme === "max" ? "▶" : theme === "netflix" ? "▦" : "▤"}</span>
      <span className="hidden sm:inline">{LABELS[theme]}</span>
    </button>
  );
}
