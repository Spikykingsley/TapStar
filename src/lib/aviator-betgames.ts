// The six bet games on Aviator's Games tab. Pure code (no server or browser parts), shared by both.
// Every amount is in stored units (see setAviatorUnits in ./aviator): the screens show them as TON.
// The server draws every outcome; the secret part of a running game never leaves the server.

export type BetGameId = "balloon" | "tower" | "mines" | "plinko" | "chicken" | "limbo";
export const BET_GAME_IDS: BetGameId[] = ["balloon", "tower", "mines", "plinko", "chicken", "limbo"];

export const BET_GAME_INFO: Record<BetGameId, { name: string; emoji: string; blurb: string }> = {
  balloon: { name: "Balloon Bomb", emoji: "🎈", blurb: "Pump the balloon and cash out before it pops" },
  tower: { name: "Tower Rush", emoji: "🏰", blurb: "Climb floor by floor. Miss the bomb, win more" },
  mines: { name: "Mines", emoji: "💣", blurb: "Open tiles and stay away from the mines" },
  plinko: { name: "Plinko", emoji: "🔵", blurb: "Drop the ball and land on a multiplier" },
  chicken: { name: "Chicken Road", emoji: "🐔", blurb: "Cross lane by lane before you get hit" },
  limbo: { name: "Limbo", emoji: "🚀", blurb: "Pick a target and see if the rocket goes past it" },
};

export interface BetGameSettings {
  enabled: boolean;
  /** Smallest bet, in units. Default 0.2 TON. */
  minBet: number;
  /** Biggest bet, in units (0 = no limit). */
  maxBet: number;
  /** Long-run share of bets paid back (house edge = 100 − this). */
  payoutPct: number;
  /** Most one bet can win, in units (0 = no limit). */
  maxWin: number;
}

const DEFAULT_UNIT = 1_000_000;

export function defaultBetGames(unit = DEFAULT_UNIT): Record<BetGameId, BetGameSettings> {
  const out = {} as Record<BetGameId, BetGameSettings>;
  for (const id of BET_GAME_IDS) out[id] = { enabled: true, minBet: Math.round(0.2 * unit), maxBet: 10 * unit, payoutPct: 97, maxWin: 100 * unit };
  return out;
}

const int = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function normalizeBetGames(raw: unknown, unit: number): Record<BetGameId, BetGameSettings> {
  const d = defaultBetGames(unit);
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const out = {} as Record<BetGameId, BetGameSettings>;
  for (const id of BET_GAME_IDS) {
    const g = r[id] && typeof r[id] === "object" ? r[id] : {};
    const minBet = int(g.minBet, 1, 1_000_000_000_000, d[id].minBet);
    const maxBet = int(g.maxBet, 0, 1_000_000_000_000_000, d[id].maxBet);
    out[id] = {
      enabled: typeof g.enabled === "boolean" ? g.enabled : d[id].enabled,
      minBet,
      maxBet: maxBet > 0 ? Math.max(minBet, maxBet) : 0,
      payoutPct: Math.min(99, Math.max(50, Number(g.payoutPct) || d[id].payoutPct)),
      maxWin: int(g.maxWin, 0, 1_000_000_000_000_000, d[id].maxWin),
    };
  }
  return out;
}

/* ---------- Game options ---------- */

export const TOWER_FLOORS = 8;
export type TowerLevel = "easy" | "medium" | "hard" | "expert";
export const TOWER_LEVELS: Record<TowerLevel, { label: string; tiles: number; bombs: number }> = {
  easy: { label: "Easy", tiles: 4, bombs: 1 },
  medium: { label: "Medium", tiles: 3, bombs: 1 },
  hard: { label: "Hard", tiles: 2, bombs: 1 },
  expert: { label: "Expert", tiles: 3, bombs: 2 },
};

export const MINES_TILES = 25;

export const CHICKEN_LANES = 20;
export type ChickenLevel = "easy" | "medium" | "hard" | "hardcore";
/** Chance to cross one lane safely. */
export const CHICKEN_LEVELS: Record<ChickenLevel, { label: string; safe: number }> = {
  easy: { label: "Easy", safe: 24 / 25 },
  medium: { label: "Medium", safe: 22 / 25 },
  hard: { label: "Hard", safe: 20 / 25 },
  hardcore: { label: "Hardcore", safe: 15 / 25 },
};

export const PLINKO_ROWS = 12;
export type PlinkoRisk = "low" | "medium" | "high";
const PLINKO_BASE: Record<PlinkoRisk, number[]> = {
  low: [10, 3, 1.6, 1.4, 1.1, 1, 0.5, 1, 1.1, 1.4, 1.6, 3, 10],
  medium: [33, 11, 4, 2, 1.1, 0.6, 0.3, 0.6, 1.1, 2, 4, 11, 33],
  high: [170, 24, 8.1, 2, 0.7, 0.2, 0.2, 0.2, 0.7, 2, 8.1, 24, 170],
};
export const PLINKO_RISKS: Record<PlinkoRisk, string> = { low: "Low", medium: "Medium", high: "High" };

export const LIMBO_MIN = 1.01;
export const LIMBO_MAX = 1000;

