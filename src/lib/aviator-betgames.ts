// The bet games on Aviator's Games tab. Pure code (no server or browser parts), shared by both.
// Every amount is in stored units (see setAviatorUnits in ./aviator): the screens show them as TON.
// The server draws every outcome; the secret part of a running game never leaves the server.

export type BetGameId = "balloon" | "tower" | "mines" | "plinko" | "chicken" | "limbo" | "tictactoe" | "keno";
export const BET_GAME_IDS: BetGameId[] = ["balloon", "tower", "mines", "plinko", "chicken", "limbo", "tictactoe", "keno"];

export const BET_GAME_INFO: Record<BetGameId, { name: string; emoji: string; blurb: string }> = {
  balloon: { name: "Balloon Bomb", emoji: "🎈", blurb: "Pump the balloon and cash out before it pops" },
  tower: { name: "Tower Rush", emoji: "🏰", blurb: "Climb floor by floor. Miss the bomb, win more" },
  mines: { name: "Mines", emoji: "💣", blurb: "Open tiles and stay away from the mines" },
  plinko: { name: "Plinko", emoji: "🔵", blurb: "Drop the ball and land on a multiplier" },
  chicken: { name: "Chicken Road", emoji: "🐔", blurb: "Cross lane by lane before you get hit" },
  limbo: { name: "Limbo", emoji: "🚀", blurb: "Pick a target and see if the rocket goes past it" },
  tictactoe: { name: "Tic Tac Toe", emoji: "❌", blurb: "Get three in a row before the computer does" },
  keno: { name: "Lucky Keno", emoji: "🎱", blurb: "Pick up to 10 numbers and see how many are drawn" },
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
  /** Tic Tac Toe only: the Normal and Hard levels the admin sets. */
  ttt?: Record<TttLevel, TttLevelSettings>;
}

/* ---------- Tic Tac Toe levels ---------- */

export type TttLevel = "normal" | "hard";
export const TTT_LEVELS: TttLevel[] = ["normal", "hard"];
export const TTT_LEVEL_NAMES: Record<TttLevel, string> = { normal: "Normal", hard: "Hard" };

export interface TttLevelSettings {
  enabled: boolean;
  /** Chance (0–100 %) that the computer plays its best move; otherwise it plays a random free cell. */
  smart: number;
  /** Multiplier paid when the player wins. */
  win: number;
  /** Multiplier paid on a draw (0 = the stake is lost). */
  draw: number;
}

export function defaultTtt(): Record<TttLevel, TttLevelSettings> {
  return {
    normal: { enabled: true, smart: 85, win: 1.8, draw: 0.5 },
    hard: { enabled: true, smart: 95, win: 4, draw: 0.5 },
  };
}

function normalizeTtt(raw: unknown): Record<TttLevel, TttLevelSettings> {
  const d = defaultTtt();
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const out = {} as Record<TttLevel, TttLevelSettings>;
  for (const l of TTT_LEVELS) {
    const v = r[l] && typeof r[l] === "object" ? r[l] : {};
    const num = (x: unknown, min: number, max: number, f: number) => {
      const n = Number(x);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 100) / 100)) : f;
    };
    out[l] = {
      enabled: typeof v.enabled === "boolean" ? v.enabled : d[l].enabled,
      smart: num(v.smart, 0, 100, d[l].smart),
      win: num(v.win, 1.01, 100, d[l].win),
      draw: num(v.draw, 0, 1, d[l].draw),
    };
  }
  return out;
}

/** Board cells: 0 empty, 1 the player (X), 2 the computer (O). */
export const TTT_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

/** Who won (1 player, 2 computer), 0 for a draw, or null while the game goes on. */
export function tttResult(b: number[]): { who: 0 | 1 | 2; line?: number[] } | null {
  for (const l of TTT_LINES) {
    const v = b[l[0]!];
    if (v && v === b[l[1]!] && v === b[l[2]!]) return { who: v as 1 | 2, line: l };
  }
  return b.every((c) => c !== 0) ? { who: 0 } : null;
}

const tttMemo = new Map<string, number>();
/** Best score for the side to move, from the computer's view: +1 computer wins, −1 player wins. */
function tttValue(b: number[], turn: 1 | 2): number {
  const k = b.join("") + turn;
  const hit = tttMemo.get(k);
  if (hit !== undefined) return hit;
  const r = tttResult(b);
  let v: number;
  if (r) v = r.who === 2 ? 1 : r.who === 1 ? -1 : 0;
  else {
    v = turn === 2 ? -2 : 2;
    for (let i = 0; i < 9; i++) {
      if (b[i]) continue;
      b[i] = turn;
      const x = tttValue(b, turn === 2 ? 1 : 2);
      b[i] = 0;
      v = turn === 2 ? Math.max(v, x) : Math.min(v, x);
    }
  }
  tttMemo.set(k, v);
  return v;
}

/** The computer's best moves (never loses from there). */
export function tttBestMoves(board: number[]): number[] {
  const b = [...board];
  let best = -2;
  let moves: number[] = [];
  for (let i = 0; i < 9; i++) {
    if (b[i]) continue;
    b[i] = 2;
    const v = tttValue(b, 1);
    b[i] = 0;
    if (v > best) (best = v), (moves = [i]);
    else if (v === best) moves.push(i);
  }
  return moves;
}

