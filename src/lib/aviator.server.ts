// Aviator (Lucky Pilot) on the server: players, plays, ad checks and withdrawals.
// Balances only change here (or in the SQL functions in supabase/aviator.sql), never in the browser.
import { randomInt, randomBytes, createHash, createHmac } from "node:crypto";
import { playersReady, sb, readConfig, getActivePayoutChannel, getPayoutProofUrl, type AppConfig, type TgUser } from "./aviator-host.server";
import { dayKey } from "./aviator-day";
import {
  aviatorAdNetworks,
  adsLeft,
  afterAd,
  partialCoins,
  partialPlays,
  afterBonus,
  afterPlay,
  afterTopPlay,
  bonusBlocked,
  afterPlayBonus,
  playBonusBlocked,
  afterTaskStart,
  afterTaskDone,
  taskStartBlocked,
  taskClaimBlocked,
  taskChat,
  sponsorLeft,
  afterSponsor,
  topBlocked,
  topWin,
  tonToAviatorCoins,
  channelUrl,
  coinsToTon,
  maskName,
  maskHandle,
  shortWallet,
  normalizeAviator,
  parseAviatorState,
  parseAviatorRef,
  aviatorInviteLink,
  totalAviatorPlays,
  playBlocked,
  playGame,
  looksLikeTonAddress,
  crashFromHex,
  DIFFICULTY_CURVE,
  planeOf,
  fmtCoins,
  BET_GAME_IDS,
  BET_GAME_INFO,
  BALLOON_STEPS,
  CHICKEN_LANES,
  CHICKEN_LEVELS,
  LIMBO_MAX,
  LIMBO_MIN,
  MINES_TILES,
  PLINKO_RISKS,
  PLINKO_ROWS,
  TOWER_FLOORS,
  TOWER_LEVELS,
  balloonMult,
  betBlocked,
  betWin,
  chickenMult,
  crashPoint,
  minesMult,
  plinkoTable,
  kenoTable,
  KENO_DRAW,
  KENO_MAX_PICKS,
  KENO_NUMBERS,
  KENO_RISKS,
  type KenoRisk,
  publicLive,
  towerMult,
  TTT_LEVELS,
  TTT_LEVEL_NAMES,
  defaultTtt,
  tttComputerMove,
  tttResult,
  type TttLevel,
  type BetGameId,
  type ChickenLevel,
  type LiveBetGame,
  type PlinkoRisk,
  type TowerLevel,
  type AviatorPlane,
  type FlightDifficulty,
  type AviatorChoice,
  type AviatorConfig,
  type AviatorGameId,
  type AviatorResult,
  type AviatorState,
} from "./aviator";

/**
 * unconfirmed: the app waited and the ad network still hasn't confirmed this ad (or the tap was missing).
 * It then counts at the admin's percent (Admin → App settings), or not at all when that is 0.
 */
export type AviatorAdProof =
  | { provider: "none" }
  /** clicked: the app saw the player tap inside the ad (Adsgram doesn't report clicks itself). */
  | { provider: "adsgram"; clicked?: boolean; unconfirmed?: boolean }
  | { provider: "monetag"; ymid: string; unconfirmed?: boolean };

/** One paid withdrawal as everyone may see it: short name, short wallet, the transaction. */
export interface AviatorPublicPayout {
  id: string | number;
  name: string;
  coins: number;
  ton: number;
  wallet: string;
  tx_hash: string | null;
  paid_at: string | null;
  source_app?: string;
  currency_label?: string;
}

interface Row {
  tg_id: number | string;
  username: string | null;
  first_name: string | null;
  coins: number | string;
  total_won: number | string;
  total_withdrawn: number | string;
  state: unknown;
  version: number | string;
  allow_withdrawal_name_change?: boolean;
  allow_multiple_withdrawals?: boolean;
}

export interface AviatorPlayerView {
  coins: number;
  totalWon: number;
  totalWithdrawn: number;
  allowWithdrawalNameChange: boolean;
  allowMultipleWithdrawals: boolean;
  state: AviatorState;
}

export interface AviatorWithdrawal {
  id: number;
  tg_id: number;
  username: string;
  first_name: string;
  proof_name?: string | null;
  coins: number;
  ton: number;
  wallet: string;
  status: "pending" | "paying" | "paid" | "rejected";
  tx_hash: string | null;
  note: string | null;
  created_at: string;
  resolved_at: string | null;
}

const COLS = "tg_id,username,first_name,coins,total_won,total_withdrawn,state,version,allow_withdrawal_name_change,allow_multiple_withdrawals";
const NOT_READY = "The aviator isn't set up yet. The admin needs to run the aviator SQL (supabase/migrations/20261231010000_aviator.sql) in Supabase.";

/** Turns a database error into a short message a player can read. */
export function dbMessage(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  if (/42P01|42883|PGRST202|PGRST205|does not exist|Could not find the (table|function)/i.test(raw)) return NOT_READY;
  const m = raw.match(/"message"\s*:\s*"([^"]+)"/);
  return m?.[1] ?? raw;
}

async function guard<T>(fn: () => Promise<T>): Promise<T> {
  if (!playersReady()) throw new Error("The database is not connected yet. Please try again later.");
  try {
    return await fn();
  } catch (e) {
    throw new Error(dbMessage(e));
  }
}

export async function aviatorConfig(): Promise<{ app: AppConfig; aviator: AviatorConfig }> {
  const app = await readConfig();
  return { app, aviator: normalizeAviator((app as any).aviator) };
}

function view(r: Row): AviatorPlayerView {
  return {
    coins: Math.max(0, Number(r.coins) || 0),
    totalWon: Number(r.total_won) || 0,
    totalWithdrawn: Number(r.total_withdrawn) || 0,
    allowWithdrawalNameChange: r.allow_withdrawal_name_change === true,
    allowMultipleWithdrawals: r.allow_multiple_withdrawals === true,
    state: (() => {
      const st = parseAviatorState(r.state);
      // The running game's secret (mines, bombs, pop point) never goes to the player.
      return st.live ? { ...st, live: publicLive(st.live) } : st;
    })(),
  };
}

async function readRow(id: number): Promise<Row | null> {
  const rows = (await sb(`aviator_players?tg_id=eq.${id}&select=${COLS}`)) as Row[];
  return rows?.[0] ?? null;
}

async function ensureRow(u: TgUser, cfg: AviatorConfig, inviter?: number | null): Promise<Row> {
  const found = await readRow(u.id);
  if (found) return found;
  const created = (await sb("aviator_players?on_conflict=tg_id", {
    method: "POST",
    prefer: "resolution=ignore-duplicates,return=representation",
    body: {
      tg_id: u.id,
      username: u.username ?? "",
      first_name: u.first_name ?? "Player",
      coins: cfg.welcomeBonus,
      total_won: cfg.welcomeBonus,
      state: parseAviatorState(null),
    },
  })) as Row[] | null;
  // Only a brand-new player can be invited, and never by themselves.
  if (Array.isArray(created) && created[0] && inviter && inviter !== u.id && cfg.referral.enabled) {
    try {
      await sb("rpc/aviator_referral_join", { method: "POST", body: { _friend: u.id, _inviter: inviter, _bonus: cfg.referral.friendBonus } });
    } catch (e) {
      console.error("[aviator] referral join failed", e);
    }
  }
  const row = await readRow(u.id);
  if (!row) throw new Error("Could not create your player. Please try again.");
  return row;
}

/** Loads the player, creating them on first open. `startParam` is the invite link's code from Telegram's signed login. */
export async function loadAviatorPlayer(u: TgUser, cfg: AviatorConfig, startParam = ""): Promise<AviatorPlayerView> {
  return guard(async () => view(await ensureRow(u, cfg, parseAviatorRef(startParam, u.id))));
}

/* ---------- Invite friends ---------- */

/**
 * After a play: once an invited friend reaches the admin's number of plays, pays their inviter (once).
 * Returns the friend's latest row.
 */
async function rewardActiveFriend(u: TgUser, row: Row, cfg: AviatorConfig): Promise<Row> {
  const r = cfg.referral;
  const s = parseAviatorState(row.state);
  if (!r.enabled || r.activeBonus <= 0 || s.refActiveDone || totalAviatorPlays(s) < r.activePlays) return row;
  try {
    await sb("rpc/aviator_referral_active", { method: "POST", body: { _friend: u.id, _coins: r.activeBonus } });
  } catch (e) {
    console.error("[aviator] referral active reward failed", e);
    return row; // try again after the next play
  }
  try {
    return await patchState(u, row, (st) => ({ ...st, refActiveDone: true }));
  } catch {
    return row;
  }
}

/** Gives the inviter their share of a friend's paid top-up. Safe to call again: it pays once. */
async function rewardTopupReferral(memo: string, cfg: AviatorConfig): Promise<void> {
  if (!cfg.referral.enabled || cfg.referral.topupPct <= 0) return;
  try {
    await sb("rpc/aviator_referral_topup", { method: "POST", body: { _memo: memo, _pct: cfg.referral.topupPct } });
  } catch (e) {
    console.error("[aviator] referral top-up reward failed", e);
  }
}

export interface AviatorFriend {
  name: string;
  username: string;
  plays: number;
  active: boolean;
  earned: number;
  joined_at: string;
}

export interface AviatorReferralView {
  /** False until the admin runs the latest supabase/aviator.sql. */
  ready: boolean;
  link: string;
  invitedBy: boolean;
  friends: AviatorFriend[];
  count: number;
  activeCount: number;
  earned: number;
  topupEarned: number;
}

/** The player's invite link, their friends and what they earned from them. */
export async function aviatorReferrals(tgId: number, cfg: AviatorConfig): Promise<AviatorReferralView> {
  const link = aviatorInviteLink(cfg.botUsername, tgId);
  const empty: AviatorReferralView = { ready: false, link, invitedBy: false, friends: [], count: 0, activeCount: 0, earned: 0, topupEarned: 0 };
  try {
    const [friends, earnings, me] = await Promise.all([
      sb(`aviator_players?referred_by=eq.${tgId}&select=tg_id,first_name,username,state,created_at&order=created_at.desc&limit=500`) as Promise<
        Array<{ tg_id: number | string; first_name: string | null; username: string | null; state: unknown; created_at: string }>
      >,
      sb(`aviator_referral_earnings?tg_id=eq.${tgId}&kind=in.(active,topup)&select=friend,kind,coins&limit=10000`) as Promise<
        Array<{ friend: number | string; kind: string; coins: number | string }>
      >,
      sb(`aviator_players?tg_id=eq.${tgId}&select=referred_by`) as Promise<Array<{ referred_by: number | string | null }>>,
    ]);
    const byFriend = new Map<number, { earned: number; active: boolean }>();
    let earned = 0;
    let topupEarned = 0;
    for (const e of earnings ?? []) {
      const id = Number(e.friend);
      const c = Number(e.coins) || 0;
      const f = byFriend.get(id) ?? { earned: 0, active: false };
      f.earned += c;
      if (e.kind === "active") f.active = true;
      else topupEarned += c;
      earned += c;
      byFriend.set(id, f);
    }
    const list: AviatorFriend[] = (friends ?? []).map((f) => {
      const st = parseAviatorState(f.state);
      const got = byFriend.get(Number(f.tg_id));
      const plays = totalAviatorPlays(st);
      return {
        name: f.first_name || f.username || "Player",
        username: f.username || "",
        plays,
        active: !!got?.active || (cfg.referral.activeBonus <= 0 && plays >= cfg.referral.activePlays),
        earned: got?.earned ?? 0,
        joined_at: f.created_at,
      };
    });
    return {
      ready: true,
      link,
      invitedBy: me?.[0]?.referred_by != null,
      friends: list.slice(0, 100),
      count: list.length,
      activeCount: list.filter((f) => f.active).length,
      earned,
      topupEarned,
    };
  } catch {
    return empty;
  }
}

/** Referral totals for the admin, or null before the latest aviator.sql is run. */
export async function aviatorReferralStats(): Promise<{ invited: number; active: number; paid_coins: number; topup_coins: number } | null> {
  try {
    const s = (await sb("rpc/aviator_referral_stats", { method: "POST", body: {} })) as Record<string, number | string>;
    return { invited: Number(s["invited"]) || 0, active: Number(s["active"]) || 0, paid_coins: Number(s["paid_coins"]) || 0, topup_coins: Number(s["topup_coins"]) || 0 };
  } catch {
    return null;
  }
}

export async function playerWithdrawals(tgId: number): Promise<AviatorWithdrawal[]> {
  return guard(
    async () =>
      (await sb(`aviator_withdrawals?tg_id=eq.${tgId}&select=*&order=created_at.desc&limit=10`)) as AviatorWithdrawal[],
  );
}

/* ---------- Ads ---------- */

