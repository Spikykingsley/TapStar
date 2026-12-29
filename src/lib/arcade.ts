// TapStar Arcade: a separate space with its own Telegram bot, its own coin balance,
// five skill games (Stack Tower, Fruit Slice, Flappy Ninja, 2048, Snake), a weekly leaderboard
// and TON withdrawals the admin approves.
// Everything here is pure (no server or browser code) so it can be tested and shared.

export type ArcadeGameId = "stack" | "slice" | "flappy" | "merge" | "snake";
/** Display order. */
export const ARCADE_GAME_IDS: ArcadeGameId[] = ["stack", "slice", "flappy", "merge", "snake"];

export const ARCADE_GAME_INFO: Record<ArcadeGameId, { name: string; emoji: string; blurb: string; unit: string }> = {
  stack: { name: "Stack Tower", emoji: "🧱", blurb: "Tap to drop each block. Stack as high as you can", unit: "blocks" },
  slice: { name: "Fruit Slice", emoji: "🍉", blurb: "Swipe to slice the fruit. Don't touch the bombs", unit: "points" },
  flappy: { name: "Flappy Ninja", emoji: "🥷", blurb: "Tap to fly through the gaps", unit: "gaps" },
  merge: { name: "2048", emoji: "🔢", blurb: "Swipe to merge tiles and reach 2048", unit: "points" },
  snake: { name: "Snake", emoji: "🐍", blurb: "Eat the food and grow. Don't bite yourself", unit: "food" },
};

/** How a game's score turns into coins, and what counts as a believable score. */
export interface ArcadeScoring {
  /** Coins for each point scored (decimals allowed, e.g. 0.05). */
  coinsPerPoint: number;
  /** Most coins one play can pay. */
  maxCoins: number;
  /** Highest score the server accepts for one play. */
  maxScore: number;
  /** Fastest a real player can score, in points per second. Faster scores are refused. */
  maxPointsPerSec: number;
  /** Challenge: the score a player must reach to win their stake times the multiplier. */
  target: number;
}

/** Weekly leaderboard: each game's best weekly scores, with coin prizes for the top places. */
export interface ArcadeLeaderboard {
  enabled: boolean;
  /** Coins for 1st, 2nd, 3rd… in each game (up to 10 places). */
  prizes: number[];
}

export interface ArcadeGameSettings {
  enabled: boolean;
  /** Plays per player per day (0 = no limit). */
  dailyLimit: number;
  /** Ads a player watches for one play (1 to 10). */
  adsPerPlay: number;
}

/** Payout proofs on the Arcade screens and in its Telegram channel. */
export interface ArcadeProofs {
  /** Master switch matching TapStar's Show Proofs control. */
  enabled: boolean;
  /** "Official payout proofs" banner with the channel link. */
  showBanner: boolean;
  /** List of recent paid withdrawals everyone can see. */
  showPublic: boolean;
  /** Moving withdrawal ticker at the top of the Arcade app. */
  showTicker: boolean;
  /** Show a coin name (e.g. "MUT") after amounts in the moving ticker. Off = amounts only. */
  tickerUnitOn: boolean;
  /** Coin name shown in the ticker when tickerUnitOn is on. */
  tickerUnit: string;
  /** Telegram channel for Arcade payout proofs (@name or t.me link). Empty = the main app's payout channel. */
  channel: string;
  /** Post each paid Arcade withdrawal to that channel. */
  postToChannel: boolean;
}