/** Balloon multipliers, one per pump. */
export const BALLOON_STEPS = 60;
export function balloonMult(pumps: number): number {
  if (pumps <= 0) return 1;
  return Math.floor(Math.pow(1.12, pumps) * 100) / 100;
}

const floor2 = (x: number) => Math.floor(x * 100 + 1e-9) / 100;

function binom(n: number, k: number): number {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

/** Plinko slot multipliers scaled so the long-run payout matches the admin's percent. */
export function plinkoTable(risk: PlinkoRisk, payoutPct: number): number[] {
  const base = PLINKO_BASE[risk];
  const n = PLINKO_ROWS;
  let ev = 0;
  base.forEach((m, i) => (ev += (m * binom(n, i)) / Math.pow(2, n)));
  return base.map((m) => floor2((m * (payoutPct / 100)) / ev));
}

export function towerMult(level: TowerLevel, floors: number, payoutPct: number): number {
  if (floors <= 0) return 1;
  const l = TOWER_LEVELS[level];
  const safe = (l.tiles - l.bombs) / l.tiles;
  return floor2((payoutPct / 100) / Math.pow(safe, floors));
}

export function minesMult(mines: number, safeOpened: number, payoutPct: number): number {
  if (safeOpened <= 0) return 1;
  let p = 1;
  for (let i = 0; i < safeOpened; i++) p *= (MINES_TILES - mines - i) / (MINES_TILES - i);
  return floor2((payoutPct / 100) / p);
}

export function chickenMult(level: ChickenLevel, lanes: number, payoutPct: number): number {
  if (lanes <= 0) return 1;
  return floor2((payoutPct / 100) / Math.pow(CHICKEN_LEVELS[level].safe, lanes));
}

/** A crash-style point: chance it reaches x is (payout / 100) ÷ x. */
export function crashPoint(r: number, payoutPct: number, max = 1_000_000): number {
  const x = (payoutPct / 100) / Math.max(1e-12, 1 - r);
  return Math.min(max, floor2(Math.max(1, x)));
}

/** What one bet pays: stake × multiplier, never more than the game's max win. */
export function betWin(g: BetGameSettings, stake: number, mult: number): number {
  const w = Math.floor(stake * mult);
  return g.maxWin > 0 ? Math.min(g.maxWin, w) : w;
}

/* ---------- A running game, kept in the player's state ---------- */

export interface LiveBetGame {
  id: string;
  game: "balloon" | "tower" | "mines" | "chicken";
  stake: number;
  /** tower/chicken level, or the number of mines. */
  mode: string;
  /** Pumps, floors climbed, safe tiles opened or lanes crossed. */
  step: number;
  /** Multiplier the player would cash out at now. */
  mult: number;
  /** Tiles picked so far (tower: one per floor, mines: opened tiles). */
  picks: number[];
  started: number;
  /** Server only: balloon pop point, tower bombs per floor, mine tiles. Never sent to the player. */
  secret?: { pop?: number; bombs?: number[][]; mines?: number[] };
}

export interface BetGameStats {
  plays: number;
  staked: number;
  won: number;
}

export function parseLive(raw: any): LiveBetGame | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  if (!["balloon", "tower", "mines", "chicken"].includes(raw.game)) return undefined;
  const stake = Math.floor(Number(raw.stake) || 0);
  if (stake <= 0) return undefined;
  return {
    id: String(raw.id ?? "").slice(0, 40),
    game: raw.game,
    stake,
    mode: String(raw.mode ?? "").slice(0, 12),
    step: Math.max(0, Math.floor(Number(raw.step) || 0)),
    mult: Math.max(1, Number(raw.mult) || 1),
    picks: Array.isArray(raw.picks) ? raw.picks.map((n: any) => Math.floor(Number(n) || 0)).slice(0, 30) : [],
    started: Number(raw.started) || 0,
    ...(raw.secret && typeof raw.secret === "object" ? { secret: raw.secret } : {}),
  };
}

export function parseBetStats(raw: any): BetGameStats {
  const r = raw && typeof raw === "object" ? raw : {};
  const pos = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
  return { plays: pos(r.plays), staked: pos(r.staked), won: pos(r.won) };
}

/** The running game without its secret, for the player's screen. */
export function publicLive(l: LiveBetGame | undefined): LiveBetGame | undefined {
  if (!l) return undefined;
  const { secret: _secret, ...rest } = l;
  return rest;
}

/** Why a bet isn't allowed, or null when it is. */
export function betBlocked(g: BetGameSettings, name: string, stake: number, coins: number, open: boolean): string | null {
  if (!open) return "The game is closed right now.";
  if (!g.enabled) return `${name} is turned off right now.`;
  if (!Number.isInteger(stake) || stake < g.minBet) return `The smallest bet is ${tonText(g.minBet)} TON.`;
  if (g.maxBet > 0 && stake > g.maxBet) return `The biggest bet is ${tonText(g.maxBet)} TON.`;
  if (stake > coins) return "You don't have enough TON for that bet. Lower it or top up in Wallet.";
  return null;
}

let unitForText = DEFAULT_UNIT;
export function setBetTextUnit(u: number) {
  if (u > 0) unitForText = u;
}
function tonText(units: number): string {
  return (Math.floor(units) / unitForText).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}
