import { defaultBetGames, normalizeBetGames, parseBetStats, parseLive, setBetTextUnit, type BetGameId, type BetGameSettings, type BetGameStats, type LiveBetGame } from "./aviator-betgames";
export * from "./aviator-betgames";
export * from "./battle-arena";
import { defaultArena, normalizeArena, type ArenaConfig } from "./battle-arena";
// Battle: a separate space with its own Telegram bot, its own coin balance,
// five ad-powered battle games (Roulette, Slots, Hi-Lo, Dice, Card Pick) and TON withdrawals the admin approves.
// Everything here is pure (no server or browser code) so it can be tested and shared.

export type BattleGameId = "wheel" | "dice" | "scratch" | "coin" | "box";
/** Display order: Slots comes first. */
export const BATTLE_GAME_IDS: BattleGameId[] = ["scratch", "wheel", "dice", "coin", "box"];

export const BATTLE_GAME_INFO: Record<BattleGameId, { name: string; emoji: string; blurb: string }> = {
  wheel: { name: "Roulette", emoji: "🔴", blurb: "Spin the roulette and win up to the jackpot" },
  dice: { name: "Battle Dice", emoji: "🎲", blurb: "Roll two dice. Doubles pay extra" },
  scratch: { name: "Slots", emoji: "🎰", blurb: "Spin the reels. 3 in a row wins" },
  coin: { name: "Hi-Lo", emoji: "🃏", blurb: "Guess if the next card is higher or lower" },
  box: { name: "Card Pick", emoji: "🂠", blurb: "Pick a card and see what it's worth" },
};

/** Symbols on the scratch card; prize i uses symbol i. */
export const SCRATCH_SYMBOLS = ["🍒", "🍋", "🔔", "⭐", "💎", "👑"];

export interface BattlePrize {
  coins: number;
  /** How often it comes up compared to the others. */
  weight: number;
  /** Optional fixed Top Prize multiplier for this prize (wheel only). */
  topMultiplier?: number;
}

export interface BattleGameSettings {
  enabled: boolean;
  /** Plays per player per day (0 = no limit). */
  dailyLimit: number;
  /** Ads a player watches for one play (1 to 10). */
  adsPerPlay: number;
}

/** Payout proofs on the Battle screens and in its Telegram channel. */
export interface BattleProofs {
  /** Master switch matching TapStar's Show Proofs control. */
  enabled: boolean;
  /** "Official payout proofs" banner with the channel link. */
  showBanner: boolean;
  /** List of recent paid withdrawals everyone can see. */
  showPublic: boolean;
  /** Moving withdrawal ticker at the top of the Battle app. */
  showTicker: boolean;
  /** Show a coin name (e.g. "MUT") after amounts in the moving ticker. Off = amounts only. */
  tickerUnitOn: boolean;
  /** Coin name shown in the ticker when tickerUnitOn is on. */
  tickerUnit: string;
  /** Telegram channel for Battle payout proofs (@name or t.me link). Empty = the main app's payout channel. */
  channel: string;
  /** Post each paid Battle withdrawal to that channel. */
  postToChannel: boolean;
}

/** A range of dice totals and what it pays, e.g. 2–4 → 45 coins. */
export interface DiceTier {
  min: number;
  max: number;
  coins: number;
}

/** "Watch ads" button: optional ads that pay coins, separate from the games. */
export interface BattleAdReward {
  enabled: boolean;
  /** Coins for each ad watched. */
  coins: number;
  /** Ads a player can watch for coins per day (0 = no limit). */
  dailyLimit: number;
  /**
   * Ad cooldown: minimum seconds between optional ads (Watch ads for coins and Game bonus
   * share one timer, every network). 0 = off. Name kept for saved settings.
   */
  adsgramCooldownSeconds: number;
}

/**
 * Top Prize: players put in part of their Battle balance instead of watching an ad.
 * A win pays the stake times the prize's multiplier; a loss keeps the stake.
 */
export interface BattleTopPrize {
  enabled: boolean;
  /** Smallest and biggest stake per play, in coins. */
  minStake: number;
  maxStake: number;
  /** Percent of all stakes paid back as wins over time (e.g. 90). Sets every multiplier. */
  payoutPct: number;
  /** Top Prize plays per player per day, all games together (0 = no limit). */
  dailyLimit: number;
}

/** Buying Battle coins with TON. */
export interface BattleTopup {
  enabled: boolean;
  /** Coins a player gets for 1 TON. */
  coinsPerTon: number;
  minTon: number;
  /** TON wallet that receives payments. Empty = the main app's deposit wallet. */
  wallet: string;
}

/**
 * Invite friends: each player shares their own invite link.
 * The friend gets a bonus for joining with it; the inviter earns once the friend is active
 * and a share of every TON top-up the friend makes.
 */
export interface BattleReferral {
  enabled: boolean;
  /** Extra coins the invited friend gets on joining (on top of the welcome bonus). */
  friendBonus: number;
  /** Plays a friend needs before they count as active. */
  activePlays: number;
  /** Coins the inviter gets once a friend is active (paid once per friend). */
  activeBonus: number;
  /** Percent of the coins a friend buys with TON that the inviter gets (0 = off). */
  topupPct: number;
}

/** "Game bonus": an optional ad that gives extra plays of one game once the daily plays run out. */
export interface BattlePlayBonus {
  enabled: boolean;
  /** Extra plays one ad gives (for the game the player is on). */
  playsPerAd: number;
  /** Bonus ads a player can watch per day, all games together (0 = no limit). */
  dailyAds: number;
}

/** A task the admin adds: open a link (or join a Telegram channel) and claim coins once. */
export interface BattleTask {
  id: string;
  title: string;
  icon: string;
  url: string;
  coins: number;
  /** link = open the link and wait; channel = Telegram checks the player really joined. */
  kind: "link" | "channel";
  /** Channel to check for "channel" tasks: @name or -100… id. Empty = taken from a public t.me link. */
  chat: string;
  enabled: boolean;
}

/** Adsgram Task block (sponsor tasks) registered for the Battle bot. */
export interface BattleSponsor {
  enabled: boolean;
  /** task-12345 */
  blockId: string;
  coins: number;
  /** Sponsor tasks a player can be paid for per day (0 = no limit). */
  dailyLimit: number;
}

/** How often a plane flies away early. Normal is the classic curve; harder ones crash low far more often. */
export type FlightDifficulty = "normal" | "hard" | "very_hard";

export const FLIGHT_DIFFICULTIES: Array<{ id: FlightDifficulty; label: string; blurb: string }> = [
  { id: "normal", label: "Normal", blurb: "Classic Battle: low and high crash points the usual way." },
  { id: "hard", label: "Hard", blurb: "Ends sooner: more low crash points, fewer big ones." },
  { id: "very_hard", label: "Very hard", blurb: "Ends fast: mostly low crash points, big ones are rare." },
];

/**
 * Curve power per difficulty. crash = (payout / 100) ÷ (1 − r)^curve, so a smaller curve gives lower crash points.
 * Chance to reach x: (payout / 100 ÷ x)^(1 / curve).
 */
export const DIFFICULTY_CURVE: Record<FlightDifficulty, number> = { normal: 1, hard: 0.8, very_hard: 0.6 };

/** One plane on the Battle page. Each has its own shared rounds, history and Predictor list. */
export interface BattlePlane {
  /** 1 to MAX_PLANES; plane 1 is the original TapStar Battle. */
  id: number;
  name: string;
  emoji: string;
  enabled: boolean;
  difficulty: FlightDifficulty;
}

export const MAX_PLANES = 4;

/** Each plane slot has its own aircraft picture and colour, so the planes never look the same. */
export const PLANE_ART: Record<number, { img: string; color: string; glow: string }> = {
  1: { img: "/battle/plane.webp", color: "#ff2d55", glow: "rgba(255,45,85,0.45)" },
  2: { img: "/battle/plane-2.webp", color: "#1e9bff", glow: "rgba(30,155,255,0.5)" },
  3: { img: "/battle/plane-3.webp", color: "#a855f7", glow: "rgba(168,85,247,0.5)" },
  4: { img: "/battle/plane-4.webp", color: "#ffb300", glow: "rgba(255,179,0,0.5)" },
};
export const planeArt = (id: number) => PLANE_ART[id] ?? PLANE_ART[1]!;

