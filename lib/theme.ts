export type SiteTheme = "classic" | "netflix" | "max";

export const THEME_STORAGE_KEY = "sd_theme";
export const THEME_COOKIE = "sd_theme";
export const THEME_EVENT = "sd-theme";

export function currentTheme(): SiteTheme {
  if (typeof document === "undefined") return "netflix";
  const t = document.documentElement.dataset.theme;
  return t === "classic" || t === "max" ? t : "netflix";
}

/**
 * Persist the theme in a cookie (so the server renders only the active
 * branch + fetches only its data) and localStorage (back-compat).
 */
export function setTheme(theme: SiteTheme) {
  document.documentElement.dataset.theme = theme;
  try {
    document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; SameSite=Lax`;
  } catch {}
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {}
  window.dispatchEvent(new Event(THEME_EVENT));
}
