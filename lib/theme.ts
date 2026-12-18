export type SiteTheme =
  | "classic"
  | "netflix"
  | "max"
  | "disney"
  | "prime"
  | "apple"
  | "crunchyroll"
  | "hulu"
  | "peacock"
  | "hotstar"
  | "paramount"
  | "viki"
  | "zee5"
  | "sonyliv"
  | "youtube";

export interface ThemeMeta {
  id: SiteTheme;
  label: string;
  /** Accent dot shown in the picker. */
  dot: string;
  /** Hero eyebrow line on the stream home. */
  kicker: string;
}

/** Every theme except Classic shares the stream (billboard) home layout. */
export const THEMES: ThemeMeta[] = [
  { id: "netflix", label: "Netflix", dot: "#e50914", kicker: "SHORTDRAMAS ORIGINAL" },
  { id: "max", label: "Max", dot: "#1ce783", kicker: "SHORTDRAMAS ORIGINAL" },
  { id: "disney", label: "Disney+", dot: "#2f80ed", kicker: "SHORTDRAMAS ORIGINAL" },
  { id: "prime", label: "Prime Video", dot: "#00a8e1", kicker: "INCLUDED WITH YOUR LIBRARY" },
  { id: "apple", label: "Apple TV+", dot: "#f5f5f7", kicker: "SHORTDRAMAS ORIGINAL" },
  { id: "crunchyroll", label: "Crunchyroll", dot: "#f47521", kicker: "NEW EPISODES DAILY" },
  { id: "hulu", label: "Hulu", dot: "#1ce783", kicker: "SHORTDRAMAS ORIGINAL" },
  { id: "peacock", label: "Peacock", dot: "#7b5cf0", kicker: "TRENDING THIS WEEK" },
  { id: "hotstar", label: "JioHotstar", dot: "#1f80e0", kicker: "SPECIALS" },
  { id: "paramount", label: "Paramount+", dot: "#0064ff", kicker: "SHORTDRAMAS ORIGINAL" },
  { id: "viki", label: "Viki", dot: "#00c3d4", kicker: "ENGLISH SUBS · NEW EPISODES" },
  { id: "zee5", label: "Zee5", dot: "#a855f7", kicker: "SHORTDRAMAS ORIGINAL" },
  { id: "sonyliv", label: "SonyLIV", dot: "#2f6fed", kicker: "SHORTDRAMAS ORIGINAL" },
  { id: "youtube", label: "YouTube", dot: "#ff0000", kicker: "SHORTDRAMAS ORIGINAL" },
  { id: "classic", label: "Classic", dot: "#00c3d4", kicker: "SHORTDRAMAS ORIGINAL" },
];

export const THEME_IDS = THEMES.map((t) => t.id) as SiteTheme[];

export function isSiteTheme(v: string | undefined | null): v is SiteTheme {
  return !!v && (THEME_IDS as string[]).includes(v);
}

export function themeMeta(id: SiteTheme): ThemeMeta {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

export const THEME_STORAGE_KEY = "sd_theme";
export const THEME_COOKIE = "sd_theme";
export const THEME_EVENT = "sd-theme";

export function currentTheme(): SiteTheme {
  if (typeof document === "undefined") return "netflix";
  const t = document.documentElement.dataset.theme;
  return isSiteTheme(t) ? t : "netflix";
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