/**
 * Checks one ad: "ok" when the ad network confirmed it (and it wasn't used before),
 * "dup" when this same ad was already counted, "pending" while the confirmation is on its way.
 */
async function verifyAd(
  u: TgUser,
  aviator: AviatorConfig,
  game: AviatorGameId | "bonus",
  proof: AviatorAdProof,
  partialPct = 0,
): Promise<"ok" | "partial" | "dup" | "pending"> {
  const ads = await import("./aviator-host.server");
  // The app already waited for the network: count the ad at the admin's percent.
  const mayShare = proof.provider !== "none" && proof.unconfirmed === true && partialPct > 0;
  let result: "ok" | "partial" = "ok";
  if (proof.provider === "monetag") {
    const ymid = String(proof.ymid ?? "");
    if (!ads.YMID_RE.test(ymid)) throw new Error("Invalid ad session");
    const session = await ads.monetagSession(ymid);
    if (!session || session.owner !== u.id || session.purpose !== "aviator") throw new Error("Invalid ad session");
    // "watched" = seen, but the tap the admin asked for hasn't been confirmed (yet).
    if ((await ads.monetagStatus(ymid, u.id)) !== "ok") {
      if (!mayShare || !ads.sessionOldEnough(ymid, 5)) return "pending";
      result = "partial";
    }
    try {
      // One use per ad, so a late confirmation can't pay this ad again.
      await sb("aviator_ad_uses", { method: "POST", prefer: "return=minimal", body: { ref: `mt:${ymid}`, tg_id: u.id, game } });
    } catch (e) {
      if (/23505|duplicate/i.test(String(e))) return "dup";
      throw e;
    }
    return result;
  }
  if (proof.provider !== "adsgram") throw new Error("Watch an ad to play.");
  // Adsgram counts at once (no waiting for Adsgram's server). With "Must click inside ad" on,
  // the full value needs the tap the app saw (the player left the app to open the ad).
  if (aviator.requireAdClick && proof.clicked !== true) {
    if (partialPct <= 0) throw new Error("Tap inside the ad to count it. Please watch another one.");
    result = "partial";
  }
  await sb("aviator_ad_uses", {
    method: "POST",
    prefer: "return=minimal",
    body: { ref: `ag:${u.id}:${Date.now()}:${randomInt(1_000_000)}`, tg_id: u.id, game },
  }).catch(() => {});
  return result;
}

/** The admin's one percent for unclicked / unconfirmed ads (Admin → App settings). */
async function sharePct(app: AppConfig): Promise<number> {
  const { adPartialPercent } = await import("./aviator-host.server");
  return adPartialPercent(app.ads);
}

/** Saves a change to the player's state without losing a change made at the same moment. */
async function patchState(u: TgUser, first: Row, change: (s: AviatorState) => AviatorState): Promise<Row> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const row = attempt === 0 ? first : await readRow(u.id);
    if (!row) throw new Error("Player not found");
    const v = Number(row.version) || 0;
    const updated = (await sb(`aviator_players?tg_id=eq.${u.id}&version=eq.${v}`, {
      method: "PATCH",
      prefer: "return=representation",
      body: { state: change(parseAviatorState(row.state)), version: v + 1, updated_at: new Date().toISOString() },
    })) as Row[];
    if (Array.isArray(updated) && updated[0]) return updated[0];
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 80));
  }
  throw new Error("The server is busy. Please try again.");
}

export async function openAviatorMonetag(u: TgUser): Promise<{ ymid: string; mustClick: boolean }> {
  const ymid = `aviator_${Date.now()}_${crypto.randomUUID().replace(/-/g, "")}`;
  const { aviator } = await aviatorConfig();
  await sb("aviator_ad_sessions", { method: "POST", prefer: "return=minimal", body: { ymid, telegram_id: u.id, must_click: aviator.requireAdClick, purpose: "aviator" } });
  return { ymid, mustClick: aviator.requireAdClick };
}

/* ---------- Playing ---------- */

const rng = () => randomInt(0, 1_000_000_000) / 1_000_000_000;

export type AviatorPlayOutcome =
  | { pending: true }
  /** More ads to watch before this play; nothing was played yet. */
  | { pending: false; needMore: number; player: AviatorPlayerView }
  /** partialPct: the ad wasn't confirmed, so this win was paid at the admin's percent of fullCoins. */
  | { pending: false; needMore: 0; result: AviatorResult; player: AviatorPlayerView; partialPct?: number; fullCoins?: number };

/**
 * Counts the ad the player just watched (when one is sent), then plays once
 * enough ads are counted for this game. Ads already counted are kept if the player stops halfway.
 */
export async function playAviator(u: TgUser, game: AviatorGameId, choice: AviatorChoice, proof: AviatorAdProof | undefined): Promise<AviatorPlayOutcome> {
  return guard(async () => {
    const { app, aviator } = await aviatorConfig();
    const adsOn = aviatorAdNetworks(app, aviator).on;
    const day = dayKey();
    // Check the limits before using up the ad.
    let row = await ensureRow(u, aviator);
    const blocked = playBlocked(aviator, parseAviatorState(row.state), game, day, Date.now());
    if (blocked) throw new Error(blocked);

    const pct = await sharePct(app);
    if (proof && proof.provider !== "none" && adsLeft(aviator, parseAviatorState(row.state), game, adsOn) > 0) {
      const status = await verifyAd(u, aviator, game, proof, pct);
      if (status === "pending") return { pending: true as const };
      if (status === "ok") row = await patchState(u, row, (s) => afterAd(s, game));
      // Unconfirmed ad: it counts toward the play, and that play's win is paid at the admin's percent.
      if (status === "partial") row = await patchState(u, row, (s) => afterAd(s, game, true));
    }
    const left = adsLeft(aviator, parseAviatorState(row.state), game, adsOn);
    if (left > 0) {
      return { pending: false as const, needMore: left, player: view(row) };
    }

    const played = playGame(aviator, game, choice, rng);
    const reduced = (parseAviatorState(row.state).adsPartial ?? []).includes(game) ? pct : 0;
    const result: AviatorResult = reduced ? { ...played, coins: partialCoins(played.coins, reduced) } : played;
    for (let attempt = 0; attempt < 6; attempt++) {
      if (attempt > 0) row = (await readRow(u.id)) ?? row;
      const now = Date.now();
      const v = Number(row.version) || 0;
      const state = afterPlay(parseAviatorState(row.state), game, day, now);
      const updated = (await sb(`aviator_players?tg_id=eq.${u.id}&version=eq.${v}`, {
        method: "PATCH",
        prefer: "return=representation",
        body: {
          username: u.username ?? row.username ?? "",
          first_name: u.first_name ?? row.first_name ?? "",
          coins: (Number(row.coins) || 0) + result.coins,
          total_won: (Number(row.total_won) || 0) + result.coins,
          state,
          version: v + 1,
          updated_at: new Date(now).toISOString(),
        },
      })) as Row[];
      if (Array.isArray(updated) && updated[0]) {
        const after = await rewardActiveFriend(u, updated[0], aviator);
        return {
          pending: false as const,
          needMore: 0 as const,
          result,
          player: view(after),
          ...(reduced ? { partialPct: reduced, fullCoins: played.coins } : {}),
        };
      }
      await new Promise((r) => setTimeout(r, 40 + Math.random() * 80));
    }
    throw new Error("The server is busy. Please try again.");
  });
}

/* ---------- Top Prize ---------- */

export type AviatorTopOutcome = { result: AviatorResult; stake: number; win: number; player: AviatorPlayerView };

/**
 * Top Prize play: takes the stake from the balance and adds the win in the same save,
 * so the balance can never go below zero or be counted twice.
 */
export async function playAviatorTop(u: TgUser, game: AviatorGameId, choice: AviatorChoice, stakeRaw: number): Promise<AviatorTopOutcome> {
  return guard(async () => {
    const { aviator } = await aviatorConfig();
    const day = dayKey();
    const stake = Math.floor(Number(stakeRaw));
    let row = await ensureRow(u, aviator);
    const first = topBlocked(aviator, parseAviatorState(row.state), game, stake, Number(row.coins) || 0, day, Date.now());
    if (first) throw new Error(first);
    const free = playGame(aviator, game, choice, rng);
    const win = topWin(aviator, game, stake, free.coins);
    const result = { ...free, coins: win } as AviatorResult;
    if (result.game === "box") {
      const boxes = (free as Extract<AviatorResult, { game: "box" }>).boxes.map((c) => topWin(aviator, game, stake, c));
      (result as Extract<AviatorResult, { game: "box" }>).boxes = boxes;
    }
    if (result.game === "coin") (result as Extract<AviatorResult, { game: "coin" }>).won = (free as Extract<AviatorResult, { game: "coin" }>).won;
    for (let attempt = 0; attempt < 6; attempt++) {
      if (attempt > 0) {
        row = (await readRow(u.id)) ?? row;
        const again = topBlocked(aviator, parseAviatorState(row.state), game, stake, Number(row.coins) || 0, day, 0);
        if (again) throw new Error(again);
      }
      const now = Date.now();
      const v = Number(row.version) || 0;
      const coins = Number(row.coins) || 0;
      const updated = (await sb(`aviator_players?tg_id=eq.${u.id}&version=eq.${v}&coins=gte.${stake}`, {
        method: "PATCH",
        prefer: "return=representation",
        body: {
          username: u.username ?? row.username ?? "",
          first_name: u.first_name ?? row.first_name ?? "",
          coins: coins - stake + win,
          total_won: (Number(row.total_won) || 0) + win,
          state: afterTopPlay(parseAviatorState(row.state), day, now, stake, win),
          version: v + 1,
          updated_at: new Date(now).toISOString(),
        },
      })) as Row[];
      if (Array.isArray(updated) && updated[0]) {
        const after = await rewardActiveFriend(u, updated[0], aviator);
        return { result, stake, win, player: view(after) };
      }
      await new Promise((r) => setTimeout(r, 40 + Math.random() * 80));
    }
    throw new Error("The server is busy. Please try again.");
  });
}

/* ---------- Buying coins with TON ---------- */

export interface AviatorTopupOrder {
  memo: string;
  wallet: string;
  ton: number;
  coins: number;
  nano: number;
}

/** The wallet Aviator top-ups are paid to: the Aviator one, or the main app's deposit wallet. */
export function aviatorTopupWallet(app: AppConfig, aviator: AviatorConfig): string {
  return aviator.topup.wallet || String(app.payout?.depositWallet ?? "").trim();
}

export async function createAviatorTopup(u: TgUser, tonRaw: number): Promise<AviatorTopupOrder> {
  return guard(async () => {
    const { app, aviator } = await aviatorConfig();
    if (!aviator.enabled || !aviator.topup.enabled) throw new Error("TON top-ups are turned off right now.");
    const wallet = aviatorTopupWallet(app, aviator);
    if (!wallet) throw new Error("TON top-ups aren't open yet. The admin needs to add a TON wallet.");
    const ton = Math.round(Number(tonRaw) * 10_000) / 10_000;
    if (!Number.isFinite(ton) || ton < aviator.topup.minTon || ton > 1000) {
      throw new Error(`Enter between ${aviator.topup.minTon} and 1,000 TON.`);
    }
    const coins = tonToAviatorCoins(ton, aviator.topup.coinsPerTon);
    if (coins <= 0) throw new Error("This amount is too small.");
    await ensureRow(u, aviator);
    const memo = `AVIATOR${u.id.toString(36).toUpperCase()}${Date.now().toString(36).toUpperCase()}`;
    await sb("aviator_deposits", { method: "POST", prefer: "return=minimal", body: { memo, tg_id: u.id, ton, coins } });
    return { memo, wallet, ton, coins, nano: Math.round(ton * 1_000_000_000) };
  });
}

interface DepositRow {
  memo: string;
  tg_id: number | string;
  ton: number | string;
  coins: number | string;
  status: "pending" | "paid";
  tx_hash: string | null;
  created_at: string;
  paid_at: string | null;
}

/** Looks for the TON payment on the blockchain and adds the coins once it's there. */
export async function checkAviatorTopup(u: TgUser, memoRaw: string): Promise<{ status: "paid" | "pending"; coins: number; player: AviatorPlayerView | null }> {
  return guard(async () => {
    const memo = String(memoRaw ?? "").trim().slice(0, 60);
    const rows = (await sb(`aviator_deposits?memo=eq.${encodeURIComponent(memo)}&select=*`)) as DepositRow[];
    const order = rows?.[0];
    if (!order || Number(order.tg_id) !== u.id) throw new Error("This payment wasn't found.");
    const done = async () => {
      const row = await readRow(u.id);
      return { status: "paid" as const, coins: Number(order.coins) || 0, player: row ? view(row) : null };
    };
    const { app, aviator } = await aviatorConfig();
    if (order.status === "paid") {
      await rewardTopupReferral(order.memo, aviator);
      return done();
    }
    const wallet = aviatorTopupWallet(app, aviator);
    if (!wallet) return { status: "pending" as const, coins: 0, player: null };
    const tx = await findTonPayment(wallet, order.memo, Math.round(Number(order.ton) * 1_000_000_000), order.created_at);
    if (tx === null) return { status: "pending" as const, coins: 0, player: null };
    const credited = Number(await sb("rpc/aviator_credit_deposit", { method: "POST", body: { _memo: order.memo, _tx: tx } })) || 0;
    await rewardTopupReferral(order.memo, aviator);
    if (credited > 0) {
      await notifyAdmin(
        `💎 <b>${esc(aviator.name)} top-up paid</b>\n👤 ${esc(u.first_name || "Player")}${u.username ? ` (@${esc(u.username)})` : ""} · <code>${u.id}</code>\n${Number(order.ton)} TON added to the balance`,
      );
    }
    return done();
  });
}

