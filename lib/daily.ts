/**
 * Daily home-page rotation, seeded by the IST calendar date so the home
 * page refreshes itself every day at Harsh's midnight — no cron needed.
 * Same seed all day = stable picks within the day.
 */

/** Days since epoch in Asia/Kolkata (IST = UTC+5:30, no DST). */
export function istDayNumber(now = new Date()): number {
  const istMs = now.getTime() + 5.5 * 3600 * 1000;
  return Math.floor(istMs / 86400000);
}

/** "Friday, 19 December" in IST, for the Today's Picks heading. */
export function istTodayLabel(now = new Date()): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(now);
}

/** mulberry32 — tiny deterministic PRNG. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic shuffle for a given day (+ salt to vary by use). */
export function dailyShuffle<T>(items: T[], salt = 0): T[] {
  const rand = mulberry32(istDayNumber() * 2654435761 + salt * 40503);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
