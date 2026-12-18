export type SiteTheme = "classic" | "netflix";

export const THEME_STORAGE_KEY = "sd_theme";
export const THEME_COOKIE = "sd_theme";
export const THEME_EVENT = "sd-theme";

export function currentTheme(): SiteTheme {
  if (typeof document === "undefined") return "classic";
  return document.documentElement.dataset.theme === "netflix"
    ? "netflix"
    : "classic";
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