/** Finds an incoming payment to `wallet` with this comment and at least this amount. Returns its hash, or null. */
async function findTonPayment(wallet: string, memo: string, nano: number, createdAt: string): Promise<string | null> {
  const apiKey = process.env["TONCENTER_API_KEY"]?.trim();
  const since = Math.floor(Date.parse(createdAt) / 1000) - 300;
  let cursor: { lt: string; hash: string } | null = null;
  for (let page = 0; page < 10; page++) {
    const url =
      `https://toncenter.com/api/v2/getTransactions?address=${encodeURIComponent(wallet)}&limit=50` +
      (cursor ? `&lt=${encodeURIComponent(cursor.lt)}&hash=${encodeURIComponent(cursor.hash)}` : "") +
      (apiKey ? `&api_key=${encodeURIComponent(apiKey)}` : "");
    let payload: any;
    try {
      const res = await fetch(url);
      payload = await res.json();
      if (!res.ok || !payload?.ok || !Array.isArray(payload.result)) return null;
    } catch {
      return null;
    }
    const list: any[] = cursor ? payload.result.slice(1) : payload.result;
    const hit = list.find((t) => String(t?.in_msg?.message ?? "").trim() === memo && Number(t?.in_msg?.value ?? 0) >= nano);
    if (hit) return String(hit?.transaction_id?.hash ?? "");
    const last = payload.result[payload.result.length - 1];
    if (!last || payload.result.length < 50 || Number(last.utime) < since) return null;
    cursor = { lt: String(last.transaction_id?.lt ?? ""), hash: String(last.transaction_id?.hash ?? "") };
    if (!cursor.lt || !cursor.hash) return null;
  }
  return null;
}

export async function playerTopups(tgId: number) {
  return guard(
    async () =>
      ((await sb(`aviator_deposits?tg_id=eq.${tgId}&status=eq.paid&select=memo,ton,coins,tx_hash,paid_at&order=paid_at.desc&limit=10`)) ?? []) as Array<
        Pick<DepositRow, "memo" | "ton" | "coins" | "tx_hash" | "paid_at">
      >,
  );
}

/* ---------- "Watch ads" button ---------- */

export type AviatorBonusOutcome = { pending: true } | { pending: false; coins: number; player: AviatorPlayerView; partialPct?: number };

/** An optional ad the player chose to watch: pays the admin's coins per ad, up to the daily limit. */
export async function watchBonusAd(u: TgUser, proof: AviatorAdProof): Promise<AviatorBonusOutcome> {
  return guard(async () => {
    const { app, aviator } = await aviatorConfig();
    const adsOn = aviatorAdNetworks(app, aviator).on;
    const day = dayKey();
    let row = await ensureRow(u, aviator);
    const now = Date.now();
    const playerState = parseAviatorState(row.state);
    const blocked = bonusBlocked(aviator, playerState, day, now, adsOn);
    if (blocked) throw new Error(blocked);
    if (proof.provider === "none") throw new Error("Watch the ad to get your reward.");
    const pct = await sharePct(app);
    const status = await verifyAd(u, aviator, "bonus", proof, pct);
    if (status === "pending") return { pending: true as const };
    if (status === "dup") throw new Error("This ad was already counted.");
    const coins = status === "partial" ? partialCoins(aviator.adReward.coins, pct) : aviator.adReward.coins;
    const extra = status === "partial" ? { partialPct: pct } : {};
    for (let attempt = 0; attempt < 6; attempt++) {
      if (attempt > 0) row = (await readRow(u.id)) ?? row;
      const now = Date.now();
      const v = Number(row.version) || 0;
      const updated = (await sb(`aviator_players?tg_id=eq.${u.id}&version=eq.${v}`, {
        method: "PATCH",
        prefer: "return=representation",
        body: {
          username: u.username ?? row.username ?? "",
          first_name: u.first_name ?? row.first_name ?? "",
          coins: (Number(row.coins) || 0) + coins,
          total_won: (Number(row.total_won) || 0) + coins,
          state: afterBonus(parseAviatorState(row.state), day, now),
          version: v + 1,
          updated_at: new Date(now).toISOString(),
        },
      })) as Row[];
      if (Array.isArray(updated) && updated[0]) return { pending: false as const, coins, player: view(updated[0]), ...extra };
      await new Promise((r) => setTimeout(r, 40 + Math.random() * 80));
    }
    throw new Error("The server is busy. Please try again.");
  });
}

/**
 * Adds coins and changes the state in one safe step. `step` sees the newest state each try,
 * and returns null to stop (e.g. the reward was already paid by a tap a moment ago).
 */
async function creditCoins(u: TgUser, first: Row, step: (s: AviatorState) => { coins: number; state: AviatorState } | null): Promise<Row | null> {
  let row = first;
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt > 0) row = (await readRow(u.id)) ?? row;
    const next = step(parseAviatorState(row.state));
    if (!next) return null;
    const v = Number(row.version) || 0;
    const updated = (await sb(`aviator_players?tg_id=eq.${u.id}&version=eq.${v}`, {
      method: "PATCH",
      prefer: "return=representation",
      body: {
        username: u.username ?? row.username ?? "",
        first_name: u.first_name ?? row.first_name ?? "",
        coins: (Number(row.coins) || 0) + next.coins,
        total_won: (Number(row.total_won) || 0) + next.coins,
        state: next.state,
        version: v + 1,
        updated_at: new Date().toISOString(),
      },
    })) as Row[];
    if (Array.isArray(updated) && updated[0]) return updated[0];
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 80));
  }
  throw new Error("The server is busy. Please try again.");
}

export type AviatorPlayBonusOutcome = { pending: true } | { pending: false; plays: number; game: AviatorGameId; player: AviatorPlayerView; partialPct?: number };

/** Game bonus: one optional ad gives extra plays of the game the player is on. */
export async function watchPlayBonus(u: TgUser, game: AviatorGameId, proof: AviatorAdProof): Promise<AviatorPlayBonusOutcome> {
  return guard(async () => {
    const { app, aviator } = await aviatorConfig();
    const adsOn = aviatorAdNetworks(app, aviator).on;
    const day = dayKey();
    const row = await ensureRow(u, aviator);
    const blocked = playBonusBlocked(aviator, parseAviatorState(row.state), game, day, adsOn, Date.now());
    if (blocked) throw new Error(blocked);
    if (proof.provider === "none") throw new Error("Watch the ad to get your extra plays.");
    const pct = await sharePct(app);
    const status = await verifyAd(u, aviator, "bonus", proof, pct);
    if (status === "pending") return { pending: true as const };
    if (status === "dup") throw new Error("This ad was already counted.");
    // Unconfirmed ad: the admin's percent of the extra plays, at least one.
    const plays = status === "partial" ? partialPlays(aviator.playBonus.playsPerAd, pct) : aviator.playBonus.playsPerAd;
    const after = await patchState(u, row, (s) => afterPlayBonus(aviator, s, game, day, plays));
    return { pending: false as const, plays, game, player: view(after), ...(status === "partial" ? { partialPct: pct } : {}) };
  });
}

/* ---------- Tasks ---------- */

export async function startAviatorTask(u: TgUser, id: string): Promise<{ url: string; player: AviatorPlayerView }> {
  return guard(async () => {
    const { aviator } = await aviatorConfig();
    const row = await ensureRow(u, aviator);
    const blocked = taskStartBlocked(aviator, parseAviatorState(row.state), id);
    if (blocked) throw new Error(blocked);
    const after = await patchState(u, row, (s) => afterTaskStart(s, id, Date.now()));
    return { url: aviator.tasks.find((t) => t.id === id)!.url, player: view(after) };
  });
}

/** Asks Telegram whether the player is in the channel. */
async function inChannel(aviator: AviatorConfig, chat: string, tgId: number): Promise<boolean> {
  const ok = (status?: string) => ["creator", "administrator", "member", "restricted"].includes(String(status));
  const token = process.env["AVIATOR_BOT_TOKEN"]?.trim();
  if (token) {
    const r = await fetch(`https://api.telegram.org/bot${token}/getChatMember`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chat, user_id: tgId }),
    });
    const j = (await r.json().catch(() => null)) as { ok?: boolean; result?: { status?: string; is_member?: boolean }; description?: string } | null;
    if (!j?.ok) {
      console.error("Aviator task channel check failed:", chat, j?.description);
      throw new Error("We couldn't check this channel right now. Please tell the admin (the Aviator bot must be an admin in the channel).");
    }
    return ok(j.result?.status) && j.result?.is_member !== false;
  }
  if (aviator.botId) throw new Error("We couldn't check this channel right now. Please tell the admin (AVIATOR_BOT_TOKEN is missing).");
  const { telegramCall } = await import("./aviator-host.server");
  try {
    const r = await telegramCall("getChatMember", { chat_id: chat, user_id: tgId });
    const j = (await r.json().catch(() => null)) as { ok?: boolean; result?: { status?: string; is_member?: boolean }; description?: string } | null;
    if (!j?.ok) throw new Error(j?.description || "check failed");
    return ok(j.result?.status) && j.result?.is_member !== false;
  } catch (e) {
    console.error("Aviator task channel check failed:", chat, e);
    throw new Error("We couldn't check this channel right now. Please tell the admin (the bot must be an admin in the channel).");
  }
}

export async function claimAviatorTask(u: TgUser, id: string): Promise<{ coins: number; player: AviatorPlayerView }> {
  return guard(async () => {
    const { aviator } = await aviatorConfig();
    const row = await ensureRow(u, aviator);
    const blocked = taskClaimBlocked(aviator, parseAviatorState(row.state), id, Date.now());
    if (blocked) throw new Error(blocked);
    const task = aviator.tasks.find((t) => t.id === id)!;
    if (task.kind === "channel") {
      const chat = taskChat(task);
      if (!chat) throw new Error("This task's channel isn't set up right. Please tell the admin.");
      if (!(await inChannel(aviator, chat, u.id))) throw new Error("You haven't joined yet. Join the channel, then tap Claim again.");
    }
    // Checked again on the newest state, so a double tap can't pay twice.
    const after = await creditCoins(u, row, (st) => (st.tasks.done.includes(id) ? null : { coins: task.coins, state: afterTaskDone(st, id) }));
    if (!after) throw new Error("You've already done this task.");
    return { coins: task.coins, player: view(after) };
  });
}

/**
 * Sponsor (Adsgram Task) done. Once Adsgram confirmations are on (ADSGRAM_REWARD_SECRET), it pays
 * only against Adsgram's server confirmation (Reward URL with &for=aviator_task); pending until then.
 */
export async function claimAviatorSponsor(u: TgUser): Promise<{ pending: boolean; coins: number; player: AviatorPlayerView | null }> {
  return guard(async () => {
    const { app, aviator } = await aviatorConfig();
    if (!aviator.enabled || !aviator.sponsor.enabled || !aviator.sponsor.blockId || app.ads?.enabled === false) {
      throw new Error("Sponsor tasks are turned off right now.");
    }
    const day = dayKey();
    const row = await ensureRow(u, aviator);
    const st = parseAviatorState(row.state);
    if (sponsorLeft(aviator, st, day) === 0) throw new Error(`You've done all ${aviator.sponsor.dailyLimit} sponsor tasks for today. Come back tomorrow!`);
    const ads = await import("./aviator-host.server");
    if (ads.adsgramVerified() && !(await ads.useAdsgramTask(u.id, "aviator_task", "aviator_sponsor"))) {
      return { pending: true, coins: 0, player: null };
    }
    const after = await creditCoins(u, row, (st) =>
      sponsorLeft(aviator, st, day) === 0 ? null : { coins: aviator.sponsor.coins, state: afterSponsor(st, day) },
    );
    if (!after) throw new Error(`You've done all ${aviator.sponsor.dailyLimit} sponsor tasks for today. Come back tomorrow!`);
    return { pending: false, coins: aviator.sponsor.coins, player: view(after) };
  });
}