export const DEFAULT_PLANES: BattlePlane[] = [
  { id: 1, name: "TapStar Battle", emoji: "✈️", enabled: true, difficulty: "normal" },
  { id: 2, name: "Jet Rush", emoji: "🛩️", enabled: true, difficulty: "normal" },
  { id: 3, name: "Rocket X", emoji: "🚀", enabled: true, difficulty: "normal" },
  { id: 4, name: "Sky Hawk", emoji: "🦅", enabled: false, difficulty: "normal" },
];

/** Chance (0–1) a round reaches multiplier x, for the admin's preview. */
export function reachChance(payoutPct: number, difficulty: FlightDifficulty, x: number): number {
  if (x <= 1) return 1;
  return Math.min(1, Math.pow(payoutPct / 100 / x, 1 / DIFFICULTY_CURVE[difficulty]));
}

export function normalizePlanes(raw: unknown): BattlePlane[] {
  const list = Array.isArray(raw) ? raw : [];
  return DEFAULT_PLANES.map((d) => {
    const r: any = list.find((x: any) => x && Number(x.id) === d.id) ?? {};
    const diff = FLIGHT_DIFFICULTIES.some((f) => f.id === r.difficulty) ? (r.difficulty as FlightDifficulty) : d.difficulty;
    return {
      id: d.id,
      name: String(r.name ?? "").replace(/[<>]/g, "").trim().slice(0, 24) || d.name,
      emoji: String(r.emoji ?? "").trim().slice(0, 4) || d.emoji,
      enabled: d.id === 1 ? true : typeof r.enabled === "boolean" ? r.enabled : d.enabled,
      difficulty: diff,
    };
  });
}

/** The plane with this id when it's on, else null. */
export function planeOf(cfg: BattleConfig, id: unknown): BattlePlane | null {
  const n = Math.floor(Number(id) || 1);
  return cfg.flight.planes.find((p) => p.id === n && p.enabled) ?? null;
}

/** The crash game: shared rounds where the multiplier climbs until the plane flies away. */
export interface BattleFlight {
  minBet: number;
  /** 0 = no limit. */
  maxBet: number;
  /** Long-run share of stakes paid back (house edge = 100 - this). */
  payoutPct: number;
  /** Highest crash point a round can reach. */
  maxMultiplier: number;
  /** Most coins one bet can win (0 = no limit). */
  maxWin: number;
  /** Seconds players have to bet before take-off. */
  betSeconds: number;
  /** Seconds the crash point stays on screen before the next round. */
  pauseSeconds: number;
  /** Planes on the Battle page, each with its own difficulty switch. */
  planes: BattlePlane[];
}

export interface BattleFreeBet {
  enabled: boolean;
  /** Stake of the daily free bet. The player keeps what it wins above the stake. */
  coins: number;
}

export interface BattleCashback {
  enabled: boolean;
  /** Share of last week's net loss paid back. */
  pct: number;
}

export interface BattleRainSettings {
  enabled: boolean;
  /** Defaults filled in on the admin's "Start coin rain" form. */
  coinsEach: number;
  players: number;
  minutes: number;
}

export interface BattleConfig {
  enabled: boolean;
  name: string;
  /** Numeric ID of the Battle bot (the number before ":" in its token). Lets the app trust logins from it. */
  botId: string;
  /** Battle bot username without @, for links. */
  botUsername: string;
  /** Numeric ID of the admin-only Predictor bot. Only TapStar admins can open it. */
  predictorBotId: string;
  /** Players must watch an ad before each play. */
  requireAd: boolean;
  /** The ad only counts when the player taps inside it. */
  requireAdClick: boolean;
  /** Adsgram Reward block registered for the Battle bot (numbers only). Empty = no Adsgram on Battle. */
  adsgramBlockId: string;
  /**
   * The key= value in the Battle Adsgram block's Reward URL, when it differs from
   * ADSGRAM_REWARD_SECRET (Adsgram locks that URL once a block is approved).
   * Server-only: never sent to players.
   */
  adsgramRewardKey: string;
  /** Monetag for the Battle bot, registered as its own app on Monetag. */
  monetagEnabled: boolean;
  /** Monetag Zone ID of the Battle app (numbers only). Empty = no Monetag on Battle. */
  monetagZoneId: string;
  /** Coins a new player starts with. */
  welcomeBonus: number;
  /** Seconds a player must wait between plays. */
  minGapSeconds: number;
  games: Record<BattleGameId, BattleGameSettings>;
  /** The 8 slices of the wheel, clockwise from the top. */
  wheel: BattlePrize[];
  /** Scratch card prizes; 0 coins = no match. Up to 6. */
  scratch: BattlePrize[];
  /** Mystery box prizes. */
  box: BattlePrize[];
  /** coinsPerDot is only kept to build tiers for older settings. */
  dice: { coinsPerDot: number; doublesMultiplier: number; tiers: DiceTier[] };
  adReward: BattleAdReward;
  coin: { winCoins: number; loseCoins: number; winChancePct: number };
  /** Coins that make 1 TON. */
  coinsPerTon: number;
  minWithdrawCoins: number;
  withdrawEnabled: boolean;
  proofs: BattleProofs;
  /** Whether players can see the Top wins board in the flight screen. */
  topWinsEnabled: boolean;
  topPrize: BattleTopPrize;
  topup: BattleTopup;
  referral: BattleReferral;
  playBonus: BattlePlayBonus;
  tasks: BattleTask[];
  /** Seconds a player waits after opening a task link before they can claim. */
  taskSeconds: number;
  sponsor: BattleSponsor;
  flight: BattleFlight;
  freeBet: BattleFreeBet;
  cashback: BattleCashback;
  rain: BattleRainSettings;
  /** The bet games on the Games tab. Amounts in stored units (shown as TON). */
  betGames: Record<BetGameId, BetGameSettings>;
  /** Set once the amounts were moved to 1 coin = 1 TON (smallest Battle bet 0.2 TON). */
  tonUnits: boolean;
  /** PvP Battle and Ice vs Fire. */
  arena: ArenaConfig;
}

export const MAX_TASKS = 50;

export const MAX_ADS_PER_PLAY = 10;

export const WHEEL_SLICES = 8;

export const DEFAULT_BATTLE: BattleConfig = {
  arena: defaultArena(),
  enabled: true,
  name: "TapStar Battle",
  botId: "",
  botUsername: "",
  predictorBotId: "",
  requireAd: true,
  requireAdClick: false,
  adsgramBlockId: "",
  adsgramRewardKey: "",
  monetagEnabled: false,
  monetagZoneId: "",
  welcomeBonus: 500,
  minGapSeconds: 5,
  games: {
    wheel: { enabled: true, dailyLimit: 30, adsPerPlay: 1 },
    dice: { enabled: true, dailyLimit: 30, adsPerPlay: 1 },
    scratch: { enabled: true, dailyLimit: 30, adsPerPlay: 1 },
    coin: { enabled: true, dailyLimit: 30, adsPerPlay: 1 },
    box: { enabled: true, dailyLimit: 30, adsPerPlay: 1 },
  },
  wheel: [
    { coins: 10, weight: 30 },
    { coins: 50, weight: 18 },
    { coins: 20, weight: 25 },
    { coins: 200, weight: 8 },
    { coins: 100, weight: 12 },
    { coins: 1000, weight: 2 },
    { coins: 500, weight: 4 },
    { coins: 5000, weight: 1 },
  ],
  scratch: [
    { coins: 0, weight: 40 },
    { coins: 50, weight: 25 },
    { coins: 100, weight: 18 },
    { coins: 250, weight: 10 },
    { coins: 500, weight: 5 },
    { coins: 2000, weight: 2 },
  ],
  box: [
    { coins: 25, weight: 35 },
    { coins: 50, weight: 30 },
    { coins: 100, weight: 20 },
    { coins: 300, weight: 10 },
    { coins: 1000, weight: 4 },
    { coins: 3000, weight: 1 },
  ],
  dice: {
    coinsPerDot: 15,
    doublesMultiplier: 2,
    tiers: [
      { min: 2, max: 4, coins: 45 },
      { min: 5, max: 7, coins: 90 },
      { min: 8, max: 10, coins: 135 },
      { min: 11, max: 12, coins: 173 },
    ],
  },
  adReward: { enabled: true, coins: 50, dailyLimit: 10, adsgramCooldownSeconds: 0 },
  coin: { winCoins: 250, loseCoins: 10, winChancePct: 50 },
  coinsPerTon: 1_000_000,
  minWithdrawCoins: 500_000,
  withdrawEnabled: true,
  proofs: { enabled: true, showBanner: true, showPublic: true, showTicker: true, tickerUnitOn: false, tickerUnit: "MUT", channel: "", postToChannel: true },
  topWinsEnabled: true,
  topPrize: { enabled: true, minStake: 300, maxStake: 100_000, payoutPct: 90, dailyLimit: 0 },
  topup: { enabled: true, coinsPerTon: 1_000_000, minTon: 0.1, wallet: "" },
  referral: { enabled: true, friendBonus: 500, activePlays: 10, activeBonus: 2000, topupPct: 5 },
  playBonus: { enabled: true, playsPerAd: 3, dailyAds: 5 },
  tasks: [],
  taskSeconds: 10,
  sponsor: { enabled: false, blockId: "", coins: 100, dailyLimit: 10 },
  flight: { minBet: 200_000, maxBet: 10_000_000, payoutPct: 97, maxMultiplier: 1000, maxWin: 100_000_000, betSeconds: 7, pauseSeconds: 4, planes: DEFAULT_PLANES.map((p) => ({ ...p })) },
  freeBet: { enabled: true, coins: 200 },
  cashback: { enabled: true, pct: 10 },
  rain: { enabled: true, coinsEach: 100, players: 20, minutes: 2 },
  betGames: defaultBetGames(),
  tonUnits: true,
};