export interface ArcadeAdReward {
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
 * Challenge: players put in part of their Arcade balance instead of watching an ad.
 * Reaching the target score pays the stake times the multiplier; missing it keeps the stake.
 */
export interface ArcadeTopPrize {
  enabled: boolean;
  /** Smallest and biggest stake per play, in coins. */
  minStake: number;
  maxStake: number;
  /** Reaching the game's target score pays the stake times this (e.g. 2). */
  multiplier: number;
  /** Challenge plays per player per day, all games together (0 = no limit). */
  dailyLimit: number;
}

/** Buying Arcade coins with TON. */
export interface ArcadeTopup {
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
export interface ArcadeReferral {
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
export interface ArcadePlayBonus {
  enabled: boolean;
  /** Extra plays one ad gives (for the game the player is on). */
  playsPerAd: number;
  /** Bonus ads a player can watch per day, all games together (0 = no limit). */
  dailyAds: number;
}

/** A task the admin adds: open a link (or join a Telegram channel) and claim coins once. */
export interface ArcadeTask {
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

/** Adsgram Task block (sponsor tasks) registered for the Arcade bot. */
export interface ArcadeSponsor {
  enabled: boolean;
  /** task-12345 */
  blockId: string;
  coins: number;
  /** Sponsor tasks a player can be paid for per day (0 = no limit). */
  dailyLimit: number;
}

export interface ArcadeConfig {
  enabled: boolean;
  name: string;
  /** Numeric ID of the Arcade bot (the number before ":" in its token). Lets the app trust logins from it. */
  botId: string;
  /** Arcade bot username without @, for links. */
  botUsername: string;
  /** Players must watch an ad before each play. */
  requireAd: boolean;
  /** The ad only counts when the player taps inside it. */
  requireAdClick: boolean;
  /** Adsgram Reward block registered for the Arcade bot (numbers only). Empty = no Adsgram on Arcade. */
  adsgramBlockId: string;
  /**
   * The key= value in the Arcade Adsgram block's Reward URL, when it differs from
   * ADSGRAM_REWARD_SECRET (Adsgram locks that URL once a block is approved).
   * Server-only: never sent to players.
   */
  adsgramRewardKey: string;
  /** Monetag for the Arcade bot, registered as its own app on Monetag. */
  monetagEnabled: boolean;
  /** Monetag Zone ID of the Arcade app (numbers only). Empty = no Monetag on Arcade. */
  monetagZoneId: string;
  /** Coins a new player starts with. */
  welcomeBonus: number;
  /** Seconds a player must wait between plays. */
  minGapSeconds: number;
  games: Record<ArcadeGameId, ArcadeGameSettings>;
  scoring: Record<ArcadeGameId, ArcadeScoring>;
  leaderboard: ArcadeLeaderboard;
  adReward: ArcadeAdReward;
  /** Coins that make 1 TON. */
  coinsPerTon: number;
  minWithdrawCoins: number;
  withdrawEnabled: boolean;
  proofs: ArcadeProofs;
  topPrize: ArcadeTopPrize;
  topup: ArcadeTopup;
  referral: ArcadeReferral;
  playBonus: ArcadePlayBonus;
  tasks: ArcadeTask[];
  /** Seconds a player waits after opening a task link before they can claim. */
  taskSeconds: number;
  sponsor: ArcadeSponsor;
}

export const MAX_TASKS = 50;

export const MAX_ADS_PER_PLAY = 10;

/** Longest a game may run before its score is refused (minutes). */
export const MAX_RUN_MINUTES = 90;

export const DEFAULT_ARCADE: ArcadeConfig = {
  enabled: true,
  name: "Pixel Rush Arcade",
  botId: "",
  botUsername: "",
  requireAd: true,
  requireAdClick: false,
  adsgramBlockId: "",
  adsgramRewardKey: "",
  monetagEnabled: false,
  monetagZoneId: "",
  welcomeBonus: 500,
  minGapSeconds: 5,
  games: {
    stack: { enabled: true, dailyLimit: 20, adsPerPlay: 1 },
    slice: { enabled: true, dailyLimit: 20, adsPerPlay: 1 },
    flappy: { enabled: true, dailyLimit: 20, adsPerPlay: 1 },
    merge: { enabled: true, dailyLimit: 20, adsPerPlay: 1 },
    snake: { enabled: true, dailyLimit: 20, adsPerPlay: 1 },
  },
  scoring: {
    stack: { coinsPerPoint: 5, maxCoins: 1000, maxScore: 500, maxPointsPerSec: 2.5, target: 25 },
    slice: { coinsPerPoint: 3, maxCoins: 1000, maxScore: 3000, maxPointsPerSec: 8, target: 40 },
    flappy: { coinsPerPoint: 10, maxCoins: 1000, maxScore: 1000, maxPointsPerSec: 1.5, target: 15 },
    merge: { coinsPerPoint: 0.05, maxCoins: 1000, maxScore: 400000, maxPointsPerSec: 400, target: 2000 },
    snake: { coinsPerPoint: 8, maxCoins: 1000, maxScore: 1000, maxPointsPerSec: 4, target: 20 },
  },
  leaderboard: { enabled: true, prizes: [100_000, 50_000, 25_000] },
  adReward: { enabled: true, coins: 50, dailyLimit: 10, adsgramCooldownSeconds: 0 },
  coinsPerTon: 1_000_000,
  minWithdrawCoins: 500_000,
  withdrawEnabled: true,
  proofs: { enabled: true, showBanner: true, showPublic: true, showTicker: true, tickerUnitOn: false, tickerUnit: "MUT", channel: "", postToChannel: true },
  topPrize: { enabled: true, minStake: 300, maxStake: 100_000, multiplier: 2, dailyLimit: 0 },
  topup: { enabled: true, coinsPerTon: 1_000_000, minTon: 0.1, wallet: "" },
  referral: { enabled: true, friendBonus: 500, activePlays: 10, activeBonus: 2000, topupPct: 5 },
  playBonus: { enabled: true, playsPerAd: 3, dailyAds: 5 },
  tasks: [],
  taskSeconds: 10,
  sponsor: { enabled: false, blockId: "", coins: 100, dailyLimit: 10 },
};

const int = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** A number with up to 2 decimals, kept between min and max. */
const dec = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 100) / 100)) : fallback;
};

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