export interface AviatorTaskStat {
  id: string;
  done: number;
  recent: { tg_id: number; name: string }[];
}

/** For the admin: how many players finished each task, and who. */
export async function adminAviatorTaskStats(): Promise<AviatorTaskStat[]> {
  return guard(async () => {
    const { aviator } = await aviatorConfig();
    const out: AviatorTaskStat[] = [];
    for (const t of aviator.tasks) {
      const filter = encodeURIComponent(JSON.stringify([t.id]));
      const rows = (await sb(`aviator_players?state->tasks->done=cs.${filter}&select=tg_id,username,first_name&order=updated_at.desc&limit=1000`).catch(() => [])) as Row[];
      out.push({
        id: t.id,
        done: rows.length,
        recent: rows.slice(0, 30).map((r) => ({ tg_id: Number(r.tg_id), name: r.first_name || (r.username ? `@${r.username}` : String(r.tg_id)) })),
      });
    }
    return out;
  });
}

/* ---------- Payout proofs ---------- */

/** Recent paid TON withdrawals from TapStar Aviator and the main TapStar app. */
export async function publicAviatorPayouts(limit = 500, _app?: AppConfig): Promise<AviatorPublicPayout[]> {
  // Only this app's own paid withdrawals: players never see other apps' payouts here.
  const rows = ((await sb(
    `aviator_withdrawals?status=eq.paid&select=id,first_name,username,proof_name,coins,ton,wallet,tx_hash,resolved_at&order=resolved_at.desc.nullslast&limit=${limit}`,
  )) ?? []) as AviatorWithdrawal[];
  return rows.map((w) => ({
    id: Number(w.id),
    name: maskName(w.proof_name || w.first_name || w.username || ""),
    coins: Number(w.coins) || 0,
    ton: Number(w.ton) || 0,
    wallet: shortWallet(w.wallet),
    tx_hash: w.tx_hash || null,
    paid_at: w.resolved_at,
  }));
}

/** One line of the moving withdrawals ticker: a real withdrawal request. */
export interface AviatorTickerItem {
  id: number | string;
  name: string;
  coins: number;
  ton: number;
  status: "paid";
  sortAt?: string | null;
}

/** Only completed payments appear in the Aviator moving payout reveal. */
export async function aviatorWithdrawTicker(limit = 500): Promise<AviatorTickerItem[]> {
  const rows = (await sb(
    `aviator_withdrawals?status=eq.paid&created_at=gte.2026-12-29T00:00:00Z&select=id,username,first_name,proof_name,coins,ton,created_at&order=created_at.desc&limit=${limit}`,
  )) as Array<{ id: number | string; username?: string | null; first_name?: string | null; proof_name?: string | null; coins: number | string; ton: number | string; created_at?: string | null }>;
  const regular: AviatorTickerItem[] = (rows ?? []).map((w) => ({
    id: Number(w.id),
    name: w.proof_name ? maskName(w.proof_name) : maskHandle(w.username, w.first_name),
    coins: Number(w.coins) || 0,
    ton: Number(w.ton) || 0,
    status: "paid",
    sortAt: w.created_at,
  }));

  // Include admin-generated Aviator withdrawal offers only after an admin marks them paid.
  let adminPaid: AviatorTickerItem[] = [];
  try {
    const offers = (await sb(
      `admin_withdrawal_offers?status=eq.paid&app_scope=in.(aviator,all)&select=id,display_username,amount,currency,paid_at&order=paid_at.desc&limit=${limit}`,
    )) as Array<{ id: string; display_username: string; amount: number | string; currency: string; paid_at?: string | null }>;
    adminPaid = (offers ?? []).map((o) => ({
      id: `admin-${o.id}`,
      name: maskName(o.display_username),
      coins: 0,
      ton: o.currency === "TON" ? Number(o.amount) || 0 : 0,
      status: "paid",
      sortAt: o.paid_at,
    }));
  } catch {
    adminPaid = [];
  }

  return [...regular, ...adminPaid]
    .sort((a, b) => {
      const ad = String(a.sortAt ?? "");
      const bd = String(b.sortAt ?? "");
      return bd.localeCompare(ad);
    })
    .slice(0, limit);
}

/** The channel Aviator proofs go to: the Aviator one, or the main app's payout channel. */
export function aviatorProofChannel(app: AppConfig, aviator: AviatorConfig): string {
  return aviator.proofs.channel || getActivePayoutChannel(app.payout);
}

export function aviatorProofUrl(app: AppConfig, aviator: AviatorConfig): string {
  return channelUrl(aviator.proofs.channel) || getPayoutProofUrl(app.payout);
}

/** Posts a paid withdrawal to the proof channel: from the Aviator bot when it can, else the main bot. */
async function postProof(w: AviatorWithdrawal, tx: string, post?: boolean) {
  try {
    const { app, aviator } = await aviatorConfig();
    // The admin's choice for this payment wins; otherwise the Aviator setting decides.
    if (!(typeof post === "boolean" ? post : aviator.proofs.postToChannel)) return;
    const chat = aviatorProofChannel(app, aviator);
    if (!chat) return;
    const text =
      `🎰 <b>${esc(aviator.name.toUpperCase())} PAYOUT CONFIRMED</b> ✅\n\n` +
      `👤 <b>Player:</b> ${esc(maskName(w.proof_name || w.first_name || w.username || ""))}\n` +
      `💎 <b>Amount:</b> ${Number(w.ton)} TON\n` +
      `📬 <b>Wallet:</b> <code>${esc(shortWallet(w.wallet))}</code>\n` +
      (tx ? `🔍 <a href="https://tonviewer.com/transaction/${esc(tx)}">View on Tonviewer</a>\n` : "") +
      (aviator.botUsername ? `\n🎮 Play & win: @${esc(aviator.botUsername)}` : "");
    const body = { chat_id: chat, parse_mode: "HTML", text, disable_web_page_preview: true };
    const token = process.env["AVIATOR_BOT_TOKEN"]?.trim();
    if (token) {
      const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).catch(() => null);
      if (r?.ok) return;
    }
    const { telegramCall } = await import("./aviator-host.server");
    await telegramCall("sendMessage", body);
  } catch (e) {
    console.error("Aviator payout proof post failed:", e);
  }
}

/* ---------- Withdrawals ---------- */

export async function requestAviatorWithdrawal(u: TgUser, coinsRaw: number, walletRaw: string, displayNameRaw = "") {
  return guard(async () => {
    const { aviator } = await aviatorConfig();
    if (!aviator.enabled || !aviator.withdrawEnabled) throw new Error("Withdrawals are paused right now. Please try again later.");
    const coins = Math.floor(Number(coinsRaw));
    if (!Number.isFinite(coins) || coins < aviator.minWithdrawCoins) {
      throw new Error(`The minimum withdrawal is ${fmtCoins(aviator.minWithdrawCoins)} TON.`);
    }
    const wallet = String(walletRaw ?? "").trim();
    if (!looksLikeTonAddress(wallet)) throw new Error("That doesn't look like a TON wallet address. Please check it.");
    const ton = coinsToTon(coins, aviator.coinsPerTon);
    if (ton <= 0) throw new Error("This amount is too small to send.");
    const playerRow = await ensureRow(u, aviator);
    const displayName = playerRow.allow_withdrawal_name_change ? String(displayNameRaw ?? "").trim().replace(/[<>]/g, "").slice(0, 60) : "";
    await sb("rpc/aviator_request_withdrawal", { method: "POST", body: { _tg: u.id, _coins: coins, _ton: ton, _wallet: wallet, _display_name: displayName } });
    await notifyAdmin(
      `🎰 <b>New ${aviator.name} withdrawal</b>\n👤 ${esc(u.first_name || "Player")}${u.username ? ` (@${esc(u.username)})` : ""} · <code>${u.id}</code>\n💎 <b>${ton} TON</b>\n📬 <code>${esc(wallet)}</code>\n\nApprove it in Admin → Aviator.`,
    );
    const row = await readRow(u.id);
    return { player: row ? view(row) : null, ton };
  });
}

const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]!);

async function notifyAdmin(text: string) {
  try {
    const { notifyAdmins } = await import("./aviator-host.server");
    await notifyAdmins(text);
  } catch (e) {
    console.error("Aviator admin notice failed:", e);
  }
}

/** Message the player from the Aviator bot, when AVIATOR_BOT_TOKEN is set. */
async function notifyPlayer(tgId: number, text: string) {
  const token = process.env["AVIATOR_BOT_TOKEN"]?.trim();
  if (!token) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: tgId, parse_mode: "HTML", text, disable_web_page_preview: true }),
    });
  } catch (e) {
    console.error("Aviator player notice failed:", e);
  }
}

/* ---------- Admin ---------- */

export async function adminAviatorOverview(status: "waiting" | "paid" | "rejected" | "all") {
  return guard(async () => {
    const filter =
      status === "waiting" ? "status=in.(pending,paying)&" : status === "paid" ? "status=eq.paid&" : status === "rejected" ? "status=eq.rejected&" : "";
    const list = (await sb(`aviator_withdrawals?${filter}select=*&order=created_at.desc&limit=200`)) as AviatorWithdrawal[];
    const stats = (await sb("rpc/aviator_stats", { method: "POST", body: {} })) as Record<string, number>;
    const { tonReady } = await import("./aviator-host.server");
    let deposits: Array<DepositRow & { first_name?: string; username?: string }> = [];
    try {
      deposits = ((await sb(`aviator_deposits?status=eq.paid&select=*&order=paid_at.desc&limit=50`)) ?? []) as DepositRow[];
      const ids = [...new Set(deposits.map((d) => Number(d.tg_id)))];
      if (ids.length) {
        const names = (await sb(`aviator_players?tg_id=in.(${ids.join(",")})&select=tg_id,first_name,username`)) as Array<{ tg_id: number; first_name: string; username: string }>;
        const m = new Map((names ?? []).map((n) => [Number(n.tg_id), n]));
        deposits = deposits.map((d) => ({ ...d, first_name: m.get(Number(d.tg_id))?.first_name ?? "", username: m.get(Number(d.tg_id))?.username ?? "" }));
      }
    } catch {
      deposits = [];
    }
    const referrals = await aviatorReferralStats();
    return { list, stats, hotWallet: tonReady(), deposits, referrals };
  });
}

async function readWithdrawal(id: number): Promise<AviatorWithdrawal> {
  const rows = (await sb(`aviator_withdrawals?id=eq.${id}&select=*`)) as AviatorWithdrawal[];
  if (!rows?.[0]) throw new Error("Withdrawal not found");
  return rows[0];
}

async function markPaid(w: AviatorWithdrawal, from: "pending" | "paying", tx: string, note = "", post?: boolean) {
  const updated = (await sb(`aviator_withdrawals?id=eq.${w.id}&status=eq.${from}`, {
    method: "PATCH",
    prefer: "return=representation",
    body: { status: "paid", tx_hash: tx || null, note: note || w.note || null, resolved_at: new Date().toISOString() },
  })) as AviatorWithdrawal[];
  if (!Array.isArray(updated) || !updated[0]) throw new Error("This withdrawal was already handled. Refresh the list.");
  await postProof(w, tx, post);
  const { aviator } = await aviatorConfig();
  await notifyPlayer(
    w.tg_id,
    `🎉 <b>Your ${esc(aviator.name)} withdrawal was paid!</b>\n💎 ${w.ton} TON was sent to <code>${esc(w.wallet)}</code>` +
      (tx ? `\n🔍 <a href="https://tonviewer.com/transaction/${esc(tx)}">View on Tonviewer</a>` : ""),
  );
  return updated[0];
}

/** Admin approves: pay now from the server wallet, or mark it paid after sending it yourself. */
export async function adminApproveAviatorWithdrawal(id: number, mode: "auto" | "manual", txHash: string, post?: boolean) {
  return guard(async () => {
    const w = await readWithdrawal(id);
    if (w.status !== "pending") throw new Error("This withdrawal was already handled. Refresh the list.");
    if (mode === "manual") return markPaid(w, "pending", String(txHash ?? "").trim().slice(0, 200), "", post);

    const { tonReady, sendTon } = await import("./aviator-host.server");
    if (!tonReady()) throw new Error("There's no server wallet. Send it yourself and use Mark paid.");
    // Lock it first so it can never be paid twice.
    const locked = (await sb(`aviator_withdrawals?id=eq.${id}&status=eq.pending`, {
      method: "PATCH",
      prefer: "return=representation",
      body: { status: "paying" },
    })) as AviatorWithdrawal[];
    if (!Array.isArray(locked) || !locked[0]) throw new Error("This withdrawal was already handled. Refresh the list.");
    try {
      const { aviator } = await aviatorConfig();
      const tx = await sendTon(w.wallet, Number(w.ton), `${aviator.name} payout`);
      return markPaid(w, "paying", tx, "", post);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/TON sent/i.test(msg)) {
        // The TON left the wallet; never put it back to waiting.
        return markPaid(w, "paying", "", "Sent, confirmation timed out. Check the server wallet on tonviewer.com.", post);
      }
      await sb(`aviator_withdrawals?id=eq.${id}&status=eq.paying`, { method: "PATCH", body: { status: "pending" } });
      throw new Error(`Payment failed, nothing was sent: ${msg}`);
    }
  });
}