/** The computer's move: its best move `smart` % of the time, else any free cell. r1, r2 in [0, 1). */
export function tttComputerMove(board: number[], smart: number, r1: number, r2: number): number {
  const free = board.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0);
  const pool = r1 * 100 < smart ? tttBestMoves(board) : free;
  return pool[Math.min(pool.length - 1, Math.floor(r2 * pool.length))]!;
}

/** Long-run share of bets (%) paid back to a player who never makes a mistake. Real players get less. */
export function tttPayback(l: TttLevelSettings): number {
  const p = l.smart / 100;
  const memo = new Map<string, number>();
  const V = (b: number[], turn: 1 | 2): number => {
    const k = b.join("") + turn;
    const hit = memo.get(k);
    if (hit !== undefined) return hit;
    const r = tttResult(b);
    let v = 0;
    if (r) v = r.who === 1 ? l.win : r.who === 0 ? l.draw : 0;
    else {
      const free = b.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0);
      const after = (i: number) => {
        const n = [...b];
        n[i] = turn;
        return V(n, turn === 1 ? 2 : 1);
      };
      if (turn === 1) v = Math.max(...free.map(after));
      else {
        const best = tttBestMoves(b);
        for (const i of best) v += (p / best.length) * after(i);
        for (const i of free) v += ((1 - p) / free.length) * after(i);
      }
    }
    memo.set(k, v);
    return v;
  };
  return Math.round(V(Array(9).fill(0), 1) * 1000) / 10;
}

const DEFAULT_UNIT = 1_000_000;

export function defaultBetGames(unit = DEFAULT_UNIT): Record<BetGameId, BetGameSettings> {
  const out = {} as Record<BetGameId, BetGameSettings>;
  for (const id of BET_GAME_IDS) out[id] = { enabled: true, minBet: Math.round(0.2 * unit), maxBet: 10 * unit, payoutPct: 97, maxWin: 100 * unit };
  out.tictactoe.ttt = defaultTtt();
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
      ...(id === "tictactoe" ? { ttt: normalizeTtt(g.ttt) } : {}),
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

/* ---------- Lucky Keno: 40 numbers, the player picks 1–10, the server draws 10 ---------- */

export const KENO_NUMBERS = 40;
export const KENO_DRAW = 10;
export const KENO_MAX_PICKS = 10;
/** Biggest multiplier on any Keno table. */
export const KENO_CAP = 1000;
export type KenoRisk = "low" | "medium" | "high";
export const KENO_RISKS: Record<KenoRisk, string> = { low: "Low", medium: "Medium", high: "High" };
/** From how many hits (share of picks) a table starts paying, and how steeply wins grow. */
const KENO_SHAPE: Record<KenoRisk, { from: number; steep: number }> = {
  low: { from: 0.3, steep: 0.55 },
  medium: { from: 0.45, steep: 0.75 },
  high: { from: 0.6, steep: 0.95 },
};

/** Chance of exactly h hits with k picks. */
export function kenoChance(k: number, h: number): number {
  if (h < 0 || h > k || h > KENO_DRAW || KENO_DRAW - h > KENO_NUMBERS - k) return 0;
  return (binom(k, h) * binom(KENO_NUMBERS - k, KENO_DRAW - h)) / binom(KENO_NUMBERS, KENO_DRAW);
}

/** Multiplier for 0..picks hits, scaled so the long-run payout matches the admin's percent. */
export function kenoTable(risk: KenoRisk, picks: number, payoutPct: number): number[] {
  const k = Math.min(KENO_MAX_PICKS, Math.max(1, Math.floor(picks)));
  const shape = KENO_SHAPE[risk] ?? KENO_SHAPE.medium;
  const from = Math.max(1, Math.ceil(k * shape.from));
  const chance = Array.from({ length: k + 1 }, (_, h) => kenoChance(k, h));
  const base: number[] = [];
  let top = 0;
  for (let h = 0; h <= k; h++) {
    const b = h >= from && chance[h]! > 0 ? Math.pow(chance[h]!, -shape.steep) : 0;
    top = Math.max(top, b);
    base.push(h >= from ? top : 0);
  }
  const target = payoutPct / 100;
  const ev = (sc: number) => base.reduce((a, b, h) => a + chance[h]! * Math.min(KENO_CAP, b * sc), 0);
  // Find the scale that pays back the admin's percent while no win passes the cap.
  let lo = 0;
  let hi = 1;
  while (ev(hi) < target && hi < 1e12) hi *= 2;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (ev(mid) < target) lo = mid;
    else hi = mid;
  }
  return base.map((b) => floor2(Math.min(KENO_CAP, b * lo)));
}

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
  game: "balloon" | "tower" | "mines" | "chicken" | "tictactoe";
  stake: number;
  /** tower/chicken/tic tac toe level, or the number of mines. */
  mode: string;
  /** Pumps, floors climbed, safe tiles opened or lanes crossed. */
  step: number;
  /** Multiplier the player would cash out at now. */
  mult: number;
  /** Tiles picked so far (tower: one per floor, mines: opened tiles). Tic Tac Toe: the 9 cells. */
  picks: number[];
  started: number;
  /** Server only: balloon pop point, tower bombs per floor, mine tiles, the Chicken Road seed. Never sent to the player. */
  secret?: { pop?: number; bombs?: number[][]; mines?: number[]; seed?: string };
}

export interface BetGameStats {
  plays: number;
  staked: number;
  won: number;
}

export function parseLive(raw: any): LiveBetGame | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  if (!["balloon", "tower", "mines", "chicken", "tictactoe"].includes(raw.game)) return undefined;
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
