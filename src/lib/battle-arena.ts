// TapStar Battle: the two live games (PvP Battle and Ice vs Fire), shared by the server and the page.
// Amounts are stored units (shown as TON, see battle.ts).

export type ArenaGame = "pvp" | "icefire";
export type ArenaSide = "pvp" | "ice" | "fire";

export interface ArenaBots {
  /** House players join so rounds never sit empty. They use the house's money, never a player's. */
  enabled: boolean;
  /** Smallest and biggest amount a bot puts in (stored units). */
  minStake: number;
  maxStake: number;
  /** Seconds a round waits for real players before a bot joins. */
  waitSeconds: number;
}

export interface ArenaGameSettings {
  enabled: boolean;
  /** Smallest amount per join and most one player can have in one round (0 = no limit). */
  minBet: number;
  maxBet: number;
  /** Countdown before the result. PvP: starts when a second player joins. Ice vs Fire: starts with the first join. */
  countdownSeconds: number;
  /** How long the spin (PvP) or the bouncing ball (Ice vs Fire) plays. */
  animSeconds: number;
  /** Seconds the result stays on screen before the next round. */
  pauseSeconds: number;
  /** House fee: the share the house keeps of the money won from other players. */
  feePct: number;
  bots: ArenaBots;
}

export interface ArenaConfig {
  pvp: ArenaGameSettings;
  icefire: ArenaGameSettings;
}

export const ARENA_BOT_NAMES: Record<ArenaSide, string> = { pvp: "PvP BOT", ice: "Ice BOT", fire: "Fire BOT" };

/** Defaults in stored units where 1,000,000 units = 1 TON. */
export function defaultArena(unit = 1_000_000): ArenaConfig {
  const bots = (min: number, max: number, wait: number): ArenaBots => ({ enabled: true, minStake: Math.round(min * unit), maxStake: Math.round(max * unit), waitSeconds: wait });
  return {
    pvp: { enabled: true, minBet: Math.round(0.1 * unit), maxBet: Math.round(100 * unit), countdownSeconds: 20, animSeconds: 7, pauseSeconds: 5, feePct: 5, bots: bots(0.1, 1, 15) },
    icefire: { enabled: true, minBet: Math.round(0.1 * unit), maxBet: Math.round(100 * unit), countdownSeconds: 15, animSeconds: 5, pauseSeconds: 5, feePct: 5, bots: bots(0.1, 1, 5) },
  };
}

const num = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const int = (v: unknown, min: number, max: number, fallback: number) => Math.floor(num(v, min, max, fallback));

function gameSettings(raw: unknown, d: ArenaGameSettings): ArenaGameSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<ArenaGameSettings>;
  const b = (r.bots && typeof r.bots === "object" ? r.bots : {}) as Partial<ArenaBots>;
  const minBet = int(r.minBet, 1, 1e15, d.minBet);
  const minStake = int(b.minStake, 1, 1e15, d.bots.minStake);
  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : d.enabled,
    minBet,
    maxBet: int(r.maxBet, 0, 1e15, d.maxBet),
    countdownSeconds: int(r.countdownSeconds, 5, 300, d.countdownSeconds),
    animSeconds: int(r.animSeconds, 3, 20, d.animSeconds),
    pauseSeconds: int(r.pauseSeconds, 2, 60, d.pauseSeconds),
    feePct: Math.round(num(r.feePct, 0, 50, d.feePct) * 100) / 100,
    bots: {
      enabled: typeof b.enabled === "boolean" ? b.enabled : d.bots.enabled,
      minStake,
      maxStake: Math.max(minStake, int(b.maxStake, 1, 1e15, d.bots.maxStake)),
      waitSeconds: int(b.waitSeconds, 0, 600, d.bots.waitSeconds),
    },
  };
}

export function normalizeArena(raw: unknown, unit = 1_000_000): ArenaConfig {
  const d = defaultArena(unit);
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<ArenaConfig>;
  return { pvp: gameSettings(r.pvp, d.pvp), icefire: gameSettings(r.icefire, d.icefire) };
}

/** What Ice vs Fire pays back per 1 put in on a side right now, after the fee (0 while nobody is on that side). */
export function sideMultiplier(own: number, other: number, feePct: number): number {
  if (!(own > 0)) return 0;
  return 1 + (Math.max(0, other) * (1 - feePct / 100)) / own;
}

/** The message the round's seed is signed with; players can check: ticket = HMAC-SHA256(seed, FAIR) → first 13 hex / 16^13. */
export const ARENA_FAIR_MESSAGE = "tapstar-battle";

export function ticketFromHex(hex: string): number {
  const n = parseInt(hex.slice(0, 13), 16);
  return Number.isFinite(n) ? n / 2 ** 52 : 0;
}

/* ---------- Live view (what the server sends the page) ---------- */

export interface ArenaEntry {
  id: number;
  name: string;
  side: ArenaSide;
  stake: number;
  win: number;
  bot: boolean;
  mine: boolean;
}

export interface ArenaRound {
  id: number;
  game: ArenaGame;
  hash: string;
  /** When the countdown started / ends (ms), null while waiting. */
  countAt: number | null;
  spinAt: number | null;
  /** When the next round may start (ms), once the round is settled. */
  endAt: number | null;
  settled: boolean;
  void: boolean;
  pool: number;
  ice: number;
  fire: number;
  feePct: number;
  /** Known once settled. */
  ticket: number | null;
  seed: string | null;
  winnerName: string | null;
  winnerEntry: number | null;
  winnerSide: "ice" | "fire" | null;
  payout: number;
}

export interface ArenaLive {
  now: number;
  round: ArenaRound;
  entries: ArenaEntry[];
  coins: number | null;
  last: { name: string; win: number; chance: number; side: string | null } | null;
  topToday: { name: string; win: number; chance: number } | null;
  history: Array<{ id: number; side: string | null; name: string | null; pool: number }>;
}

/** Each entry's win chance in PvP: its share of the pool. */
export function chanceOf(stake: number, pool: number): number {
  return pool > 0 ? stake / pool : 0;
}