export async function adminRejectAviatorWithdrawal(id: number, note: string) {
  return guard(async () => {
    const w = await readWithdrawal(id);
    const ok = await sb("rpc/aviator_reject_withdrawal", { method: "POST", body: { _id: id, _note: String(note ?? "") } });
    if (ok !== true) throw new Error("This withdrawal was already handled. Refresh the list.");
    const { aviator } = await aviatorConfig();
    await notifyPlayer(
      w.tg_id,
      `ℹ️ Your ${esc(aviator.name)} withdrawal of ${w.ton} TON was not approved, and the ${fmtCoins(Number(w.coins))} TON is back in your balance.` +
        (note ? `\nReason: ${esc(String(note))}` : ""),
    );
    return { ok: true };
  });
}

/* ---------- Admin: players ---------- */

export type AviatorPlayerSort = "newest" | "oldest" | "active" | "coins" | "name";

export interface AviatorAdminPlayer {
  tg_id: number;
  name: string;
  username: string;
  coins: number;
  totalWon: number;
  totalWithdrawn: number;
  allowWithdrawalNameChange: boolean;
  allowMultipleWithdrawals: boolean;
  joined: string;
  lastSeen: string;
  playsToday: number;
  totalPlays: number;
  adsToday: number;
  /** Ads watched toward a play that hasn't happened yet. */
  adsInProgress: number;
  bonusToday: number;
  /** Top Prize, all time. */
  topPlays: number;
  topStaked: number;
  topWon: number;
}

const SORTS: Record<AviatorPlayerSort, string> = {
  newest: "created_at.desc",
  oldest: "created_at.asc",
  active: "updated_at.desc",
  coins: "coins.desc",
  name: "first_name.asc",
};

function toAdminPlayer(r: Row & { created_at?: string; updated_at?: string }, day: string, adsToday: number): AviatorAdminPlayer {
  const st = parseAviatorState(r.state);
  const playsToday = st.day === day ? Object.values(st.plays).reduce((t, n) => t + (n ?? 0), 0) : 0;
  return {
    tg_id: Number(r.tg_id),
    name: r.first_name || r.username || `Player ${r.tg_id}`,
    username: r.username || "",
    allowWithdrawalNameChange: r.allow_withdrawal_name_change === true,
    allowMultipleWithdrawals: r.allow_multiple_withdrawals === true,
    coins: Number(r.coins) || 0,
    totalWon: Number(r.total_won) || 0,
    totalWithdrawn: Number(r.total_withdrawn) || 0,
    joined: r.created_at ?? "",
    lastSeen: r.updated_at ?? "",
    playsToday,
    totalPlays: st.totalPlays,
    adsToday,
    adsInProgress: Object.values(st.ads).reduce((t, n) => t + (n ?? 0), 0),
    bonusToday: st.bonus.day === day ? st.bonus.count : 0,
    topPlays: st.top.totalPlays,
    topStaked: st.top.staked,
    topWon: st.top.won,
  };
}

/** Everyone who opened TapStar Aviator, sorted how the admin chose, with today's plays and ads. */
export async function adminAviatorPlayers(sort: AviatorPlayerSort, query: string, limit = 100) {
  return guard(async () => {
    const order = SORTS[sort] ?? SORTS.newest;
    const q = String(query ?? "").trim();
    let filter = "";
    if (/^\d{3,15}$/.test(q)) filter = `tg_id=eq.${q}&`;
    else {
      const clean = q.replace(/[^\p{L}\p{N}_ ]/gu, "").slice(0, 40);
      if (clean) filter = `or=(first_name.ilike.*${encodeURIComponent(clean)}*,username.ilike.*${encodeURIComponent(clean)}*)&`;
    }
    const rows = (await sb(`aviator_players?${filter}select=${COLS},created_at,updated_at&order=${order}&limit=${limit}`)) as Array<
      Row & { created_at: string; updated_at: string }
    >;
    const ids = (rows ?? []).map((r) => Number(r.tg_id)).filter((n) => n > 0);
    const counts = new Map<number, number>();
    if (ids.length) {
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const uses = (await sb(`aviator_ad_uses?tg_id=in.(${ids.join(",")})&created_at=gte.${encodeURIComponent(since)}&select=tg_id&limit=20000`)) as Array<{
        tg_id: number | string;
      }>;
      for (const u of uses ?? []) counts.set(Number(u.tg_id), (counts.get(Number(u.tg_id)) ?? 0) + 1);
    }
    const day = dayKey();
    return (rows ?? []).map((r) => toAdminPlayer(r, day, counts.get(Number(r.tg_id)) ?? 0));
  });
}

/** One player in detail: balance, plays per game, every ad they watched lately and their withdrawals. */
export async function adminAviatorPlayerDetail(tgId: number) {
  return guard(async () => {
    const id = Math.trunc(Number(tgId));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid player ID");
    const rows = (await sb(`aviator_players?tg_id=eq.${id}&select=${COLS},created_at,updated_at`)) as Array<Row & { created_at: string; updated_at: string }>;
    const r = rows?.[0];
    if (!r) throw new Error(`Player ${id} hasn't opened TapStar Aviator yet.`);
    const ads = ((await sb(`aviator_ad_uses?tg_id=eq.${id}&select=game,created_at&order=created_at.desc&limit=2000`)) ?? []) as Array<{
      game: string;
      created_at: string;
    }>;
    const since = Date.now() - 24 * 3600 * 1000;
    const byGame: Record<string, { total: number; today: number }> = {};
    let today = 0;
    for (const a of ads) {
      const g = a.game || "other";
      byGame[g] ??= { total: 0, today: 0 };
      byGame[g].total++;
      if (Date.parse(a.created_at) >= since) {
        byGame[g].today++;
        today++;
      }
    }
    const withdrawals = (await sb(`aviator_withdrawals?tg_id=eq.${id}&select=*&order=created_at.desc&limit=20`)) as AviatorWithdrawal[];
    const day = dayKey();
    const st = parseAviatorState(r.state);
    return {
      player: toAdminPlayer(r, day, today),
      state: st,
      playsTodayByGame: st.day === day ? st.plays : {},
      ads: { total: ads.length, today, byGame, capped: ads.length >= 2000, recent: ads.slice(0, 15) },
      withdrawals: withdrawals ?? [],
    };
  });
}

/** Admin controls whether a player may choose the display name on their withdrawal proof. */
export async function adminSetAviatorNamePermission(tgId: number, enabled: boolean) {
  return guard(async () => {
    const id = Math.trunc(Number(tgId));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid player ID");
    const rows = await sb(`aviator_players?tg_id=eq.${id}`, {
      method: "PATCH", prefer: "return=representation",
      body: { allow_withdrawal_name_change: enabled === true },
    }) as Array<{ tg_id: number; allow_withdrawal_name_change: boolean }>;
    if (!rows?.[0]) throw new Error("Player not found");
    return { tg_id: id, enabled: rows[0].allow_withdrawal_name_change === true };
  });
}

/** Admin controls whether a player may have multiple pending Aviator withdrawals. */
export async function adminSetAviatorMultiWithdrawalPermission(tgId: number, enabled: boolean) {
  return guard(async () => {
    const id = Math.trunc(Number(tgId));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid player ID");
    const rows = await sb(`aviator_players?tg_id=eq.${id}`, {
      method: "PATCH", prefer: "return=representation",
      body: { allow_multiple_withdrawals: enabled === true },
    }) as Array<{ tg_id: number; allow_multiple_withdrawals: boolean }>;
    if (!rows?.[0]) throw new Error("Player not found");
    return { tg_id: id, enabled: rows[0].allow_multiple_withdrawals === true };
  });
}

/** Admin: add or remove coins for one player. */
export async function adminAdjustAviatorCoins(tgId: number, delta: number) {
  return guard(async () => {
    const id = Math.trunc(Number(tgId));
    const d = Math.trunc(Number(delta));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid player ID");
    if (!Number.isFinite(d) || d === 0) throw new Error("Enter a TON amount");
    for (let attempt = 0; attempt < 6; attempt++) {
      const row = await readRow(id);
      if (!row) throw new Error(`Player ${id} hasn't opened TapStar Aviator yet.`);
      const v = Number(row.version) || 0;
      const coins = Math.max(0, (Number(row.coins) || 0) + d);
      const updated = (await sb(`aviator_players?tg_id=eq.${id}&version=eq.${v}`, {
        method: "PATCH",
        prefer: "return=representation",
        body: { coins, version: v + 1, updated_at: new Date().toISOString() },
      })) as Row[];
      if (Array.isArray(updated) && updated[0]) return { coins, name: row.first_name || row.username || `Player ${id}` };
    }
    throw new Error("The server is busy. Please try again.");
  });
}

/* ---------- Admin: TapStar players and withdrawals for players ---------- */

export interface TurtlePlayerPick {
  tg_id: number;
  name: string;
  username: string;
  /** Already has a TapStar Aviator account. */
  inAviator: boolean;
  aviatorCoins: number;
}

/** Search the main TapStar players, showing who already plays TapStar Aviator. */
export async function adminFindTurtlePlayers(query: string) {
  return guard(async () => {
    const q = String(query ?? "").trim().replace(/^@/, "");
    let filter = "";
    if (/^-?\d{1,15}$/.test(q)) filter = `telegram_id=eq.${q}&`;
    else {
      const clean = q.replace(/[^\p{L}\p{N}_ ]/gu, "").slice(0, 40);
      if (clean) filter = `or=(first_name.ilike.*${encodeURIComponent(clean)}*,username.ilike.*${encodeURIComponent(clean)}*)&`;
    }
    const rows = ((await sb(`profiles?${filter}select=tg_id:telegram_id,username,first_name&order=updated_at.desc.nullslast&limit=30`)) ?? []) as Array<{
      tg_id: number | string;
      username?: string | null;
      first_name?: string | null;
    }>;
    const ids = rows.map((r) => Number(r.tg_id)).filter((n) => Number.isSafeInteger(n) && n !== 0);
    const inAviator = new Map<number, number>();
    if (ids.length) {
      const aviatorRows = ((await sb(`aviator_players?tg_id=in.(${ids.join(",")})&select=tg_id,coins`)) ?? []) as Array<{ tg_id: number; coins: number }>;
      for (const r of aviatorRows) inAviator.set(Number(r.tg_id), Number(r.coins) || 0);
    }
    return rows.map<TurtlePlayerPick>((r) => ({
      tg_id: Number(r.tg_id),
      name: r.first_name || r.username || `Player ${r.tg_id}`,
      username: r.username || "",
      inAviator: inAviator.has(Number(r.tg_id)),
      aviatorCoins: inAviator.get(Number(r.tg_id)) ?? 0,
    }));
  });
}

/** Give a TapStar player a TapStar Aviator account, the same as opening Aviator would (welcome bonus included). */
export async function adminAddTurtlePlayerToAviator(tgId: number) {
  return guard(async () => {
    const id = Math.trunc(Number(tgId));
    if (!Number.isSafeInteger(id) || id === 0) throw new Error("Invalid player ID");
    const existing = await readRow(id);
    if (existing) return { added: false, name: existing.first_name || existing.username || `Player ${id}`, coins: Number(existing.coins) || 0 };
    const rows = ((await sb(`profiles?telegram_id=eq.${id}&select=username,first_name`)) ?? []) as Array<{ username?: string | null; first_name?: string | null }>;
    const p = rows[0];
    if (!p) throw new Error(`No TapStar player with ID ${id}.`);
    const { aviator } = await aviatorConfig();
    const row = await ensureRow({ id, username: p.username ?? "", first_name: p.first_name ?? "Player" } as TgUser, aviator);
    return { added: true, name: row.first_name || row.username || `Player ${id}`, coins: Number(row.coins) || 0 };
  });
}

/** The wallet a player used last, from Aviator or the main app, to fill in for the admin. */
export async function adminLastWallet(tgId: number) {
  return guard(async () => {
    const id = Math.trunc(Number(tgId));
    if (!Number.isSafeInteger(id) || id === 0) throw new Error("Invalid player ID");
    const row = await readRow(id);
    const [aviatorW, turtleW] = await Promise.allSettled([
      sb(`aviator_withdrawals?tg_id=eq.${id}&select=wallet&order=created_at.desc&limit=1`) as Promise<Array<{ wallet: string }>>,
      sb(`profiles?telegram_id=eq.${id}&select=address:ton_wallet`) as Promise<Array<{ address: string | null }>>,
    ]);
    const wallet =
      (aviatorW.status === "fulfilled" && aviatorW.value?.[0]?.wallet) || (turtleW.status === "fulfilled" && turtleW.value?.[0]?.address) || "";
    return {
      inAviator: !!row,
      name: row ? row.first_name || row.username || `Player ${id}` : "",
      coins: row ? Number(row.coins) || 0 : 0,
      wallet,
    };
  });
}