const int = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

function prizes(raw: unknown, fallback: BattlePrize[], count?: { min: number; max: number }): BattlePrize[] {
  if (!Array.isArray(raw)) return fallback.map((p) => ({ ...p }));
  let list = raw
    .filter((p) => p && typeof p === "object")
    .map((p: any) => ({ coins: int(p.coins, 0, 1_000_000_000, 0), weight: int(p.weight, 0, 1_000_000, 0), ...(Number.isFinite(Number(p.topMultiplier)) && Number(p.topMultiplier) > 0 ? { topMultiplier: Math.min(1000, Number(p.topMultiplier)) } : {}) }));
  if (count) {
    list = list.slice(0, count.max);
    while (list.length < count.min) list.push({ ...fallback[list.length % fallback.length]! });
  }
  if (!list.length || !list.some((p) => p.weight > 0)) return fallback.map((p) => ({ ...p }));
  return list;
}

export function cleanBotId(v: unknown): string {
  const s = String(v ?? "").trim();
  const m = s.match(/^(\d{5,15})(?::.*)?$/);
  return m ? m[1]! : "";
}

export function cleanBotUsername(v: unknown): string {
  return String(v ?? "")
    .trim()
    .replace(/^https?:\/\/t\.me\//i, "")
    .replace(/^@/, "")
    .replace(/[^A-Za-z0-9_]/g, "")
    .slice(0, 64);
}

/** A Reward URL key: letters, numbers and - _ . ~ only, at most 100 characters. */
export function cleanRewardKey(v: unknown): string {
  const k = String(v ?? "").trim();
  return /^[A-Za-z0-9._~-]{1,100}$/.test(k) ? k : "";
}

export function normalizeBattle(raw: unknown): BattleConfig {
  const cfg = normalizeBattleRaw(raw);
  setBattleUnits(cfg.coinsPerTon);
  cfg.arena = normalizeArena((raw as any)?.arena, cfg.coinsPerTon);
  // 1 TON topped up = 1 TON in the balance.
  cfg.topup = { ...cfg.topup, coinsPerTon: cfg.coinsPerTon };
  if (!cfg.tonUnits) {
    // First load after the move to 1 coin = 1 TON: the smallest Battle bet starts at 0.2 TON.
    const unit = cfg.coinsPerTon;
    cfg.flight = { ...cfg.flight, minBet: Math.round(0.2 * unit) };
    if (cfg.flight.maxBet > 0 && cfg.flight.maxBet < 2 * cfg.flight.minBet) cfg.flight = { ...cfg.flight, maxBet: 10 * unit };
    if (cfg.flight.maxWin > 0 && cfg.flight.maxWin < 2 * cfg.flight.maxBet) cfg.flight = { ...cfg.flight, maxWin: 100 * unit };
    cfg.tonUnits = true;
  }
  return cfg;
}

function normalizeBattleRaw(raw: unknown): BattleConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<BattleConfig> & Record<string, any>;
  const d = DEFAULT_BATTLE;
  const games = {} as Record<BattleGameId, BattleGameSettings>;
  for (const id of BATTLE_GAME_IDS) {
    const g = (r.games && (r.games as any)[id]) || {};
    games[id] = {
      enabled: typeof g.enabled === "boolean" ? g.enabled : d.games[id].enabled,
      dailyLimit: int(g.dailyLimit, 0, 100_000, d.games[id].dailyLimit),
      adsPerPlay: int(g.adsPerPlay, 1, MAX_ADS_PER_PLAY, d.games[id].adsPerPlay),
    };
  }
  return {
    arena: defaultArena(),
    enabled: typeof r.enabled === "boolean" ? r.enabled : d.enabled,
    name: String(r.name ?? "").trim().slice(0, 40) || d.name,
    botId: cleanBotId(r.botId),
    botUsername: cleanBotUsername(r.botUsername),
    predictorBotId: cleanBotId(r.predictorBotId),
    requireAd: typeof r.requireAd === "boolean" ? r.requireAd : d.requireAd,
    requireAdClick: typeof r.requireAdClick === "boolean" ? r.requireAdClick : d.requireAdClick,
    adsgramBlockId: cleanAdsgramRewardBlock(r.adsgramBlockId),
    adsgramRewardKey: cleanRewardKey(r.adsgramRewardKey),
    monetagEnabled: r.monetagEnabled === true,
    monetagZoneId: cleanMonetagZone(r.monetagZoneId),
    welcomeBonus: int(r.welcomeBonus, 0, 1_000_000_000, d.welcomeBonus),
    minGapSeconds: int(r.minGapSeconds, 0, 3600, d.minGapSeconds),
    games,
    wheel: prizes(r.wheel, d.wheel, { min: WHEEL_SLICES, max: WHEEL_SLICES }),
    scratch: prizes(r.scratch, d.scratch, { min: 2, max: SCRATCH_SYMBOLS.length }),
    box: prizes(r.box, d.box, { min: 3, max: 10 }),
    dice: {
      coinsPerDot: int(r.dice?.coinsPerDot, 0, 1_000_000, d.dice.coinsPerDot),
      doublesMultiplier: int(r.dice?.doublesMultiplier, 1, 100, d.dice.doublesMultiplier),
      tiers: diceTiers(r.dice?.tiers, int(r.dice?.coinsPerDot, 0, 1_000_000, d.dice.coinsPerDot)),
    },
    adReward: {
      enabled: typeof r.adReward?.enabled === "boolean" ? r.adReward.enabled : d.adReward.enabled,
      coins: int(r.adReward?.coins, 0, 1_000_000_000, d.adReward.coins),
      dailyLimit: int(r.adReward?.dailyLimit, 0, 100_000, d.adReward.dailyLimit),
      adsgramCooldownSeconds: int(r.adReward?.adsgramCooldownSeconds, 0, 86_400, d.adReward.adsgramCooldownSeconds),
    },
    coin: {
      winCoins: int(r.coin?.winCoins, 0, 1_000_000_000, d.coin.winCoins),
      loseCoins: int(r.coin?.loseCoins, 0, 1_000_000_000, d.coin.loseCoins),
      winChancePct: int(r.coin?.winChancePct, 0, 100, d.coin.winChancePct),
    },
    coinsPerTon: int(r.coinsPerTon, 1, 1_000_000_000_000, d.coinsPerTon),
    minWithdrawCoins: int(r.minWithdrawCoins, 1, 1_000_000_000_000, d.minWithdrawCoins),
    withdrawEnabled: typeof r.withdrawEnabled === "boolean" ? r.withdrawEnabled : d.withdrawEnabled,
    proofs: {
      enabled: typeof r.proofs?.enabled === "boolean" ? r.proofs.enabled : d.proofs.enabled,
      showBanner: typeof r.proofs?.showBanner === "boolean" ? r.proofs.showBanner : d.proofs.showBanner,
      showPublic: typeof r.proofs?.showPublic === "boolean" ? r.proofs.showPublic : d.proofs.showPublic,
      showTicker: typeof r.proofs?.showTicker === "boolean" ? r.proofs.showTicker : d.proofs.showTicker,
      tickerUnitOn: r.proofs?.tickerUnitOn === true,
      tickerUnit: String(r.proofs?.tickerUnit ?? d.proofs.tickerUnit).replace(/[<>]/g, "").trim().slice(0, 16),
      channel: cleanChannel(r.proofs?.channel),
      postToChannel: typeof r.proofs?.postToChannel === "boolean" ? r.proofs.postToChannel : d.proofs.postToChannel,
    },
    topWinsEnabled: typeof r.topWinsEnabled === "boolean" ? r.topWinsEnabled : d.topWinsEnabled,
    topPrize: normalizeTopPrize(r.topPrize),
    topup: normalizeTopup(r.topup),
    referral: normalizeReferral(r.referral),
    playBonus: {
      enabled: typeof r.playBonus?.enabled === "boolean" ? r.playBonus.enabled : d.playBonus.enabled,
      playsPerAd: int(r.playBonus?.playsPerAd, 1, 100, d.playBonus.playsPerAd),
      dailyAds: int(r.playBonus?.dailyAds, 0, 1000, d.playBonus.dailyAds),
    },
    tasks: normalizeTasks(r.tasks),
    taskSeconds: int(r.taskSeconds, 0, 600, d.taskSeconds),
    sponsor: {
      enabled: r.sponsor?.enabled === true,
      blockId: cleanTaskBlock(r.sponsor?.blockId),
      coins: int(r.sponsor?.coins, 0, 1_000_000_000, d.sponsor.coins),
      dailyLimit: int(r.sponsor?.dailyLimit, 0, 1000, d.sponsor.dailyLimit),
    },
    flight: {
      minBet: int(r.flight?.minBet, 1, 1_000_000_000, d.flight.minBet),
      maxBet: int(r.flight?.maxBet, 0, 1_000_000_000_000, d.flight.maxBet),
      payoutPct: Math.min(99, Math.max(50, Number(r.flight?.payoutPct) || d.flight.payoutPct)),
      maxMultiplier: int(r.flight?.maxMultiplier, 2, 100_000, d.flight.maxMultiplier),
      maxWin: int(r.flight?.maxWin, 0, 1_000_000_000_000, d.flight.maxWin),
      betSeconds: int(r.flight?.betSeconds, 3, 60, d.flight.betSeconds),
      pauseSeconds: int(r.flight?.pauseSeconds, 2, 60, d.flight.pauseSeconds),
      planes: normalizePlanes(r.flight?.planes),
    },
    freeBet: {
      enabled: typeof r.freeBet?.enabled === "boolean" ? r.freeBet.enabled : d.freeBet.enabled,
      coins: int(r.freeBet?.coins, 0, 1_000_000_000, d.freeBet.coins),
    },
    cashback: {
      enabled: typeof r.cashback?.enabled === "boolean" ? r.cashback.enabled : d.cashback.enabled,
      pct: int(r.cashback?.pct, 0, 100, d.cashback.pct),
    },
    rain: {
      enabled: typeof r.rain?.enabled === "boolean" ? r.rain.enabled : d.rain.enabled,
      coinsEach: int(r.rain?.coinsEach, 1, 1_000_000_000, d.rain.coinsEach),
      players: int(r.rain?.players, 1, 100_000, d.rain.players),
      minutes: int(r.rain?.minutes, 1, 1440, d.rain.minutes),
    },
    betGames: normalizeBetGames(r.betGames, int(r.coinsPerTon, 1, 1_000_000_000_000, d.coinsPerTon)),
    tonUnits: r.tonUnits === true,
  };
}

