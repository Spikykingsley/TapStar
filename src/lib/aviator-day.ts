// Daily reset for TapStar Aviator: 01:00 UTC, the same as in Ninja Turtle.
const DAY_OFFSET_MS = 3600_000;

export function dayKey(d = new Date()) {
  return new Date(d.getTime() + DAY_OFFSET_MS).toISOString().slice(0, 10);
}