/** Admin requests a withdrawal for a player: the coins come off their balance and it waits for approval like any other. */
export async function adminRequestAviatorWithdrawalFor(tgId: number, coinsRaw: number, walletRaw: string) {
  return guard(async () => {
    const id = Math.trunc(Number(tgId));
    if (!Number.isSafeInteger(id) || id === 0) throw new Error("Invalid player ID");
    const { aviator } = await aviatorConfig();
    const coins = Math.floor(Number(coinsRaw));
    if (!Number.isFinite(coins) || coins < aviator.minWithdrawCoins) {
      throw new Error(`The minimum withdrawal is ${fmtCoins(aviator.minWithdrawCoins)} TON.`);
    }
    const wallet = String(walletRaw ?? "").trim();
    if (!looksLikeTonAddress(wallet)) throw new Error("That doesn't look like a TON wallet address. Please check it.");
    const ton = coinsToTon(coins, aviator.coinsPerTon);
    if (ton <= 0) throw new Error("This amount is too small to send.");
    const row = await readRow(id);
    if (!row) throw new Error(`Player ${id} isn't in TapStar Aviator yet. Add them first.`);
    if ((Number(row.coins) || 0) < coins) {
      throw new Error(`${row.first_name || "This player"} only has ${fmtCoins(Number(row.coins) || 0)} TON.`);
    }
    let wid: number;
    try {
      wid = Number(await sb("rpc/aviator_request_withdrawal", { method: "POST", body: { _tg: id, _coins: coins, _ton: ton, _wallet: wallet } }));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/already have a withdrawal waiting/i.test(msg)) throw new Error("This player already has a withdrawal waiting. Approve or reject that one first.");
      throw e;
    }
    await sb(`aviator_withdrawals?id=eq.${wid}`, { method: "PATCH", prefer: "return=minimal", body: { note: "Requested by admin" } }).catch(() => null);
    await notifyPlayer(
      id,
      `💎 <b>A ${esc(aviator.name)} withdrawal was started for you</b>\n<b>${ton} TON</b> to <code>${esc(wallet)}</code>.\nYou'll get a message when it's paid.`,
    );
    const after = await readRow(id);
    return { id: wid, ton, coins, left: Number(after?.coins) || 0, name: row.first_name || row.username || `Player ${id}` };
  });
}

/* ---------- App tasks ---------- */

/** Pays the coins of a finished App task (see tasklink.server.ts) into this player's Aviator balance. */
export async function creditAppTaskCoins(u: TgUser, coins: number): Promise<void> {
  const { aviator: cfg } = await aviatorConfig();
  const row = await ensureRow(u, cfg);
  const after = await creditCoins(u, row, (s) => ({ coins, state: s }));
  if (!after) throw new Error("Couldn't change the balance. Please try again.");
}

/* ---------- Crash game ---------- */

/** HMAC message for the crash point. Players can check it: crash = f(HMAC-SHA256(seed, FAIR_MESSAGE)). */
export const FAIR_MESSAGE = "lucky-pilot";

export interface AviatorRound {
  id: number;
  hash: string;
  startAt: number;
  flyAt: number;
  crashed: boolean;
  crash: number | null;
  crashAt: number | null;
  seed: string | null;
  nextAt: number | null;
}
export interface AviatorLiveBet { name: string; stake: number; mult: number | null; win: number; free: boolean }
export interface AviatorMyBet { id: number; slot: 1 | 2; stake: number; free: boolean; auto: number | null; mult: number | null; win: number }
export interface AviatorLive {
  now: number;
  round: AviatorRound;
  history: Array<{ id: number; crash: number }>;
  bets: AviatorLiveBet[];
  mine: AviatorMyBet[];
  coins: number;
  freeUsed: boolean;
  rain: { id: number; coinsEach: number; left: number; endsAt: number; caught: boolean } | null;
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

function freshRound(cfg: AviatorConfig, curve: number) {
  const seed = randomBytes(32).toString("hex");
  const hash = createHash("sha256").update(seed).digest("hex");
  const hmac = createHmac("sha256", seed).update(FAIR_MESSAGE).digest("hex");
  return { seed, hash, crash: crashFromHex(hmac, cfg.flight.payoutPct, cfg.flight.maxMultiplier, curve) };
}

/** The plane a request is for (plane 1 when none is given); errors when that plane is off. */
function planeFor(cfg: AviatorConfig, track: unknown): AviatorPlane {
  const p = planeOf(cfg, track ?? 1);
  if (!p) throw new Error("This plane is not flying right now.");
  return p;
}

/** How many rounds are made ahead of time, so the Predictor can show them. */
const PREDICT_QUEUE = 10;

/** Tops the round queue up to PREDICT_QUEUE. Extra rows from two players at once are harmless. */
async function fillRoundQueue(cfg: AviatorConfig, plane: AviatorPlane, have: number) {
  const need = PREDICT_QUEUE - have;
  if (need <= 0) return;
  const curve = DIFFICULTY_CURVE[plane.difficulty];
  const rows = Array.from({ length: need }, () => ({ ...freshRound(cfg, curve), track: plane.id, curve }));
  await sb("aviator_round_queue", { method: "POST", prefer: "return=minimal", body: rows });
}

export interface AviatorPrediction {
  /** Round number, as players see it. */
  id: number;
  crash: number;
  hash: string;
}
export interface AviatorPredictorView {
  now: number;
  /** Planes that are on, and the one shown. */
  planes: Array<{ id: number; name: string; emoji: string; difficulty: FlightDifficulty }>;
  track: number;
  current: (AviatorPrediction & { flyAt: number; crashAt: number; crashed: boolean }) | null;
  next: AviatorPrediction[];
  history: Array<{ id: number; crash: number }>;
}

/** Admin only: the round now and the stop points of the next rounds, in the order they will be played. */
export async function aviatorPredictor(count: number, track: number): Promise<AviatorPredictorView> {
  return guard(async () => {
    const { aviator: cfg } = await aviatorConfig();
    const plane = planeOf(cfg, track) ?? planeFor(cfg, 1);
    const curve = DIFFICULTY_CURVE[plane.difficulty];
    // Rounds queued with another difficulty will never fly (the game drops them), so drop them here too.
    await sb(`aviator_round_queue?track=eq.${plane.id}&curve=neq.${curve}`, { method: "DELETE", prefer: "return=minimal" });
    const qPath = `aviator_round_queue?select=id,crash,hash&track=eq.${plane.id}&curve=eq.${curve}&order=id.asc&limit=${PREDICT_QUEUE}`;
    let queue = ((await sb(qPath)) ?? []) as Array<{ id: number; crash: number | string; hash: string }>;
    if (queue.length < PREDICT_QUEUE) {
      await fillRoundQueue(cfg, plane, queue.length);
      queue = ((await sb(qPath)) ?? []) as typeof queue;
    }
    const rounds = ((await sb(`aviator_rounds?select=id,crash,hash,fly_at,crash_at&track=eq.${plane.id}&order=id.desc&limit=11`)) ?? []) as Array<{
      id: number; crash: number | string; hash: string; fly_at: string; crash_at: string;
    }>;
    const now = Date.now();
    const cur = rounds[0];
    const curCrashAt = cur ? Date.parse(cur.crash_at) : 0;
    const base = cur ? Number(cur.id) : 0;
    return {
      now,
      planes: cfg.flight.planes.filter((p) => p.enabled).map((p) => ({ id: p.id, name: p.name, emoji: p.emoji, difficulty: p.difficulty })),
      track: plane.id,
      current: cur
        ? { id: base, crash: Number(cur.crash), hash: cur.hash, flyAt: Date.parse(cur.fly_at), crashAt: curCrashAt, crashed: now >= curCrashAt }
        : null,
      next: queue.slice(0, count).map((q, i) => ({ id: base + i + 1, crash: Number(q.crash), hash: q.hash })),
      history: rounds.filter((r) => Date.parse(r.crash_at) <= now).slice(0, 10).map((r) => ({ id: Number(r.id), crash: Number(r.crash) })),
    };
  });
}

/** The current round, the last crash points, everyone's bets in it and this player's own. */
export async function aviatorLive(u: TgUser, track = 1): Promise<AviatorLive> {
  return guard(async () => {
    const { aviator: cfg } = await aviatorConfig();
    const plane = planeFor(cfg, track);
    const curve = DIFFICULTY_CURVE[plane.difficulty];
    await ensureRow(u, cfg);
    const f = freshRound(cfg, curve);
    const r = (await sb("rpc/aviator_live_plane", {
      method: "POST",
      body: {
        _tg: u.id, _track: plane.id, _seed: f.seed, _hash: f.hash, _crash: f.crash, _curve: curve,
        _payout: cfg.flight.payoutPct, _bet_s: cfg.flight.betSeconds, _pause_s: cfg.flight.pauseSeconds,
      },
    })) as any;
    if (r && r.queued !== undefined && Number(r.queued) < PREDICT_QUEUE) await fillRoundQueue(cfg, plane, Number(r.queued)).catch(() => null);
    return {
      now: Number(r.now),
      round: {
        id: Number(r.round.id),
        hash: String(r.round.hash),
        startAt: Number(r.round.startAt),
        flyAt: Number(r.round.flyAt),
        crashed: r.round.crashed === true,
        crash: num(r.round.crash),
        crashAt: num(r.round.crashAt),
        seed: r.round.seed ?? null,
        nextAt: num(r.round.nextAt),
      },
      history: (r.history ?? []).map((h: any) => ({ id: Number(h.id), crash: Number(h.crash) })),
      bets: (r.bets ?? []).slice(0, 100).map((b: any) => ({ name: String(b.name), stake: Number(b.stake), mult: num(b.mult), win: Number(b.win) || 0, free: b.free === true })),
      mine: (r.mine ?? []).map((b: any) => ({ id: Number(b.id), slot: Number(b.slot) as 1 | 2, stake: Number(b.stake), free: b.free === true, auto: num(b.auto), mult: num(b.mult), win: Number(b.win) || 0 })),
      coins: Math.max(0, Number(r.coins) || 0),
      freeUsed: r.freeUsed === true,
      rain: r.rain ? { id: Number(r.rain.id), coinsEach: Number(r.rain.coinsEach), left: Number(r.rain.left), endsAt: Number(r.rain.endsAt), caught: r.rain.caught === true } : null,
    };
  });
}

function cleanAuto(v: unknown): number | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.max(1.01, Math.min(100_000, Math.floor(n * 100) / 100));
}

export async function placeAviatorBet(u: TgUser, round: number, slot: 1 | 2, stakeRaw: number, autoRaw: number | null, free: boolean) {
  return guard(async () => {
    const { aviator: cfg } = await aviatorConfig();
    if (!cfg.enabled) throw new Error("The game is closed right now.");
    if (free && !cfg.freeBet.enabled) throw new Error("Free bets are off.");
    const stakeUnits = Math.floor(Number(stakeRaw) || 0);
    if (!free && stakeUnits < cfg.flight.minBet) throw new Error(`The smallest bet is ${fmtCoins(cfg.flight.minBet)} TON.`);
    if (!free && cfg.flight.maxBet > 0 && stakeUnits > cfg.flight.maxBet) throw new Error(`The biggest bet is ${fmtCoins(cfg.flight.maxBet)} TON.`);
    await ensureRow(u, cfg);
    const r = (await sb("rpc/aviator_place_bet", {
      method: "POST",
      body: {
        _tg: u.id, _round: round, _slot: slot, _stake: Math.floor(Number(stakeRaw) || 0), _auto: cleanAuto(autoRaw), _free: free,
        _min: cfg.flight.minBet, _max: cfg.flight.maxBet, _free_coins: cfg.freeBet.coins,
      },
    })) as any;
    return { id: Number(r.id), coins: Number(r.coins) || 0 };
  });
}

export async function cancelAviatorBet(u: TgUser, bet: number) {
  return guard(async () => {
    const r = (await sb("rpc/aviator_cancel_bet", { method: "POST", body: { _tg: u.id, _bet: bet } })) as any;
    return { coins: Number(r.coins) || 0 };
  });
}

export async function cashoutAviator(u: TgUser, bet: number) {
  return guard(async () => {
    const { aviator: cfg } = await aviatorConfig();
    const r = (await sb("rpc/aviator_cashout", { method: "POST", body: { _tg: u.id, _bet: bet, _max_win: cfg.flight.maxWin } })) as any;
    return { mult: Number(r.mult), win: Number(r.win) || 0, coins: Number(r.coins) || 0 };
  });
}