/* ---------- Crash game math (the database uses the same formula) ---------- */

/** Multiplier growth per second of flight: mult = e^(FLIGHT_GROWTH * seconds). */
export const FLIGHT_GROWTH = 0.07;

/** The multiplier `ms` milliseconds after take-off, floored to 2 decimals. */
export function multAt(ms: number): number {
  return Math.floor(Math.exp(FLIGHT_GROWTH * Math.max(0, ms) / 1000) * 100) / 100;
}

/** Milliseconds of flight to reach multiplier `m`. */
export function msToMult(m: number): number {
  return (Math.log(Math.max(1, m)) / FLIGHT_GROWTH) * 1000;
}

/**
 * Crash point from the round's HMAC (hex). With payout p%, the chance to reach x is p/(100x),
 * so cashing out at any x pays back p% on average.
 */
export function crashFromHex(hex: string, payoutPct: number, maxMultiplier: number, curve = 1): number {
  const r = parseInt(hex.slice(0, 13), 16) / 2 ** 52;
  const k = curve > 0 && curve <= 1 ? curve : 1;
  const raw = (payoutPct / 100) / Math.pow(1 - r, k);
  const c = Math.floor(raw * 100) / 100;
  return Math.min(Math.max(1, c), maxMultiplier);
}

export function fmtX(m: number): string {
  return `${(Math.floor(m * 100) / 100).toFixed(2)}x`;
}

/** Adsgram Task block ID, "task-123", or "" when it isn't one. */
export function cleanTaskBlock(raw: unknown): string {
  const v = String(raw ?? "").trim().toLowerCase();
  return /^task-\d{1,20}$/.test(v) ? v : "";
}

export function cleanTaskUrl(raw: unknown): string {
  let v = String(raw ?? "").trim().slice(0, 500);
  if (!v) return "";
  if (/^@[A-Za-z0-9_]{4,64}$/.test(v)) v = `https://t.me/${v.slice(1)}`;
  if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : "";
  } catch {
    return "";
  }
}

