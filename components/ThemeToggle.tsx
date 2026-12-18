"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { currentTheme, setTheme, THEME_EVENT, type SiteTheme } from "@/lib/theme";

/** Classic / Netflix theme switch for the site chrome. */
export default function ThemeToggle() {
  const router = useRouter();
  const [theme, setLocal] = useState<SiteTheme>("classic");

  useEffect(() => {
    const sync = () => setLocal(currentTheme());
    sync();
    window.addEventListener(THEME_EVENT, sync);
    return () => window.removeEventListener(THEME_EVENT, sync);
  }, []);

  const flip = () => {
    setTheme(theme === "netflix" ? "classic" : "netflix");
    // Server renders only the active theme branch — refresh to swap it.
    router.refresh();
  };

  return (
    <button
      type="button"
      onClick={flip}
      aria-pressed={theme === "netflix"}
      title={theme === "netflix" ? "Switch to Classic design" : "Switch to Netflix design"}
      className="flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-muted transition-colors hover:text-text"
    >
      <span aria-hidden="true">{theme === "netflix" ? "▦" : "▤"}</span>
      <span className="hidden sm:inline">{theme === "netflix" ? "Netflix" : "Classic"}</span>
    </button>
  );
}