export interface AviatorTopWin { name: string; stake: number; mult: number; win: number; round: number; at: number }

export async function aviatorTopBoard(period: "day" | "week"): Promise<AviatorTopWin[]> {
  return guard(async () => {
    const now = new Date();
    const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    if (period === "week") since.setUTCDate(since.getUTCDate() - ((since.getUTCDay() + 6) % 7));
    const rows = (await sb("rpc/aviator_top", { method: "POST", body: { _since: since.toISOString(), _limit: 20 } })) as any[];
    return (rows ?? []).map((x) => ({ name: String(x.name), stake: Number(x.stake), mult: Number(x.mult), win: Number(x.win), round: Number(x.round), at: Number(x.at) }));
  });
}

export async function aviatorMyBets(u: TgUser) {
  return guard(async () => {
    const rows = (await sb("rpc/aviator_my_bets", { method: "POST", body: { _tg: u.id, _limit: 30 } })) as any[];
    return (rows ?? []).map((b) => ({
      id: Number(b.id), round: Number(b.round), slot: Number(b.slot), stake: Number(b.stake), free: b.free === true,
      auto: num(b.auto), mult: num(b.mult), win: Number(b.win) || 0, crash: num(b.crash), at: Number(b.at),
    }));
  });
}

export async function aviatorRoundProof(round: number) {
  return guard(async () => {
    const r = (await sb("rpc/aviator_round_proof", { method: "POST", body: { _round: round } })) as any;
    if (!r) throw new Error("Round not found.");
    return { id: Number(r.id), hash: String(r.hash), payoutPct: Number(r.payoutPct), curve: Number(r.curve ?? 1) || 1, crash: num(r.crash), seed: r.seed ?? null, message: FAIR_MESSAGE };
  });
}

export async function aviatorCashbackInfo(u: TgUser) {
  return guard(async () => {
    const { aviator: cfg } = await aviatorConfig();
    if (!cfg.cashback.enabled) return { enabled: false, pct: 0, loss: 0, coins: 0, claimed: false, week: "" };
    const r = (await sb("rpc/aviator_cashback_info", { method: "POST", body: { _tg: u.id, _pct: cfg.cashback.pct } })) as any;
    return { enabled: true, pct: cfg.cashback.pct, loss: Number(r.loss) || 0, coins: Number(r.coins) || 0, claimed: r.claimed === true, week: String(r.week) };
  });
}

export async function claimAviatorCashback(u: TgUser) {
  return guard(async () => {
    const { aviator: cfg } = await aviatorConfig();
    if (!cfg.cashback.enabled) throw new Error("Cashback is off.");
    const r = (await sb("rpc/aviator_claim_cashback", { method: "POST", body: { _tg: u.id, _pct: cfg.cashback.pct } })) as any;
    return { coins: Number(r.coins) || 0, balance: Number(r.balance) || 0 };
  });
}

export async function catchAviatorRain(u: TgUser, rain: number) {
  return guard(async () => {
    const r = (await sb("rpc/aviator_catch_rain", { method: "POST", body: { _tg: u.id, _rain: rain } })) as any;
    return { coins: Number(r.coins) || 0, balance: Number(r.balance) || 0 };
  });
}

export async function adminStartAviatorRain(coinsEach: number, players: number, minutes: number) {
  return guard(async () => {
    const id = await sb("rpc/aviator_start_rain", { method: "POST", body: { _each: Math.floor(coinsEach), _count: Math.floor(players), _minutes: Math.floor(minutes) } });
    return { id: Number(id) };
  });
}

export async function aviatorFlightStats(): Promise<Record<string, number> | null> {
  try {
    const r = (await sb("rpc/aviator_flight_stats", { method: "POST", body: {} })) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(r ?? {}).map(([k, v]) => [k, Number(v) || 0]));
  } catch {
    return null;
  }
}

/* ---------- Games tab: the bet games ---------- */

export type BetGameStart =
  | { game: "balloon" }
  | { game: "tower"; level: TowerLevel }
  | { game: "mines"; mines: number }
  | { game: "chicken"; level: ChickenLevel }
  | { game: "plinko"; risk: PlinkoRisk }
  | { game: "limbo"; target: number }
  | { game: "tictactoe"; level: TttLevel }
  | { game: "keno"; risk: KenoRisk; picks: number[] };

export type BetGameAction = { type: "pump" } | { type: "step" } | { type: "pick"; index: number } | { type: "cashout" };

/** What happened, for the player's screen. `live` is the game still running (no secret). */
export interface BetGameOutcome {
  game: BetGameId;
  stake: number;
  /** Multiplier reached (cash-out or final). 0 = lost. */
  mult: number;
  win: number;
  /** The game ended with this move. */
  over: boolean;
  live?: LiveBetGame;
  /** Revealed at the end: balloon pop point, tower bombs, mine tiles, the lane that hit. */
  reveal?: { pop?: number; bombs?: number[][]; mines?: number[]; hitLane?: number; ttt?: { result: "win" | "draw" | "lose"; line?: number[] } };
  plinko?: { path: number[]; slot: number; table: number[] };
  limbo?: { result: number; target: number };
  /** Numbers are 0–39 (shown as 1–40). */
  keno?: { picks: number[]; drawn: number[]; hits: number; table: number[]; risk: KenoRisk };
  player: AviatorPlayerView;
}

/** Saves a new balance and state in one step; `need` = units the row must still hold (the stake). */
async function saveBet(u: TgUser, row: Row, coins: number, won: number, state: AviatorState, need = 0): Promise<Row | null> {
  const v = Number(row.version) || 0;
  const updated = (await sb(`aviator_players?tg_id=eq.${u.id}&version=eq.${v}${need > 0 ? `&coins=gte.${need}` : ""}`, {
    method: "PATCH",
    prefer: "return=representation",
    body: {
      username: u.username ?? row.username ?? "",
      first_name: u.first_name ?? row.first_name ?? "",
      coins,
      total_won: (Number(row.total_won) || 0) + won,
      state,
      version: v + 1,
      updated_at: new Date().toISOString(),
    },
  })) as Row[];
  return Array.isArray(updated) && updated[0] ? updated[0] : null;
}

/* ---------- Games tab outcomes, made ahead of time for the Predictor ---------- */
// Each game keeps a queue of random seeds (aviator_game_queue). A new game takes the oldest seed,
// and its outcome comes from that seed alone, so the Predictor can show what the next games will bring.

/** Games whose next outcomes the Predictor shows (Tic Tac Toe depends on the player's moves). */
export const PREDICT_GAMES = ["keno", "limbo", "plinko", "balloon", "mines", "tower", "chicken"] as const;
export type PredictGame = (typeof PREDICT_GAMES)[number];
const GAME_QUEUE = 10;

/** Random numbers in [0, 1) that always come out the same for one seed and label. */
function seedRng(seed: string, label: string): () => number {
  let i = 0;
  return () => createHmac("sha256", seed).update(`${label}:${i++}`).digest().readUIntBE(0, 6) / 2 ** 48;
}
/** 0..n-1 in a shuffled order fixed by the seed. */
function seedOrder(seed: string, label: string, n: number): number[] {
  const r = seedRng(seed, label);
  const all = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [all[i], all[j]] = [all[j]!, all[i]!];
  }
  return all;
}
const kenoDrawOf = (seed: string) => seedOrder(seed, "keno", KENO_NUMBERS).slice(0, KENO_DRAW).sort((a, b) => a - b);
const limboOf = (seed: string, pct: number) => crashPoint(seedRng(seed, "limbo")(), pct, LIMBO_MAX * 10);
const plinkoPathOf = (seed: string) => {
  const r = seedRng(seed, "plinko");
  return Array.from({ length: PLINKO_ROWS }, (): number => (r() < 0.5 ? 0 : 1));
};
const balloonPopOf = (seed: string, pct: number) => crashPoint(seedRng(seed, "balloon")(), pct);
/** Mine tiles: the first m tiles of one fixed order, so every mine count is known ahead. */
const minesOf = (seed: string, m: number) => seedOrder(seed, "mines", MINES_TILES).slice(0, m).sort((a, b) => a - b);
const towerBombsOf = (seed: string, level: TowerLevel) => {
  const L = TOWER_LEVELS[level];
  return Array.from({ length: TOWER_FLOORS }, (_, f) => seedOrder(seed, `tower:${level}:${f}`, L.tiles).slice(0, L.bombs).sort((a, b) => a - b));
};
const chickenRollOf = (seed: string, lane: number) => seedRng(seed, `chicken:${lane}`)();
/** The lane that hits the chicken at this level (0 = it crosses all lanes). */
const chickenHitOf = (seed: string, level: ChickenLevel) => {
  for (let lane = 1; lane <= CHICKEN_LANES; lane++) if (chickenRollOf(seed, lane) >= CHICKEN_LEVELS[level].safe) return lane;
  return 0;
};

/** Takes the oldest queued seed of a game (and tops the queue up). Works without the queue table too. */
async function takeGameSeed(game: PredictGame): Promise<string> {
  try {
    const r = await sb("rpc/aviator_game_seed", { method: "POST", body: { _game: game, _keep: GAME_QUEUE } });
    if (typeof r === "string" && r.length >= 16) return r;
  } catch {
    // The queue table isn't set up yet: the game still works, the Predictor just can't see it.
  }
  return randomBytes(32).toString("hex");
}

export interface GamePrediction {
  /** 1 = the next game anyone plays. */
  n: number;
  keno?: number[];
  limbo?: number;
  plinko?: { slot: number; mult: Record<PlinkoRisk, number> };
  balloon?: { pop: number; safePumps: number };
  /** All 25 tiles in mine order: with m mines, the first m are the mines. */
  mines?: number[];
  tower?: Record<TowerLevel, number[][]>;
  /** Lane that hits, per level (0 = crosses every lane). */
  chicken?: Record<ChickenLevel, number>;
}
export interface GamesPredictorView {
  games: Array<{ id: PredictGame; name: string; emoji: string; enabled: boolean; payoutPct: number }>;
  game: PredictGame;
  next: GamePrediction[];
  /** False when the queue table hasn't been added in Supabase yet. */
  ready: boolean;
}

/** Admin only: what the next games of one Games-tab game will bring, in the order they will be played. */
export async function gamesPredictor(gameRaw: string, count: number): Promise<GamesPredictorView> {
  return guard(async () => {
    const { aviator } = await aviatorConfig();
    const game = (PREDICT_GAMES as readonly string[]).includes(gameRaw) ? (gameRaw as PredictGame) : "keno";
    const pct = aviator.betGames[game].payoutPct;
    const games = PREDICT_GAMES.map((id) => ({
      id,
      name: BET_GAME_INFO[id].name,
      emoji: BET_GAME_INFO[id].emoji,
      enabled: aviator.betGames[id].enabled,
      payoutPct: aviator.betGames[id].payoutPct,
    }));
    let seeds: string[] = [];
    let ready = true;
    try {
      await sb("rpc/aviator_game_fill", { method: "POST", body: { _game: game, _keep: GAME_QUEUE } });
      const rows = ((await sb(`aviator_game_queue?select=id,seed&game=eq.${game}&order=id.asc&limit=${count}`)) ?? []) as Array<{ seed: string }>;
      seeds = rows.map((r) => String(r.seed));
    } catch {
      ready = false;
    }
    const next = seeds.map((seed, i): GamePrediction => {
      const n = i + 1;
      if (game === "keno") return { n, keno: kenoDrawOf(seed) };
      if (game === "limbo") return { n, limbo: limboOf(seed, pct) };
      if (game === "plinko") {
        const slot = plinkoPathOf(seed).reduce((a, b) => a + b, 0);
        const mult = Object.fromEntries((Object.keys(PLINKO_RISKS) as PlinkoRisk[]).map((r) => [r, plinkoTable(r, pct)[slot]!])) as Record<PlinkoRisk, number>;
        return { n, plinko: { slot, mult } };
      }
      if (game === "balloon") {
        const pop = balloonPopOf(seed, pct);
        let safePumps = 0;
        while (safePumps < BALLOON_STEPS && balloonMult(safePumps + 1) < pop) safePumps++;
        return { n, balloon: { pop, safePumps } };
      }
      if (game === "mines") return { n, mines: seedOrder(seed, "mines", MINES_TILES) };
      if (game === "tower")
        return { n, tower: Object.fromEntries((Object.keys(TOWER_LEVELS) as TowerLevel[]).map((l) => [l, towerBombsOf(seed, l)])) as Record<TowerLevel, number[][]> };
      return { n, chicken: Object.fromEntries((Object.keys(CHICKEN_LEVELS) as ChickenLevel[]).map((l) => [l, chickenHitOf(seed, l)])) as Record<ChickenLevel, number> };
    });
    return { games, game, next, ready };
  });
}

