export type SiteTheme = "classic" | "netflix";

export const THEME_STORAGE_KEY = "sd_theme";
export const THEME_EVENT = "sd-theme";

export function currentTheme(): SiteTheme {
  if (typeof document === "undefined") return "classic";
  return document.documentElement.dataset.theme === "netflix"
    ? "netflix"
    : "classic";
}

export function setTheme(theme: SiteTheme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {}
  window.dispatchEvent(new Event(THEME_EVENT));
}