export function normalizeArcade(raw: unknown): ArcadeConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<ArcadeConfig> & Record<string, any>;
  const d = DEFAULT_ARCADE;
  const games = {} as Record<ArcadeGameId, ArcadeGameSettings>;
  for (const id of ARCADE_GAME_IDS) {
    const g = (r.games && (r.games as any)[id]) || {};
    games[id] = {
      enabled: typeof g.enabled === "boolean" ? g.enabled : d.games[id].enabled,
      dailyLimit: int(g.dailyLimit, 0, 100_000, d.games[id].dailyLimit),
      adsPerPlay: int(g.adsPerPlay, 1, MAX_ADS_PER_PLAY, d.games[id].adsPerPlay),
    };
  }
  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : d.enabled,
    name: String(r.name ?? "").trim().replace(/^tap\s*star\s*arcade$/i, "").slice(0, 40) || d.name,
    botId: cleanBotId(r.botId),
    botUsername: cleanBotUsername(r.botUsername),
    requireAd: typeof r.requireAd === "boolean" ? r.requireAd : d.requireAd,
    requireAdClick: typeof r.requireAdClick === "boolean" ? r.requireAdClick : d.requireAdClick,
    adsgramBlockId: cleanAdsgramRewardBlock(r.adsgramBlockId),
    adsgramRewardKey: cleanRewardKey(r.adsgramRewardKey),
    monetagEnabled: r.monetagEnabled === true,
    monetagZoneId: cleanMonetagZone(r.monetagZoneId),
    welcomeBonus: int(r.welcomeBonus, 0, 1_000_000_000, d.welcomeBonus),
    minGapSeconds: int(r.minGapSeconds, 0, 3600, d.minGapSeconds),
    games,
    scoring: normalizeScoring(r.scoring),
    leaderboard: {
      enabled: typeof r.leaderboard?.enabled === "boolean" ? r.leaderboard.enabled : d.leaderboard.enabled,
      prizes: Array.isArray(r.leaderboard?.prizes)
        ? r.leaderboard.prizes.slice(0, 10).map((x: unknown) => int(x, 0, 1_000_000_000_000, 0))
        : [...d.leaderboard.prizes],
    },
    adReward: {
      enabled: typeof r.adReward?.enabled === "boolean" ? r.adReward.enabled : d.adReward.enabled,
      coins: int(r.adReward?.coins, 0, 1_000_000_000, d.adReward.coins),
      dailyLimit: int(r.adReward?.dailyLimit, 0, 100_000, d.adReward.dailyLimit),
      adsgramCooldownSeconds: int(r.adReward?.adsgramCooldownSeconds, 0, 86_400, d.adReward.adsgramCooldownSeconds),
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
  };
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
export function taskChat(t: Pick<ArcadeTask, "chat" | "url">): string {
  const c = String(t.chat ?? "").trim();
  if (/^-100\d{5,20}$/.test(c)) return c;
  const name = c.replace(/^https?:\/\/t\.me\//i, "").replace(/^@/, "");
  if (/^[A-Za-z][A-Za-z0-9_]{3,63}$/.test(name)) return `@${name}`;
  const m = String(t.url ?? "").match(/^https?:\/\/(?:www\.)?t\.me\/([A-Za-z][A-Za-z0-9_]{3,63})\/?$/i);
  return m ? `@${m[1]}` : "";
}

function normalizeTasks(raw: unknown): ArcadeTask[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ArcadeTask[] = [];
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

function normalizeTopPrize(raw: any): ArcadeTopPrize {
  const d = DEFAULT_ARCADE.topPrize;
  const t = raw && typeof raw === "object" ? raw : {};
  const minStake = int(t.minStake, 1, 1_000_000_000, d.minStake);
  return {
    enabled: typeof t.enabled === "boolean" ? t.enabled : d.enabled,
    minStake,
    maxStake: Math.max(minStake, int(t.maxStake, 1, 1_000_000_000_000, d.maxStake)),
    multiplier: dec(t.multiplier, 1.1, 100, d.multiplier),
    dailyLimit: int(t.dailyLimit, 0, 100_000, d.dailyLimit),
  };
}

function normalizeScoring(raw: any): Record<ArcadeGameId, ArcadeScoring> {
  const out = {} as Record<ArcadeGameId, ArcadeScoring>;
  for (const id of ARCADE_GAME_IDS) {
    const d = DEFAULT_ARCADE.scoring[id];
    const t = raw && typeof raw === "object" && raw[id] && typeof raw[id] === "object" ? raw[id] : {};
    out[id] = {
      coinsPerPoint: dec(t.coinsPerPoint, 0, 1_000_000, d.coinsPerPoint),
      maxCoins: int(t.maxCoins, 0, 1_000_000_000, d.maxCoins),
      maxScore: int(t.maxScore, 1, 100_000_000, d.maxScore),
      maxPointsPerSec: dec(t.maxPointsPerSec, 0.1, 100_000, d.maxPointsPerSec),
      target: int(t.target, 1, 100_000_000, d.target),
    };
  }
  return out;
}

function normalizeReferral(raw: any): ArcadeReferral {
  const d = DEFAULT_ARCADE.referral;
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
export function parseArcadeRef(raw: unknown, self?: number): number | null {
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

/** A player's own invite link: opens the Arcade mini app with their ID attached. */
export function arcadeInviteLink(botUsername: string, tgId: number): string {
  const bot = cleanBotUsername(botUsername);
  return bot ? `https://t.me/${bot}?startapp=ref_${tgId}` : "";
}

/** All plays a player has made: free (ad) plays and Challenges. */
export function totalArcadePlays(s: ArcadeState): number {
  return s.totalPlays + s.top.totalPlays;
}

/** Coins the inviter gets for a friend's TON top-up. */
export function referralTopupShare(cfg: ArcadeConfig, coins: number): number {
  if (!cfg.referral.enabled || cfg.referral.topupPct <= 0) return 0;
  return Math.floor((Math.max(0, coins) * cfg.referral.topupPct) / 100);
}

function normalizeTopup(raw: any): ArcadeTopup {
  const d = DEFAULT_ARCADE.topup;
  const t = raw && typeof raw === "object" ? raw : {};
  const minTon = Number(t.minTon);
  return {
    enabled: typeof t.enabled === "boolean" ? t.enabled : d.enabled,
    coinsPerTon: int(t.coinsPerTon, 1, 1_000_000_000_000, d.coinsPerTon),
    minTon: Number.isFinite(minTon) && minTon >= 0.01 ? Math.min(1000, Math.round(minTon * 100) / 100) : d.minTon,
    wallet: String(t.wallet ?? "").trim().slice(0, 100),
  };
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

/** TON for a coin amount, rounded down to 4 decimals. */
export function coinsToTon(coins: number, coinsPerTon: number): number {
  if (!(coinsPerTon > 0) || !(coins > 0)) return 0;
  return Math.floor((coins / coinsPerTon) * 10_000) / 10_000;
}

export function fmtCoins(n: number): string {
  return Math.floor(Number(n) || 0).toLocaleString("en-US");
}

/** Friendly (UQ.../EQ...) or raw (0:hex) TON address. The server checks it properly too. */
export function looksLikeTonAddress(a: string): boolean {
  const s = a.trim();
  return /^[UEk0][Qf][A-Za-z0-9_-]{46}$/.test(s) || /^-?[01]:[0-9a-fA-F]{64}$/.test(s);
}

/* ---------- Scores ---------- */

/** Coins a free play pays for a score: points × coins per point, capped. */
export function scoreCoins(cfg: ArcadeConfig, game: ArcadeGameId, score: number): number {
  const s = cfg.scoring[game];
  return Math.max(0, Math.min(s.maxCoins, Math.floor(Math.max(0, Math.floor(score)) * s.coinsPerPoint + 1e-9)));
}

/** Why the server refuses a score, or null when it looks like a real play. */
export function scoreProblem(cfg: ArcadeConfig, game: ArcadeGameId, score: number, elapsedMs: number): string | null {
  if (!Number.isInteger(score) || score < 0) return "That score isn't valid.";
  const s = cfg.scoring[game];
  if (score > s.maxScore) return "That score is too high to be real.";
  if (elapsedMs > MAX_RUN_MINUTES * 60_000) return "This game ran too long, so its score can't be counted. Start a new game.";
  const secs = Math.max(0, elapsedMs) / 1000;
  if (score > Math.ceil(s.maxPointsPerSec * secs) + 3) return "That score came in too fast to be real.";
  return null;
}

/** Coins a Challenge pays when the player reaches the target. */
export function challengeWin(cfg: ArcadeConfig, stake: number): number {
  return Math.floor(Math.max(0, stake) * cfg.topPrize.multiplier);
}

/** What one finished game paid. */
export interface ArcadeResult {
  game: ArcadeGameId;
  score: number;
  coins: number;
  /** The player's best score in this game this week. */
  best: number;
  /** Challenge: coins put in (0 for a free play), the target score and whether it was reached. */
  stake: number;
  target: number;
  won: boolean;
  partialPct?: number;
}

/* ---------- Player state ---------- */

export interface ArcadeState {
  day: string;
  plays: Partial<Record<ArcadeGameId, number>>;
  lastPlay: number;
  totalPlays: number;
  /** Confirmed ads already watched toward the next play of each game. */
  ads: Partial<Record<ArcadeGameId, number>>;
  /** Games whose next play counted an unconfirmed ad: that play's win is paid at the admin's percent. */
  adsPartial?: ArcadeGameId[];
  /** "Watch ads" button: ads watched for coins on `day`. */
  bonus: { day: string; count: number; last: number; total: number };
  /** Challenge: plays on `day`, and all-time plays, coins put in and coins won. */
  top: { day: string; plays: number; totalPlays: number; staked: number; won: number };
  /** The "friend is active" reward was already checked for this player. */
  refActiveDone?: boolean;
  /** Game bonus: extra plays per game earned with ads on `day`, and bonus ads watched that day. */
  extra: { day: string; plays: Partial<Record<ArcadeGameId, number>>; ads: number; total: number; last: number };
  /** The game in progress: started by the server, finished with its score. */
  run?: { id: string; game: ArcadeGameId; start: number; stake: number; partial?: number };
  /** Admin tasks finished (ids), and when each open task was started. */
  tasks: { done: string[]; started: Record<string, number> };
  /** Sponsor (Adsgram Task) tasks paid on `day`. */
  sponsor: { day: string; count: number; total: number };
}

export function parseArcadeState(raw: unknown): ArcadeState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<ArcadeState>;
  const plays: Partial<Record<ArcadeGameId, number>> = {};
  const ads: Partial<Record<ArcadeGameId, number>> = {};
  for (const id of ARCADE_GAME_IDS) {
    const n = Number(r.plays?.[id]);
    if (n > 0) plays[id] = Math.floor(n);
    const a = Number(r.ads?.[id]);
    if (a > 0) ads[id] = Math.min(MAX_ADS_PER_PLAY, Math.floor(a));
  }
  const b = (r.bonus && typeof r.bonus === "object" ? r.bonus : {}) as Partial<ArcadeState["bonus"]>;
  const t = (r.top && typeof r.top === "object" ? r.top : {}) as Partial<ArcadeState["top"]>;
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
    ...(Array.isArray(r.adsPartial) && r.adsPartial.some((g) => ARCADE_GAME_IDS.includes(g))
      ? { adsPartial: ARCADE_GAME_IDS.filter((g) => (r.adsPartial as unknown[]).includes(g)) }
      : {}),
    ...(parseRun((r as any).run) ? { run: parseRun((r as any).run)! } : {}),
    extra: parseExtra((r as any).extra),
    tasks: parseTasks((r as any).tasks),
    sponsor: {
      day: typeof (r as any).sponsor?.day === "string" ? (r as any).sponsor.day : "",
      count: pos((r as any).sponsor?.count),
      total: pos((r as any).sponsor?.total),
    },
  };
}

function parseRun(raw: any): ArcadeState["run"] | null {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id ?? "");
  if (!/^[a-f0-9]{16,40}$/.test(id) || !ARCADE_GAME_IDS.includes(raw.game)) return null;
  const partial = Math.floor(Number(raw.partial) || 0);
  return {
    id,
    game: raw.game,
    start: Number(raw.start) || 0,
    stake: Math.max(0, Math.floor(Number(raw.stake) || 0)),
    ...(partial > 0 ? { partial: Math.min(100, partial) } : {}),
  };
}

function parseExtra(raw: any): ArcadeState["extra"] {
  const e = raw && typeof raw === "object" ? raw : {};
  const plays: Partial<Record<ArcadeGameId, number>> = {};
  for (const id of ARCADE_GAME_IDS) {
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

function parseTasks(raw: any): ArcadeState["tasks"] {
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
export function bonusLeft(cfg: ArcadeConfig, s: ArcadeState, day: string): number | null {
  if (cfg.adReward.dailyLimit <= 0) return null;
  const used = s.bonus.day === day ? s.bonus.count : 0;
  return Math.max(0, cfg.adReward.dailyLimit - used);
}

/**
 * Milliseconds left on the ad cooldown. One timer covers both optional ad spots
 * (Watch ads for coins and Game bonus) on every network.
 */
export function adCooldownMs(cfg: ArcadeConfig, s: ArcadeState, now: number): number {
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
export function bonusBlocked(cfg: ArcadeConfig, s: ArcadeState, day: string, now: number, adsOn: boolean): string | null {
  if (!cfg.enabled) return `${cfg.name} is closed right now. Please check back soon.`;
  if (!cfg.adReward.enabled || !adsOn) return "Ads for coins are turned off right now.";
  if (bonusLeft(cfg, s, day) === 0) return `You've watched all ${cfg.adReward.dailyLimit} ads for today. Come back tomorrow!`;
  const cool = adCooldownMs(cfg, s, now);
  if (cool > 0) return cooldownText(cool);
  const wait = cfg.minGapSeconds * 1000 - (now - s.bonus.last);
  if (wait > 0) return `Please wait ${Math.ceil(wait / 1000)}s before the next ad.`;
  return null;
}

export function afterBonus(s: ArcadeState, day: string, now: number): ArcadeState {
  const count = (s.bonus.day === day ? s.bonus.count : 0) + 1;
  return { ...s, bonus: { day, count, last: now, total: s.bonus.total + 1 } };
}

/** Ads the player must watch for a game this play: 0 when ads are off. */
export function adsNeeded(cfg: ArcadeConfig, game: ArcadeGameId, adsOn: boolean): number {
  return cfg.requireAd && adsOn ? cfg.games[game]?.adsPerPlay ?? 1 : 0;
}

/** Ads still to watch before the next play (ads already watched count). */
export function adsLeft(cfg: ArcadeConfig, s: ArcadeState, game: ArcadeGameId, adsOn: boolean): number {
  return Math.max(0, adsNeeded(cfg, game, adsOn) - (s.ads[game] ?? 0));
}

/** One more ad toward the next play. unconfirmed: that play's win is paid at the admin's percent. */
export function afterAd(s: ArcadeState, game: ArcadeGameId, unconfirmed = false): ArcadeState {
  const next: ArcadeState = { ...s, ads: { ...s.ads, [game]: Math.min(MAX_ADS_PER_PLAY, (s.ads[game] ?? 0) + 1) } };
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
export function playsToday(s: ArcadeState, game: ArcadeGameId, day: string): number {
  return s.day === day ? (s.plays[game] ?? 0) : 0;
}

/** Why a play isn't allowed right now, or null when it is. */
export function playBlocked(cfg: ArcadeConfig, s: ArcadeState, game: ArcadeGameId, day: string, now: number): string | null {
  if (!cfg.enabled) return `${cfg.name} is closed right now. Please check back soon.`;
  const g = cfg.games[game];
  if (!g?.enabled) return `${ARCADE_GAME_INFO[game].name} is turned off right now.`;
  if (g.dailyLimit > 0 && playsToday(s, game, day) >= g.dailyLimit + extraPlays(s, game, day)) {
    return cfg.playBonus.enabled
      ? `You've used all your plays of ${ARCADE_GAME_INFO[game].name} today. Watch a bonus ad for more plays, or come back tomorrow!`
      : `You've used all ${g.dailyLimit} plays of ${ARCADE_GAME_INFO[game].name} today. Come back tomorrow!`;
  }
  const wait = cfg.minGapSeconds * 1000 - (now - s.lastPlay);
  if (wait > 0) return `Please wait ${Math.ceil(wait / 1000)}s before playing again.`;
  return null;
}

export function afterPlay(s: ArcadeState, game: ArcadeGameId, day: string, now: number): ArcadeState {
  const plays = s.day === day ? { ...s.plays } : {};
  plays[game] = (plays[game] ?? 0) + 1;
  const ads = { ...s.ads };
  delete ads[game];
  const next: ArcadeState = { ...s, day, plays, lastPlay: now, totalPlays: s.totalPlays + 1, ads };
  const rest = (s.adsPartial ?? []).filter((g) => g !== game);
  if (rest.length) next.adsPartial = rest;
  else delete next.adsPartial;
  return next;
}

/* ---------- Challenge ---------- */

export function topPlaysToday(s: ArcadeState, day: string): number {
  return s.top.day === day ? s.top.plays : 0;
}

/** Why a Challenge isn't allowed right now, or null when it is. */
export function topBlocked(cfg: ArcadeConfig, s: ArcadeState, game: ArcadeGameId, stake: number, coins: number, day: string, now: number): string | null {
  if (!cfg.enabled) return `${cfg.name} is closed right now. Please check back soon.`;
  if (!cfg.topPrize.enabled) return "Challenge is turned off right now.";
  if (!cfg.games[game]?.enabled) return `${ARCADE_GAME_INFO[game].name} is turned off right now.`;
  if (!Number.isInteger(stake) || stake < cfg.topPrize.minStake) return `The smallest Challenge amount is ${fmtCoins(cfg.topPrize.minStake)} coins.`;
  if (stake > cfg.topPrize.maxStake) return `The biggest Challenge amount is ${fmtCoins(cfg.topPrize.maxStake)} coins.`;
  if (stake > coins) return "You don't have enough coins for that amount. Lower it or buy more coins in Wallet.";
  if (cfg.topPrize.dailyLimit > 0 && topPlaysToday(s, day) >= cfg.topPrize.dailyLimit) {
    return `You've used all ${cfg.topPrize.dailyLimit} Challenges today. Come back tomorrow!`;
  }
  const wait = cfg.minGapSeconds * 1000 - (now - s.lastPlay);
  if (wait > 0) return `Please wait ${Math.ceil(wait / 1000)}s before playing again.`;
  return null;
}

export function afterTopPlay(s: ArcadeState, day: string, now: number, stake: number, won: number): ArcadeState {
  const plays = (s.top.day === day ? s.top.plays : 0) + 1;
  return {
    ...s,
    lastPlay: now,
    totalPlays: s.totalPlays + 1,
    top: { day, plays, totalPlays: s.top.totalPlays + 1, staked: s.top.staked + stake, won: s.top.won + won },
  };
}

/** Coins a TON top-up gives. */
export function tonToArcadeCoins(ton: number, coinsPerTon: number): number {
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

/** Arcade pays coins for ads, so only a Reward block (numbers only) is kept. */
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
 * The ad blocks Arcade uses. Arcade has its own Monetag zone (registered as its own app).
 * Adsgram: the Arcade bot's own Reward block; only while Arcade runs inside the main bot
 * (no Arcade bot ID set) can it borrow the main app's block, as Adsgram ties a block to one bot.
 */
export function arcadeAdNetworks(
  app: { ads?: { enabled?: boolean; adsgramEnabled?: boolean; adsgramBlockId?: string } },
  arcade: Pick<ArcadeConfig, "adsgramBlockId" | "monetagEnabled" | "monetagZoneId" | "botId">,
): { on: boolean; adsgramBlockId: string; monetagZoneId: string } {
  const main = app.ads?.adsgramEnabled ? cleanAdsgramRewardBlock(app.ads?.adsgramBlockId) : "";
  const adsgramBlockId = arcade.adsgramBlockId || (!arcade.botId ? main : "");
  const monetagZoneId = arcade.monetagEnabled ? arcade.monetagZoneId : "";
  return { on: app.ads?.enabled !== false && !!(adsgramBlockId || monetagZoneId), adsgramBlockId, monetagZoneId };
}


/* ---------- Game bonus (extra plays for an ad) ---------- */

/** Extra plays of a game earned with bonus ads today. */
export function extraPlays(s: ArcadeState, game: ArcadeGameId, day: string): number {
  return s.extra.day === day ? s.extra.plays[game] ?? 0 : 0;
}

/** Plays left today for a game, bonus plays included (null = no daily limit). */
export function playsLeftToday(cfg: ArcadeConfig, s: ArcadeState, game: ArcadeGameId, day: string): number | null {
  const lim = cfg.games[game]?.dailyLimit ?? 0;
  if (lim <= 0) return null;
  return Math.max(0, lim + extraPlays(s, game, day) - playsToday(s, game, day));
}

/** Game bonus ads left today, or null when there's no daily limit. */
export function playBonusLeft(cfg: ArcadeConfig, s: ArcadeState, day: string): number | null {
  if (cfg.playBonus.dailyAds <= 0) return null;
  const used = s.extra.day === day ? s.extra.ads : 0;
  return Math.max(0, cfg.playBonus.dailyAds - used);
}

/** Why the player can't watch a Game bonus ad for this game, or null when they can. */
export function playBonusBlocked(cfg: ArcadeConfig, s: ArcadeState, game: ArcadeGameId, day: string, adsOn: boolean, now = Date.now()): string | null {
  if (!cfg.enabled) return `${cfg.name} is closed right now. Please check back soon.`;
  if (!cfg.playBonus.enabled || !adsOn) return "Game bonus ads are turned off right now.";
  if (!cfg.games[game]?.enabled) return `${ARCADE_GAME_INFO[game].name} is turned off right now.`;
  if ((cfg.games[game]?.dailyLimit ?? 0) <= 0) return `${ARCADE_GAME_INFO[game].name} has no daily limit, so you don't need bonus plays.`;
  if (playBonusLeft(cfg, s, day) === 0) return `You've watched all ${cfg.playBonus.dailyAds} bonus ads for today. Come back tomorrow!`;
  const cool = adCooldownMs(cfg, s, now);
  if (cool > 0) return cooldownText(cool);
  return null;
}

export function afterPlayBonus(cfg: ArcadeConfig, s: ArcadeState, game: ArcadeGameId, day: string, add = cfg.playBonus.playsPerAd, now = Date.now()): ArcadeState {
  const same = s.extra.day === day;
  const plays = same ? { ...s.extra.plays } : {};
  plays[game] = (plays[game] ?? 0) + Math.max(0, add);
  return { ...s, extra: { day, plays, ads: (same ? s.extra.ads : 0) + 1, total: s.extra.total + 1, last: now } };
}

/* ---------- Tasks ---------- */

/** Why this task can't be started right now, or null. */
export function taskStartBlocked(cfg: ArcadeConfig, s: ArcadeState, id: string): string | null {
  const t = cfg.tasks.find((x) => x.id === id);
  if (!cfg.enabled) return `${cfg.name} is closed right now. Please check back soon.`;
  if (!t || !t.enabled || !t.url) return "This task isn't available any more.";
  if (s.tasks.done.includes(id)) return "You've already done this task.";
  return null;
}

export function afterTaskStart(s: ArcadeState, id: string, now: number): ArcadeState {
  if (s.tasks.started[id]) return s;
  return { ...s, tasks: { ...s.tasks, started: { ...s.tasks.started, [id]: now } } };
}

/** Why this task can't be claimed yet (link tasks wait taskSeconds after Start), or null. */
export function taskClaimBlocked(cfg: ArcadeConfig, s: ArcadeState, id: string, now: number): string | null {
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

export function afterTaskDone(s: ArcadeState, id: string): ArcadeState {
  const started = { ...s.tasks.started };
  delete started[id];
  return { ...s, tasks: { done: [...s.tasks.done, id].slice(-500), started } };
}

/** Sponsor tasks left today, or null when there's no daily limit. */
export function sponsorLeft(cfg: ArcadeConfig, s: ArcadeState, day: string): number | null {
  if (cfg.sponsor.dailyLimit <= 0) return null;
  return Math.max(0, cfg.sponsor.dailyLimit - (s.sponsor.day === day ? s.sponsor.count : 0));
}

export function afterSponsor(s: ArcadeState, day: string): ArcadeState {
  const count = (s.sponsor.day === day ? s.sponsor.count : 0) + 1;
  return { ...s, sponsor: { day, count, total: s.sponsor.total + 1 } };
}

/** New task id for the admin editor. */
export function newTaskId(now = Date.now()): string {
  return `t${now.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}