const betWait = () => new Promise((r) => setTimeout(r, 40 + Math.random() * 80));

/** Places a bet: Plinko and Limbo finish at once; the others start a game the player then moves in. */
export async function startBetGame(u: TgUser, start: BetGameStart, stakeRaw: number): Promise<BetGameOutcome> {
  return guard(async () => {
    const { aviator } = await aviatorConfig();
    const id = start.game;
    if (!BET_GAME_IDS.includes(id)) throw new Error("Unknown game.");
    const g = aviator.betGames[id];
    const stake = Math.floor(Number(stakeRaw) || 0);
    let row = await ensureRow(u, aviator);
    // Taken once the bet is allowed, and kept when saving has to be retried.
    let seedCache: string | undefined;
    const seedFor = async () => (seedCache ??= id === "tictactoe" ? randomBytes(32).toString("hex") : await takeGameSeed(id as PredictGame));
    for (let attempt = 0; attempt < 6; attempt++) {
      if (attempt > 0) row = (await readRow(u.id)) ?? row;
      const st = parseAviatorState(row.state);
      const coins = Number(row.coins) || 0;
      if (st.live) throw new Error(`Finish your ${BET_GAME_INFO[st.live.game].name} game first.`);
      const blocked = betBlocked(g, BET_GAME_INFO[id].name, stake, coins, aviator.enabled);
      if (blocked) throw new Error(blocked);
      const now = Date.now();
      const base: AviatorState = { ...st, lastPlay: now, bets: { plays: st.bets.plays + 1, staked: st.bets.staked + stake, won: st.bets.won } };

      if (start.game === "plinko") {
        const risk: PlinkoRisk = start.risk in PLINKO_RISKS ? start.risk : "medium";
        const table = plinkoTable(risk, g.payoutPct);
        const path = plinkoPathOf(await seedFor());
        const slot = path.reduce((a, b) => a + b, 0);
        const mult = table[slot]!;
        const win = betWin(g, stake, mult);
        const saved = await saveBet(u, row, coins - stake + win, win, { ...base, bets: { ...base.bets, won: base.bets.won + win } }, stake);
        if (!saved) { await betWait(); continue; }
        return { game: id, stake, mult, win, over: true, plinko: { path, slot, table }, player: view(saved) };
      }
      if (start.game === "limbo") {
        const target = Math.min(LIMBO_MAX, Math.max(LIMBO_MIN, Math.floor((Number(start.target) || 2) * 100) / 100));
        const result = limboOf(await seedFor(), g.payoutPct);
        const mult = result >= target ? target : 0;
        const win = mult > 0 ? betWin(g, stake, mult) : 0;
        const saved = await saveBet(u, row, coins - stake + win, win, { ...base, bets: { ...base.bets, won: base.bets.won + win } }, stake);
        if (!saved) { await betWait(); continue; }
        return { game: id, stake, mult, win, over: true, limbo: { result, target }, player: view(saved) };
      }

      if (start.game === "keno") {
        const risk: KenoRisk = start.risk in KENO_RISKS ? start.risk : "medium";
        const picks = [...new Set((Array.isArray(start.picks) ? start.picks : []).map((n) => Math.floor(Number(n))))]
          .filter((n) => Number.isInteger(n) && n >= 0 && n < KENO_NUMBERS)
          .sort((a, b) => a - b);
        if (picks.length < 1 || picks.length > KENO_MAX_PICKS) throw new Error(`Pick between 1 and ${KENO_MAX_PICKS} numbers.`);
        const table = kenoTable(risk, picks.length, g.payoutPct);
        const drawn = kenoDrawOf(await seedFor());
        const hits = picks.filter((n) => drawn.includes(n)).length;
        const mult = table[hits] ?? 0;
        const win = mult > 0 ? betWin(g, stake, mult) : 0;
        const saved = await saveBet(u, row, coins - stake + win, win, { ...base, bets: { ...base.bets, won: base.bets.won + win } }, stake);
        if (!saved) { await betWait(); continue; }
        return { game: id, stake, mult, win, over: true, keno: { picks, drawn, hits, table, risk }, player: view(saved) };
      }

      if (start.game === "tictactoe") {
        const lv = (g.ttt ?? defaultTtt())[start.level];
        if (!TTT_LEVELS.includes(start.level) || !lv?.enabled) throw new Error("That level is turned off right now.");
      }

      let live: LiveBetGame;
      const gid = `${now}_${randomInt(0, 1_000_000_000)}`;
      if (start.game === "balloon") {
        live = { id: gid, game: "balloon", stake, mode: "", step: 0, mult: 1, picks: [], started: now, secret: { pop: balloonPopOf(await seedFor(), g.payoutPct) } };
      } else if (start.game === "tower") {
        const level: TowerLevel = start.level in TOWER_LEVELS ? start.level : "medium";
        const bombs = towerBombsOf(await seedFor(), level);
        live = { id: gid, game: "tower", stake, mode: level, step: 0, mult: 1, picks: [], started: now, secret: { bombs } };
      } else if (start.game === "mines") {
        const m = Math.min(24, Math.max(1, Math.floor(Number(start.mines) || 3)));
        live = { id: gid, game: "mines", stake, mode: String(m), step: 0, mult: 1, picks: [], started: now, secret: { mines: minesOf(await seedFor(), m) } };
      } else if (start.game === "tictactoe") {
        live = { id: gid, game: "tictactoe", stake, mode: start.level, step: 0, mult: 1, picks: Array(9).fill(0), started: now };
      } else {
        const level: ChickenLevel = start.level in CHICKEN_LEVELS ? start.level : "medium";
        live = { id: gid, game: "chicken", stake, mode: level, step: 0, mult: 1, picks: [], started: now, secret: { seed: await seedFor() } };
      }
      const saved = await saveBet(u, row, coins - stake, 0, { ...base, live }, stake);
      if (!saved) { await betWait(); continue; }
      return { game: id, stake, mult: 1, win: 0, over: false, live: publicLive(live), player: view(saved) };
    }
    throw new Error("The server is busy. Please try again.");
  });
}

/** A move in the running game: pump, climb, open a tile, cross a lane, or cash out. */
export async function betGameMove(u: TgUser, action: BetGameAction): Promise<BetGameOutcome> {
  return guard(async () => {
    const { aviator } = await aviatorConfig();
    let row = await ensureRow(u, aviator);
    for (let attempt = 0; attempt < 6; attempt++) {
      if (attempt > 0) row = (await readRow(u.id)) ?? row;
      const st = parseAviatorState(row.state);
      const live = st.live;
      if (!live) throw new Error("This game has already ended.");
      const g = aviator.betGames[live.game];
      const coins = Number(row.coins) || 0;
      const sec = live.secret ?? {};
      const reveal = { pop: sec.pop, bombs: sec.bombs, mines: sec.mines };
      const { live: _gone, ...rest } = st;

      const finish = async (mult: number, extra: BetGameOutcome["reveal"] = {}) => {
        const win = mult > 0 ? betWin(g, live.stake, mult) : 0;
        const state: AviatorState = { ...rest, bets: { ...st.bets, won: st.bets.won + win } };
        const saved = await saveBet(u, row, coins + win, win, state);
        if (!saved) return null;
        const after = await rewardActiveFriend(u, saved, aviator);
        return { game: live.game, stake: live.stake, mult, win, over: true, reveal: { ...reveal, ...extra }, player: view(after) } as BetGameOutcome;
      };
      const keep = async (next: LiveBetGame) => {
        const saved = await saveBet(u, row, coins, 0, { ...st, live: next });
        if (!saved) return null;
        return { game: live.game, stake: live.stake, mult: next.mult, win: 0, over: false, live: publicLive(next), player: view(saved) } as BetGameOutcome;
      };

      let out: BetGameOutcome | null;
      if (live.game === "tictactoe") {
        if (action.type !== "pick") throw new Error("Tap a free square. Tic Tac Toe has no cash out.");
        const level = (TTT_LEVELS.includes(live.mode as TttLevel) ? live.mode : "normal") as TttLevel;
        const lv = (g.ttt ?? defaultTtt())[level];
        const board = Array.from({ length: 9 }, (_, i) => (live.picks[i] === 1 || live.picks[i] === 2 ? live.picks[i]! : 0));
        const idx = Math.floor(Number(action.index));
        if (!(idx >= 0 && idx < 9) || board[idx] !== 0) throw new Error("Tap a free square.");
        board[idx] = 1;
        let r = tttResult(board);
        if (!r) {
          board[tttComputerMove(board, lv.smart, rng(), rng())] = 2;
          r = tttResult(board);
        }
        const next: LiveBetGame = { ...live, step: live.step + 1, picks: board };
        if (!r) out = await keep(next);
        else {
          const result = r.who === 1 ? "win" : r.who === 0 ? "draw" : "lose";
          const mult = result === "win" ? lv.win : result === "draw" ? lv.draw : 0;
          out = await finish(mult, { ttt: { result, line: r.line } });
          if (out) out.live = publicLive(next);
        }
      } else if (action.type === "cashout") {
        if (live.step <= 0) throw new Error("Make at least one move before you cash out.");
        out = await finish(live.mult);
      } else if (live.game === "balloon") {
        if (action.type !== "pump") throw new Error("Pump the balloon or cash out.");
        const step = live.step + 1;
        const mult = balloonMult(step);
        if (mult >= (sec.pop ?? 1)) out = await finish(0);
        else if (step >= BALLOON_STEPS) out = await finish(mult);
        else out = await keep({ ...live, step, mult });
      } else if (live.game === "tower") {
        if (action.type !== "pick") throw new Error("Pick a tile on the next floor.");
        const level = (live.mode in TOWER_LEVELS ? live.mode : "medium") as TowerLevel;
        const idx = Math.floor(Number(action.index));
        if (!(idx >= 0 && idx < TOWER_LEVELS[level].tiles)) throw new Error("Pick a tile on the next floor.");
        const picks = [...live.picks, idx];
        if ((sec.bombs?.[live.step] ?? []).includes(idx)) {
          out = await finish(0);
          if (out) out.live = publicLive({ ...live, picks });
        } else {
          const step = live.step + 1;
          const mult = towerMult(level, step, g.payoutPct);
          out = step >= TOWER_FLOORS ? await finish(mult) : await keep({ ...live, step, mult, picks });
          if (out && out.over) out.live = publicLive({ ...live, step, mult, picks });
        }
      } else if (live.game === "mines") {
        if (action.type !== "pick") throw new Error("Open a tile or cash out.");
        const m = Math.min(24, Math.max(1, Number(live.mode) || 3));
        const idx = Math.floor(Number(action.index));
        if (!(idx >= 0 && idx < MINES_TILES) || live.picks.includes(idx)) throw new Error("Open a closed tile.");
        const picks = [...live.picks, idx];
        if ((sec.mines ?? []).includes(idx)) {
          out = await finish(0);
          if (out) out.live = publicLive({ ...live, picks });
        } else {
          const step = live.step + 1;
          const mult = minesMult(m, step, g.payoutPct);
          out = step >= MINES_TILES - m ? await finish(mult) : await keep({ ...live, step, mult, picks });
          if (out && out.over) out.live = publicLive({ ...live, step, mult, picks });
        }
      } else {
        if (action.type !== "step") throw new Error("Cross the next lane or cash out.");
        const level = (live.mode in CHICKEN_LEVELS ? live.mode : "medium") as ChickenLevel;
        const lane = live.step + 1;
        const roll = sec.seed ? chickenRollOf(sec.seed, lane) : rng();
        if (roll >= CHICKEN_LEVELS[level].safe) out = await finish(0, { hitLane: lane });
        else {
          const mult = chickenMult(level, lane, g.payoutPct);
          out = lane >= CHICKEN_LANES ? await finish(mult) : await keep({ ...live, step: lane, mult });
          if (out && out.over) out.live = publicLive({ ...live, step: lane, mult });
        }
      }
      if (out) return out;
      await betWait();
    }
    throw new Error("The server is busy. Please try again.");
  });
}

/** Totals of the Games tab for the admin, from every player's state. */
export async function betGameStats(): Promise<{ plays: number; staked: number; won: number; running: number } | null> {
  try {
    const rows = (await sb(`aviator_players?select=bets:state->bets,live:state->live&or=(state->bets.not.is.null,state->live.not.is.null)&limit=100000`)) as Array<{ bets?: any; live?: any }>;
    const t = { plays: 0, staked: 0, won: 0, running: 0 };
    for (const r of rows ?? []) {
      t.plays += Number(r.bets?.plays) || 0;
      t.staked += Number(r.bets?.staked) || 0;
      t.won += Number(r.bets?.won) || 0;
      if (r.live) t.running++;
    }
    return t;
  } catch {
    return null;
  }
}
