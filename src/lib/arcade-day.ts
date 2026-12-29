// Daily reset for TapStar Arcade: the same clock as Ninja Turtle. Weeks start on Monday on that clock.
const DAY_OFFSET_MS = 3600_000;

export function dayKey(d = new Date()) {
  return new Date(d.getTime() + DAY_OFFSET_MS).toISOString().slice(0, 10);
}

/** The Monday ("2026-12-28") of the leaderboard week a moment falls in. */
export function weekKey(d = new Date()): string {
  const day = new Date(`${dayKey(d)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

/** The week before a week key. */
export function prevWeekKey(week: string): string {
  const d = new Date(`${week}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 7);
  return d.toISOString().slice(0, 10);
}

/** When a leaderboard week ends (ms), so the screen can count down. */
export function weekEndsAt(week: string): number {
  return Date.parse(`${week}T00:00:00Z`) + 7 * 86_400_000 - DAY_OFFSET_MS;
}

export function isWeekKey(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).getUTCDay() === 1;
}