/** The channel Telegram checks for a "channel" task: the admin's @name / id, or a public t.me/name link. */
export function taskChat(t: Pick<BattleTask, "chat" | "url">): string {
  const c = String(t.chat ?? "").trim();
  if (/^-100\d{5,20}$/.test(c)) return c;
  const name = c.replace(/^https?:\/\/t\.me\//i, "").replace(/^@/, "");
  if (/^[A-Za-z][A-Za-z0-9_]{3,63}$/.test(name)) return `@${name}`;
  const m = String(t.url ?? "").match(/^https?:\/\/(?:www\.)?t\.me\/([A-Za-z][A-Za-z0-9_]{3,63})\/?$/i);
  return m ? `@${m[1]}` : "";
}

function normalizeTasks(raw: unknown): BattleTask[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: BattleTask[] = [];
  for (const t of raw.slice(0, MAX_TASKS)) {
    if (!t || typeof t !== "object") continue;
    const id = String((t as any).id ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const kind = (t as any).kind === "channel" ? "channel" : "link";
    out.push({
      id,
      title: String((t as any).title ?? "").trim().slice(0, 80) || "Task",
      icon: String((t as any).icon ?? "").trim().slice(0, 8) || (kind === "channel" ? "📢" : "🔗"),
      url: cleanTaskUrl((t as any).url),
      coins: int((t as any).coins, 0, 1_000_000_000, 0),
      kind,
      chat: String((t as any).chat ?? "").trim().slice(0, 80),
      enabled: (t as any).enabled !== false,
    });
  }
  return out;
}

function normalizeTopPrize(raw: any): BattleTopPrize {
  const d = DEFAULT_BATTLE.topPrize;
  const t = raw && typeof raw === "object" ? raw : {};
  const minStake = int(t.minStake, 1, 1_000_000_000, d.minStake);
  return {
    enabled: typeof t.enabled === "boolean" ? t.enabled : d.enabled,
    minStake,
    maxStake: Math.max(minStake, int(t.maxStake, 1, 1_000_000_000_000, d.maxStake)),
    payoutPct: int(t.payoutPct, 1, 99, d.payoutPct),
    dailyLimit: int(t.dailyLimit, 0, 100_000, d.dailyLimit),
  };
}

function normalizeReferral(raw: any): BattleReferral {
  const d = DEFAULT_BATTLE.referral;
  const t = raw && typeof raw === "object" ? raw : {};
  return {
    enabled: typeof t.enabled === "boolean" ? t.enabled : d.enabled,
    friendBonus: int(t.friendBonus, 0, 1_000_000_000, d.friendBonus),
    activePlays: int(t.activePlays, 1, 100_000, d.activePlays),
    activeBonus: int(t.activeBonus, 0, 1_000_000_000, d.activeBonus),
    topupPct: int(t.topupPct, 0, 50, d.topupPct),
  };
}

/* ---------- Invite friends ---------- */

/** The inviter's Telegram ID inside an invite link's start parameter ("ref_123"), or null. */
export function parseBattleRef(raw: unknown, self?: number): number | null {
  const m = /^ref_?(\d{1,19})$/i.exec(String(raw ?? "").trim());
  if (!m) return null;
  const id = Number(m[1]);
  if (!Number.isSafeInteger(id) || id <= 0 || id === self) return null;
  return id;
}

/** The start parameter from Telegram's signed login data, e.g. "ref_123". */
export function startParamOf(initData: string): string {
  try {
    return new URLSearchParams(String(initData ?? "")).get("start_param") ?? "";
  } catch {
    return "";
  }
}

/** A player's own invite link: opens the Battle mini app with their ID attached. */
export function battleInviteLink(botUsername: string, tgId: number): string {
  const bot = cleanBotUsername(botUsername);
  return bot ? `https://t.me/${bot}?startapp=ref_${tgId}` : "";
}

/** All plays a player has made: free (ad) plays and Top Prize plays. */
export function totalBattlePlays(s: BattleState): number {
  return s.totalPlays + s.top.totalPlays;
}

/** Coins the inviter gets for a friend's TON top-up. */
export function referralTopupShare(cfg: BattleConfig, coins: number): number {
  if (!cfg.referral.enabled || cfg.referral.topupPct <= 0) return 0;
  return Math.floor((Math.max(0, coins) * cfg.referral.topupPct) / 100);
}

function normalizeTopup(raw: any): BattleTopup {
  const d = DEFAULT_BATTLE.topup;
  const t = raw && typeof raw === "object" ? raw : {};
  const minTon = Number(t.minTon);
  return {
    enabled: typeof t.enabled === "boolean" ? t.enabled : d.enabled,
    coinsPerTon: int(t.coinsPerTon, 1, 1_000_000_000_000, d.coinsPerTon),
    minTon: Number.isFinite(minTon) && minTon >= 0.01 ? Math.min(1000, Math.round(minTon * 100) / 100) : d.minTon,
    wallet: String(t.wallet ?? "").trim().slice(0, 100),
  };
}

export const DICE_MIN = 2;
export const DICE_MAX = 12;
const DEFAULT_TIER_RANGES: Array<[number, number]> = [
  [2, 4],
  [5, 7],
  [8, 10],
  [11, 12],
];

/** Dice prize board. Older settings (coins per dot only) become ranges paying about the same. */
export function diceTiers(raw: unknown, coinsPerDot: number): DiceTier[] {
  if (Array.isArray(raw)) {
    const list = raw
      .filter((t) => t && typeof t === "object")
      .slice(0, 11)
      .map((t: any) => {
        const a = int(t.min, DICE_MIN, DICE_MAX, DICE_MIN);
        const b = int(t.max, DICE_MIN, DICE_MAX, DICE_MAX);
        return { min: Math.min(a, b), max: Math.max(a, b), coins: int(t.coins, 0, 1_000_000_000, 0) };
      })
      .sort((x, y) => x.min - y.min);
    if (list.length) return list;
  }
  return DEFAULT_TIER_RANGES.map(([min, max]) => ({ min, max, coins: Math.round(((min + max) / 2) * coinsPerDot) }));
}

/** Dice totals no range pays for, so the admin can see gaps. */
export function diceGaps(tiers: DiceTier[]): number[] {
  const out: number[] = [];
  for (let t = DICE_MIN; t <= DICE_MAX; t++) if (!tiers.some((x) => t >= x.min && t <= x.max)) out.push(t);
  return out;
}

/** Which range a dice total falls in (the first one that matches), or -1. */
export function diceTierIndex(tiers: DiceTier[], total: number): number {
  return tiers.findIndex((x) => total >= x.min && total <= x.max);
}

/** "@name", "name" or a t.me link → "@name"; anything else → "". */
export function cleanChannel(v: unknown): string {
  const s = String(v ?? "")
    .trim()
    .replace(/^https?:\/\/(t|telegram)\.me\//i, "")
    .replace(/^@/, "")
    .split(/[/?#]/)[0]!;
  return /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(s) ? `@${s}` : "";
}

/** Public link for a channel like "@name". */
export function channelUrl(channel: string): string {
  const c = cleanChannel(channel);
  return c ? `https://t.me/${c.slice(1)}` : "";
}

/* ---------- Public payout proofs ---------- */

/** "Kingsley" → "Kin***", so proofs never show a full name. */
export function maskName(name: string): string {
  const n = String(name ?? "").trim();
  if (!n) return "Player";
  const chars = [...n];
  return chars.length <= 2 ? `${chars[0]}***` : `${chars.slice(0, 3).join("")}***`;
}

/** "@kizi****" from a Telegram username, else the masked first name: enough to recognise, not to find. */
export function maskHandle(username: string | null | undefined, firstName: string | null | undefined): string {
  const u = String(username ?? "").trim().replace(/^@+/, "");
  if (u) return `@${[...u].slice(0, Math.min(4, Math.max(1, u.length - 1))).join("")}****`;
  return maskName(String(firstName ?? ""));
}

/** "UQBiVYIx…hWlq": enough to recognise a wallet, not the whole address. */
export function shortWallet(w: string): string {
  const s = String(w ?? "").trim();
  return s.length > 14 ? `${s.slice(0, 6)}…${s.slice(-4)}` : s;
}

/* ---------- Money ---------- */

/** TON for a stored amount, rounded down to 6 decimals. */
export function coinsToTon(coins: number, coinsPerTon: number): number {
  if (!(coinsPerTon > 0) || !(coins > 0)) return 0;
  return Math.floor((coins / coinsPerTon) * 1_000_000 + 1e-6) / 1_000_000;
}

// 1 coin = 1 TON. Balances stay whole numbers in the database: UNITS_PER_TON units make 1 TON
// (the saved "coinsPerTon"), so every player keeps exactly the TON value they had.
let UNITS_PER_TON = 1_000_000;
export function setBattleUnits(u: number) {
  if (Number.isFinite(u) && u > 0) {
    UNITS_PER_TON = Math.floor(u);
    setBetTextUnit(UNITS_PER_TON);
  }
}
export function battleUnits(): number {
  return UNITS_PER_TON;
}

/** Stored units for a TON amount the player or admin typed ("0.2" → 200000). */
export function tonToUnits(ton: unknown): number {
  const n = Number(String(ton ?? "").replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * UNITS_PER_TON);
}

/** TON for stored units, as a number (200000 → 0.2). */
export function unitsToTon(units: number): number {
  const n = Math.floor(Number(units) || 0);
  return Math.round((n / UNITS_PER_TON) * 1_000_000) / 1_000_000;
}

/** An amount as TON with a point: 200000 → "0.20", 5250000 → "5.25". */
export function fmtCoins(n: number): string {
  return unitsToTon(n).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 6 });
}

/** A plain count (players, plays, ads): no TON formatting. */
export function fmtCount(n: number): string {
  return Math.floor(Number(n) || 0).toLocaleString("en-US");
}

/** Friendly (UQ.../EQ...) or raw (0:hex) TON address. The server checks it properly too. */
export function looksLikeTonAddress(a: string): boolean {
  const s = a.trim();
  return /^[UEk0][Qf][A-Za-z0-9_-]{46}$/.test(s) || /^-?[01]:[0-9a-fA-F]{64}$/.test(s);
}

/* ---------- Average payout (for the admin) ---------- */

function weightedAverage(list: BattlePrize[]): number {
  const total = list.reduce((t, p) => t + p.weight, 0);
  if (!total) return 0;
  return list.reduce((t, p) => t + p.coins * p.weight, 0) / total;
}

/** Average coins one play pays out, so the admin can see the cost per ad. */
export function averagePayout(cfg: BattleConfig, game: BattleGameId): number {
  switch (game) {
    case "wheel":
      return weightedAverage(cfg.wheel);
    case "scratch":
      return weightedAverage(cfg.scratch);
    case "box":
      return weightedAverage(cfg.box);
    case "coin":
      return (cfg.coin.winCoins * cfg.coin.winChancePct + cfg.coin.loseCoins * (100 - cfg.coin.winChancePct)) / 100;
    case "dice": {
      let sum = 0;
      for (let a = 1; a <= 6; a++)
        for (let b = 1; b <= 6; b++) sum += diceCoins(cfg, a, b);
      return sum / 36;
    }
  }
}

/* ---------- Game results ---------- */

export type Rng = () => number;

export function pickWeighted(list: BattlePrize[], rng: Rng): number {
  const total = list.reduce((t, p) => t + Math.max(0, p.weight), 0);
  if (total <= 0) return 0;
  let x = rng() * total;
  for (let i = 0; i < list.length; i++) {
    x -= Math.max(0, list[i]!.weight);
    if (x < 0) return i;
  }
  return list.length - 1;
}

export function diceCoins(cfg: BattleConfig, a: number, b: number): number {
  const i = diceTierIndex(cfg.dice.tiers, a + b);
  const base = i >= 0 ? cfg.dice.tiers[i]!.coins : 0;
  return a === b ? base * cfg.dice.doublesMultiplier : base;
}

function shuffle<T>(arr: T[], rng: Rng): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** 9 scratch symbols: three of the winning one when won, never three of anything when lost. */
export function scratchGrid(cfg: BattleConfig, prizeIndex: number, rng: Rng): string[] {
  const won = (cfg.scratch[prizeIndex]?.coins ?? 0) > 0;
  const winSym = won ? SCRATCH_SYMBOLS[prizeIndex]! : null;
  const others = SCRATCH_SYMBOLS.filter((s) => s !== winSym);
  const cells: string[] = winSym ? [winSym, winSym, winSym] : [];
  const used: Record<string, number> = {};
  while (cells.length < 9) {
    const s = others[Math.floor(rng() * others.length)]!;
    if ((used[s] ?? 0) >= 2) continue;
    used[s] = (used[s] ?? 0) + 1;
    cells.push(s);
  }
  return shuffle(cells, rng);
}

export type BattleChoice = { side?: "heads" | "tails"; box?: number };

export type BattleResult =
  | { game: "wheel"; coins: number; slice: number }
  | { game: "dice"; coins: number; dice: [number, number] }
  | { game: "scratch"; coins: number; grid: string[]; symbol: string | null }
  | { game: "coin"; coins: number; side: "heads" | "tails"; won: boolean; picked: "heads" | "tails" }
  | { game: "box"; coins: number; picked: number; boxes: number[] };

export function playGame(cfg: BattleConfig, game: BattleGameId, choice: BattleChoice, rng: Rng): BattleResult {
  switch (game) {
    case "wheel": {
      const slice = pickWeighted(cfg.wheel, rng);
      return { game, slice, coins: cfg.wheel[slice]!.coins };
    }
    case "dice": {
      const a = 1 + Math.floor(rng() * 6);
      const b = 1 + Math.floor(rng() * 6);
      return { game, dice: [a, b], coins: diceCoins(cfg, a, b) };
    }
    case "scratch": {
      const i = pickWeighted(cfg.scratch, rng);
      const coins = cfg.scratch[i]!.coins;
      return { game, coins, grid: scratchGrid(cfg, i, rng), symbol: coins > 0 ? SCRATCH_SYMBOLS[i]! : null };
    }
    case "coin": {
      const picked = choice.side === "tails" ? "tails" : "heads";
      const won = rng() * 100 < cfg.coin.winChancePct;
      const side = won ? picked : picked === "heads" ? "tails" : "heads";
      return { game, picked, side, won, coins: won ? cfg.coin.winCoins : cfg.coin.loseCoins };
    }
    case "box": {
      const picked = Math.min(2, Math.max(0, Math.floor(Number(choice.box) || 0)));
      const boxes = [0, 1, 2].map(() => cfg.box[pickWeighted(cfg.box, rng)]!.coins);
      return { game, picked, boxes, coins: boxes[picked]! };
    }
  }
}

/* ---------- Player state ---------- */

export interface BattleState {
  day: string;
  plays: Partial<Record<BattleGameId, number>>;
  lastPlay: number;
  totalPlays: number;
  /** Confirmed ads already watched toward the next play of each game. */
  ads: Partial<Record<BattleGameId, number>>;
  /** Games whose next play counted an unconfirmed ad: that play's win is paid at the admin's percent. */
  adsPartial?: BattleGameId[];
  /** "Watch ads" button: ads watched for coins on `day`. */
  bonus: { day: string; count: number; last: number; total: number };
  /** Top Prize: plays on `day`, and all-time plays, coins put in and coins won. */
  top: { day: string; plays: number; totalPlays: number; staked: number; won: number };
  /** The "friend is active" reward was already checked for this player. */
  refActiveDone?: boolean;
  /** Game bonus: extra plays per game earned with ads on `day`, and bonus ads watched that day. */
  extra: { day: string; plays: Partial<Record<BattleGameId, number>>; ads: number; total: number; last: number };
  /** Admin tasks finished (ids), and when each open task was started. */
  tasks: { done: string[]; started: Record<string, number> };
  /** Sponsor (Adsgram Task) tasks paid on `day`. */
  sponsor: { day: string; count: number; total: number };
  /** Games tab: the game running now (its secret stays on the server), and all-time totals. */
  live?: LiveBetGame;
  bets: BetGameStats;
}

export function parseBattleState(raw: unknown): BattleState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<BattleState>;
  const plays: Partial<Record<BattleGameId, number>> = {};
  const ads: Partial<Record<BattleGameId, number>> = {};
  for (const id of BATTLE_GAME_IDS) {
    const n = Number(r.plays?.[id]);
    if (n > 0) plays[id] = Math.floor(n);
    const a = Number(r.ads?.[id]);
    if (a > 0) ads[id] = Math.min(MAX_ADS_PER_PLAY, Math.floor(a));
  }
  const b = (r.bonus && typeof r.bonus === "object" ? r.bonus : {}) as Partial<BattleState["bonus"]>;
  const t = (r.top && typeof r.top === "object" ? r.top : {}) as Partial<BattleState["top"]>;
  const pos = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
  return {
    day: typeof r.day === "string" ? r.day : "",
    plays,
    lastPlay: Number(r.lastPlay) || 0,
    totalPlays: Math.max(0, Math.floor(Number(r.totalPlays) || 0)),
    ads,
    bonus: {
      day: typeof b.day === "string" ? b.day : "",
      count: Math.max(0, Math.floor(Number(b.count) || 0)),
      last: Number(b.last) || 0,
      total: Math.max(0, Math.floor(Number(b.total) || 0)),
    },
    top: {
      day: typeof t.day === "string" ? t.day : "",
      plays: pos(t.plays),
      totalPlays: pos(t.totalPlays),
      staked: pos(t.staked),
      won: pos(t.won),
    },
    ...(r.refActiveDone === true ? { refActiveDone: true } : {}),
    ...(Array.isArray(r.adsPartial) && r.adsPartial.some((g) => BATTLE_GAME_IDS.includes(g))
      ? { adsPartial: BATTLE_GAME_IDS.filter((g) => (r.adsPartial as unknown[]).includes(g)) }
      : {}),
    extra: parseExtra((r as any).extra),
    tasks: parseTasks((r as any).tasks),
    sponsor: {
      day: typeof (r as any).sponsor?.day === "string" ? (r as any).sponsor.day : "",
      count: pos((r as any).sponsor?.count),
      total: pos((r as any).sponsor?.total),
    },
    ...(parseLive((r as any).live) ? { live: parseLive((r as any).live) } : {}),
    bets: parseBetStats((r as any).bets),
  };
}

function parseExtra(raw: any): BattleState["extra"] {
  const e = raw && typeof raw === "object" ? raw : {};
  const plays: Partial<Record<BattleGameId, number>> = {};
  for (const id of BATTLE_GAME_IDS) {
    const n = Math.floor(Number(e.plays?.[id]) || 0);
    if (n > 0) plays[id] = n;
  }
  return {
    day: typeof e.day === "string" ? e.day : "",
    plays,
    ads: Math.max(0, Math.floor(Number(e.ads) || 0)),
    total: Math.max(0, Math.floor(Number(e.total) || 0)),
    last: Number(e.last) || 0,
  };
}

function parseTasks(raw: any): BattleState["tasks"] {
  const t = raw && typeof raw === "object" ? raw : {};
  const done = Array.isArray(t.done) ? [...new Set(t.done.map((x: unknown) => String(x)).filter(Boolean))].slice(-500) as string[] : [];
  const started: Record<string, number> = {};
  if (t.started && typeof t.started === "object") {
    for (const [k, v] of Object.entries(t.started)) {
      const n = Number(v);
      if (n > 0 && !done.includes(k)) started[k] = n;
    }
  }
  return { done, started };
}

/* ---------- "Watch ads" button ---------- */

/** Reward ads left today, or null when there's no daily limit. */
export function bonusLeft(cfg: BattleConfig, s: BattleState, day: string): number | null {
  if (cfg.adReward.dailyLimit <= 0) return null;
  const used = s.bonus.day === day ? s.bonus.count : 0;
  return Math.max(0, cfg.adReward.dailyLimit - used);
}

/**
 * Milliseconds left on the ad cooldown. One timer covers both optional ad spots
 * (Watch ads for coins and Game bonus) on every network.
 */
export function adCooldownMs(cfg: BattleConfig, s: BattleState, now: number): number {
  const sec = cfg.adReward.adsgramCooldownSeconds;
  if (!(sec > 0)) return 0;
  const last = Math.max(s.bonus.last || 0, s.extra.last || 0);
  if (!last) return 0;
  return Math.max(0, sec * 1000 - (now - last));
}

/** "4:59" or "45s" for a countdown. */
export function fmtCountdown(ms: number): string {
  const t = Math.max(0, Math.ceil(ms / 1000));
  if (t < 60) return `${t}s`;
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

function cooldownText(ms: number): string {
  return `Ad cooldown: please wait ${fmtCountdown(ms)} before the next ad.`;
}

/** Why the player can't watch a reward ad right now, or null when they can. */
export function bonusBlocked(cfg: BattleConfig, s: BattleState, day: string, now: number, adsOn: boolean): string | null {
  if (!cfg.enabled) return `${cfg.name} is closed right now. Please check back soon.`;
  if (!cfg.adReward.enabled || !adsOn) return "Ads for TON are turned off right now.";
  if (bonusLeft(cfg, s, day) === 0) return `You've watched all ${cfg.adReward.dailyLimit} ads for today. Come back tomorrow!`;
  const cool = adCooldownMs(cfg, s, now);
  if (cool > 0) return cooldownText(cool);
  const wait = cfg.minGapSeconds * 1000 - (now - s.bonus.last);
  if (wait > 0) return `Please wait ${Math.ceil(wait / 1000)}s before the next ad.`;
  return null;
}

export function afterBonus(s: BattleState, day: string, now: number): BattleState {
  const count = (s.bonus.day === day ? s.bonus.count : 0) + 1;
  return { ...s, bonus: { day, count, last: now, total: s.bonus.total + 1 } };
}

/** Ads the player must watch for a game this play: 0 when ads are off. */
export function adsNeeded(cfg: BattleConfig, game: BattleGameId, adsOn: boolean): number {
  return cfg.requireAd && adsOn ? cfg.games[game]?.adsPerPlay ?? 1 : 0;
}

/** Ads still to watch before the next play (ads already watched count). */
export function adsLeft(cfg: BattleConfig, s: BattleState, game: BattleGameId, adsOn: boolean): number {
  return Math.max(0, adsNeeded(cfg, game, adsOn) - (s.ads[game] ?? 0));
}

/** One more ad toward the next play. unconfirmed: that play's win is paid at the admin's percent. */
export function afterAd(s: BattleState, game: BattleGameId, unconfirmed = false): BattleState {
  const next: BattleState = { ...s, ads: { ...s.ads, [game]: Math.min(MAX_ADS_PER_PLAY, (s.ads[game] ?? 0) + 1) } };
  if (unconfirmed && !(s.adsPartial ?? []).includes(game)) next.adsPartial = [...(s.adsPartial ?? []), game];
  return next;
}

/** Coins paid for an unconfirmed ad: the admin's percent, rounded down. */
export function partialCoins(coins: number, pct: number): number {
  return Math.floor((Math.max(0, Number(coins) || 0) * Math.max(0, Math.min(100, pct))) / 100);
}

/** Extra plays for an unconfirmed bonus ad: the admin's percent, at least one. */
export function partialPlays(plays: number, pct: number): number {
  const full = Math.max(0, Math.floor(Number(plays) || 0));
  if (full <= 0 || pct <= 0) return 0;
  return Math.min(full, Math.max(1, Math.round((full * Math.min(100, pct)) / 100)));
}

/** Plays used today for a game (a new day starts at 0). */
export function playsToday(s: BattleState, game: BattleGameId, day: string): number {
  return s.day === day ? (s.plays[game] ?? 0) : 0;
}

/** Why a play isn't allowed right now, or null when it is. */
export function playBlocked(cfg: BattleConfig, s: BattleState, game: BattleGameId, day: string, now: number): string | null {
  if (!cfg.enabled) return `${cfg.name} is closed right now. Please check back soon.`;
  const g = cfg.games[game];
  if (!g?.enabled) return `${BATTLE_GAME_INFO[game].name} is turned off right now.`;
  if (g.dailyLimit > 0 && playsToday(s, game, day) >= g.dailyLimit + extraPlays(s, game, day)) {
    return cfg.playBonus.enabled
      ? `You've used all your plays of ${BATTLE_GAME_INFO[game].name} today. Watch a bonus ad for more plays, or come back tomorrow!`
      : `You've used all ${g.dailyLimit} plays of ${BATTLE_GAME_INFO[game].name} today. Come back tomorrow!`;
  }
  const wait = cfg.minGapSeconds * 1000 - (now - s.lastPlay);
  if (wait > 0) return `Please wait ${Math.ceil(wait / 1000)}s before playing again.`;
  return null;
}

export function afterPlay(s: BattleState, game: BattleGameId, day: string, now: number): BattleState {
  const plays = s.day === day ? { ...s.plays } : {};
  plays[game] = (plays[game] ?? 0) + 1;
  const ads = { ...s.ads };
  delete ads[game];
  const next: BattleState = { ...s, day, plays, lastPlay: now, totalPlays: s.totalPlays + 1, ads };
  const rest = (s.adsPartial ?? []).filter((g) => g !== game);
  if (rest.length) next.adsPartial = rest;
  else delete next.adsPartial;
  return next;
}

/* ---------- Top Prize ---------- */

/**
 * Multiplier a free-mode prize is worth in Top Prize: the prize compared to the game's average prize,
 * scaled so that over many plays players get back the admin's payout percent of what they put in.
 * Rounded to 2 decimals so the screen shows exactly what is paid.
 */
export function topMultiplier(cfg: BattleConfig, game: BattleGameId, prizeCoins: number): number {
  if (game === "wheel") {
    const fixed = cfg.wheel.find((p) => p.coins === prizeCoins && p.topMultiplier && p.topMultiplier > 0)?.topMultiplier;
    if (fixed) return fixed;
  }
  const avg = averagePayout(cfg, game);
  if (!(avg > 0) || !(prizeCoins > 0)) return 0;
  return Math.floor((prizeCoins / avg) * (cfg.topPrize.payoutPct / 100) * 100) / 100;
}

/** Coins a Top Prize play pays for a stake and the free-mode prize it landed on. */
export function topWin(cfg: BattleConfig, game: BattleGameId, stake: number, prizeCoins: number): number {
  return Math.floor(stake * topMultiplier(cfg, game, prizeCoins));
}

/** Biggest prize a game can pay in free mode. */
export function maxPrize(cfg: BattleConfig, game: BattleGameId): number {
  switch (game) {
    case "wheel":
      return Math.max(0, ...cfg.wheel.filter((p) => p.weight > 0).map((p) => p.coins));
    case "scratch":
      return Math.max(0, ...cfg.scratch.filter((p) => p.weight > 0).map((p) => p.coins));
    case "box":
      return Math.max(0, ...cfg.box.filter((p) => p.weight > 0).map((p) => p.coins));
    case "coin":
      return cfg.coin.winChancePct > 0 ? Math.max(cfg.coin.winCoins, cfg.coin.loseCoins) : cfg.coin.loseCoins;
    case "dice": {
      let best = 0;
      for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) best = Math.max(best, diceCoins(cfg, a, b));
      return best;
    }
  }
}

export function topMaxMultiplier(cfg: BattleConfig, game: BattleGameId): number {
  return topMultiplier(cfg, game, maxPrize(cfg, game));
}

/** "×1.8", "×33" */
export function fmtMult(m: number): string {
  return `×${Number.isInteger(m) ? m : m.toFixed(2).replace(/0$/, "")}`;
}

export function topPlaysToday(s: BattleState, day: string): number {
  return s.top.day === day ? s.top.plays : 0;
}

/** Why a Top Prize play isn't allowed right now, or null when it is. */
export function topBlocked(cfg: BattleConfig, s: BattleState, game: BattleGameId, stake: number, coins: number, day: string, now: number): string | null {
  if (!cfg.enabled) return `${cfg.name} is closed right now. Please check back soon.`;
  if (!cfg.topPrize.enabled) return "Top Prize is turned off right now.";
  if (!cfg.games[game]?.enabled) return `${BATTLE_GAME_INFO[game].name} is turned off right now.`;
  if (!(averagePayout(cfg, game) > 0)) return `Top Prize isn't available on ${BATTLE_GAME_INFO[game].name} right now.`;
  if (!Number.isInteger(stake) || stake < cfg.topPrize.minStake) return `The smallest Top Prize amount is ${fmtCoins(cfg.topPrize.minStake)} TON.`;
  if (stake > cfg.topPrize.maxStake) return `The biggest Top Prize amount is ${fmtCoins(cfg.topPrize.maxStake)} TON.`;
  if (stake > coins) return "You don't have enough coins for that amount. Lower it or buy more coins in Wallet.";
  if (cfg.topPrize.dailyLimit > 0 && topPlaysToday(s, day) >= cfg.topPrize.dailyLimit) {
    return `You've used all ${cfg.topPrize.dailyLimit} Top Prize plays today. Come back tomorrow!`;
  }
  const wait = cfg.minGapSeconds * 1000 - (now - s.lastPlay);
  if (wait > 0) return `Please wait ${Math.ceil(wait / 1000)}s before playing again.`;
  return null;
}

export function afterTopPlay(s: BattleState, day: string, now: number, stake: number, won: number): BattleState {
  const plays = (s.top.day === day ? s.top.plays : 0) + 1;
  return {
    ...s,
    lastPlay: now,
    totalPlays: s.totalPlays + 1,
    top: { day, plays, totalPlays: s.top.totalPlays + 1, staked: s.top.staked + stake, won: s.top.won + won },
  };
}

/** Coins a TON top-up gives. */
export function tonToBattleCoins(ton: number, coinsPerTon: number): number {
  if (!(ton > 0) || !(coinsPerTon > 0)) return 0;
  return Math.floor(ton * coinsPerTon);
}


/** Adsgram block IDs: Reward = numbers ("123"), Interstitial = "int-123", Task = "task-123". */
export type AdsgramBlockKind = "reward" | "interstitial" | "task" | "invalid" | "empty";

export function adsgramBlockKind(raw: unknown): AdsgramBlockKind {
  const v = String(raw ?? "").trim();
  if (!v) return "empty";
  if (/^\d{1,20}$/.test(v)) return "reward";
  if (/^int-\d{1,20}$/i.test(v)) return "interstitial";
  if (/^task-\d{1,20}$/i.test(v)) return "task";
  return "invalid";
}

/** Battle pays coins for ads, so only a Reward block (numbers only) is kept. */
export function cleanAdsgramRewardBlock(raw: unknown): string {
  const v = String(raw ?? "").trim();
  return adsgramBlockKind(v) === "reward" ? v : "";
}

/** Monetag Zone IDs are numbers. */
export function cleanMonetagZone(raw: unknown): string {
  const v = String(raw ?? "").trim();
  return /^\d{3,20}$/.test(v) ? v : "";
}

/**
 * The ad blocks Battle uses. Battle has its own Monetag zone (registered as its own app).
 * Adsgram: the Battle bot's own Reward block; only while Battle runs inside the main bot
 * (no Battle bot ID set) can it borrow the main app's block, as Adsgram ties a block to one bot.
 */
export function battleAdNetworks(
  app: { ads?: { enabled?: boolean; adsgramEnabled?: boolean; adsgramBlockId?: string } },
  battle: Pick<BattleConfig, "adsgramBlockId" | "monetagEnabled" | "monetagZoneId" | "botId">,
): { on: boolean; adsgramBlockId: string; monetagZoneId: string } {
  const main = app.ads?.adsgramEnabled ? cleanAdsgramRewardBlock(app.ads?.adsgramBlockId) : "";
  const adsgramBlockId = battle.adsgramBlockId || (!battle.botId ? main : "");
  const monetagZoneId = battle.monetagEnabled ? battle.monetagZoneId : "";
  return { on: app.ads?.enabled !== false && !!(adsgramBlockId || monetagZoneId), adsgramBlockId, monetagZoneId };
}


/* ---------- Game bonus (extra plays for an ad) ---------- */

/** Extra plays of a game earned with bonus ads today. */
export function extraPlays(s: BattleState, game: BattleGameId, day: string): number {
  return s.extra.day === day ? s.extra.plays[game] ?? 0 : 0;
}

/** Plays left today for a game, bonus plays included (null = no daily limit). */
export function playsLeftToday(cfg: BattleConfig, s: BattleState, game: BattleGameId, day: string): number | null {
  const lim = cfg.games[game]?.dailyLimit ?? 0;
  if (lim <= 0) return null;
  return Math.max(0, lim + extraPlays(s, game, day) - playsToday(s, game, day));
}

/** Game bonus ads left today, or null when there's no daily limit. */
export function playBonusLeft(cfg: BattleConfig, s: BattleState, day: string): number | null {
  if (cfg.playBonus.dailyAds <= 0) return null;
  const used = s.extra.day === day ? s.extra.ads : 0;
  return Math.max(0, cfg.playBonus.dailyAds - used);
}

/** Why the player can't watch a Game bonus ad for this game, or null when they can. */
export function playBonusBlocked(cfg: BattleConfig, s: BattleState, game: BattleGameId, day: string, adsOn: boolean, now = Date.now()): string | null {
  if (!cfg.enabled) return `${cfg.name} is closed right now. Please check back soon.`;
  if (!cfg.playBonus.enabled || !adsOn) return "Game bonus ads are turned off right now.";
  if (!cfg.games[game]?.enabled) return `${BATTLE_GAME_INFO[game].name} is turned off right now.`;
  if ((cfg.games[game]?.dailyLimit ?? 0) <= 0) return `${BATTLE_GAME_INFO[game].name} has no daily limit, so you don't need bonus plays.`;
  if (playBonusLeft(cfg, s, day) === 0) return `You've watched all ${cfg.playBonus.dailyAds} bonus ads for today. Come back tomorrow!`;
  const cool = adCooldownMs(cfg, s, now);
  if (cool > 0) return cooldownText(cool);
  return null;
}

export function afterPlayBonus(cfg: BattleConfig, s: BattleState, game: BattleGameId, day: string, add = cfg.playBonus.playsPerAd, now = Date.now()): BattleState {
  const same = s.extra.day === day;
  const plays = same ? { ...s.extra.plays } : {};
  plays[game] = (plays[game] ?? 0) + Math.max(0, add);
  return { ...s, extra: { day, plays, ads: (same ? s.extra.ads : 0) + 1, total: s.extra.total + 1, last: now } };
}

/* ---------- Tasks ---------- */

/** Why this task can't be started right now, or null. */
export function taskStartBlocked(cfg: BattleConfig, s: BattleState, id: string): string | null {
  const t = cfg.tasks.find((x) => x.id === id);
  if (!cfg.enabled) return `${cfg.name} is closed right now. Please check back soon.`;
  if (!t || !t.enabled || !t.url) return "This task isn't available any more.";
  if (s.tasks.done.includes(id)) return "You've already done this task.";
  return null;
}

export function afterTaskStart(s: BattleState, id: string, now: number): BattleState {
  if (s.tasks.started[id]) return s;
  return { ...s, tasks: { ...s.tasks, started: { ...s.tasks.started, [id]: now } } };
}

/** Why this task can't be claimed yet (link tasks wait taskSeconds after Start), or null. */
export function taskClaimBlocked(cfg: BattleConfig, s: BattleState, id: string, now: number): string | null {
  const start = taskStartBlocked(cfg, s, id);
  if (start) return start;
  const t = cfg.tasks.find((x) => x.id === id)!;
  const began = s.tasks.started[id];
  if (!began) return "Tap Start and open the task first.";
  if (t.kind === "link") {
    const wait = cfg.taskSeconds * 1000 - (now - began);
    if (wait > 0) return `Please wait ${Math.ceil(wait / 1000)}s, then claim.`;
  }
  return null;
}

export function afterTaskDone(s: BattleState, id: string): BattleState {
  const started = { ...s.tasks.started };
  delete started[id];
  return { ...s, tasks: { done: [...s.tasks.done, id].slice(-500), started } };
}

/** Sponsor tasks left today, or null when there's no daily limit. */
export function sponsorLeft(cfg: BattleConfig, s: BattleState, day: string): number | null {
  if (cfg.sponsor.dailyLimit <= 0) return null;
  return Math.max(0, cfg.sponsor.dailyLimit - (s.sponsor.day === day ? s.sponsor.count : 0));
}

export function afterSponsor(s: BattleState, day: string): BattleState {
  const count = (s.sponsor.day === day ? s.sponsor.count : 0) + 1;
  return { ...s, sponsor: { day, count, total: s.sponsor.total + 1 } };
}

/** New task id for the admin editor. */
export function newTaskId(now = Date.now()): string {
  return `t${now.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}
