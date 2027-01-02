// Battle (TapStar Battle) on the server: players, plays, ad checks and withdrawals.
// Balances only change here (or in the SQL functions in supabase/battle.sql), never in the browser.
import { randomInt, randomBytes, createHash, createHmac } from "node:crypto";
import { playersReady, sb, readConfig, getActivePayoutChannel, getPayoutProofUrl, type AppConfig, type TgUser } from "./battle-host.server";
import { dayKey } from "./battle-day";
import {
  battleAdNetworks,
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
  tonToBattleCoins,
  channelUrl,
  coinsToTon,
  maskName,
  maskHandle,
  shortWallet,
  normalizeBattle,
  parseBattleState,
  parseBattleRef,
  battleInviteLink,
  totalBattlePlays,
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
  type BattlePlane,
  type FlightDifficulty,
  type BattleChoice,
  type BattleConfig,
  type BattleGameId,
  type BattleResult,
  type BattleState,
} from "./battle";

/**
 * unconfirmed: the app waited and the ad network still hasn't confirmed this ad (or the tap was missing).
 * It then counts at the admin's percent (Admin → App settings), or not at all when that is 0.
 */
export type BattleAdProof =
  | { provider: "none" }
  /** clicked: the app saw the player tap inside the ad (Adsgram doesn't report clicks itself). */
  | { provider: "adsgram"; clicked?: boolean; unconfirmed?: boolean }
  | { provider: "monetag"; ymid: string; unconfirmed?: boolean };

/** One paid withdrawal as everyone may see it: short name, short wallet, the transaction. */
export interface BattlePublicPayout {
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

export interface BattlePlayerView {
  coins: number;
  totalWon: number;
  totalWithdrawn: number;
  allowWithdrawalNameChange: boolean;
  allowMultipleWithdrawals: boolean;
  state: BattleState;
}

export interface BattleWithdrawal {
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
const NOT_READY = "The battle isn't set up yet. The admin needs to run the battle SQL (supabase/migrations/20261231010000_battle.sql) in Supabase.";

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

export async function battleConfig(): Promise<{ app: AppConfig; battle: BattleConfig }> {
  const app = await readConfig();
  return { app, battle: normalizeBattle((app as any).battle) };
}

function view(r: Row): BattlePlayerView {
  return {
    coins: Math.max(0, Number(r.coins) || 0),
    totalWon: Number(r.total_won) || 0,
    totalWithdrawn: Number(r.total_withdrawn) || 0,
    allowWithdrawalNameChange: r.allow_withdrawal_name_change === true,
    allowMultipleWithdrawals: r.allow_multiple_withdrawals === true,
    state: (() => {
      const st = parseBattleState(r.state);
      // The running game's secret (mines, bombs, pop point) never goes to the player.
      return st.live ? { ...st, live: publicLive(st.live) } : st;
    })(),
  };
}

async function readRow(id: number): Promise<Row | null> {
  const rows = (await sb(`battle_players?tg_id=eq.${id}&select=${COLS}`)) as Row[];
  return rows?.[0] ?? null;
}

async function ensureRow(u: TgUser, cfg: BattleConfig, inviter?: number | null): Promise<Row> {
  const found = await readRow(u.id);
  if (found) return found;
  const created = (await sb("battle_players?on_conflict=tg_id", {
    method: "POST",
    prefer: "resolution=ignore-duplicates,return=representation",
    body: {
      tg_id: u.id,
      username: u.username ?? "",
      first_name: u.first_name ?? "Player",
      coins: cfg.welcomeBonus,
      total_won: cfg.welcomeBonus,
      state: parseBattleState(null),
    },
  })) as Row[] | null;
  // Only a brand-new player can be invited, and never by themselves.
  if (Array.isArray(created) && created[0] && inviter && inviter !== u.id && cfg.referral.enabled) {
    try {
      await sb("rpc/battle_referral_join", { method: "POST", body: { _friend: u.id, _inviter: inviter, _bonus: cfg.referral.friendBonus } });
    } catch (e) {
      console.error("[battle] referral join failed", e);
    }
  }
  const row = await readRow(u.id);
  if (!row) throw new Error("Could not create your player. Please try again.");
  return row;
}

/** Loads the player, creating them on first open. `startParam` is the invite link's code from Telegram's signed login. */
export async function loadBattlePlayer(u: TgUser, cfg: BattleConfig, startParam = ""): Promise<BattlePlayerView> {
  return guard(async () => view(await ensureRow(u, cfg, parseBattleRef(startParam, u.id))));
}

/* ---------- Invite friends ---------- */

/**
 * After a play: once an invited friend reaches the admin's number of plays, pays their inviter (once).
 * Returns the friend's latest row.
 */
async function rewardActiveFriend(u: TgUser, row: Row, cfg: BattleConfig): Promise<Row> {
  const r = cfg.referral;
  const s = parseBattleState(row.state);
  if (!r.enabled || r.activeBonus <= 0 || s.refActiveDone || totalBattlePlays(s) < r.activePlays) return row;
  try {
    await sb("rpc/battle_referral_active", { method: "POST", body: { _friend: u.id, _coins: r.activeBonus } });
  } catch (e) {
    console.error("[battle] referral active reward failed", e);
    return row; // try again after the next play
  }
  try {
    return await patchState(u, row, (st) => ({ ...st, refActiveDone: true }));
  } catch {
    return row;
  }
}

/** Gives the inviter their share of a friend's paid top-up. Safe to call again: it pays once. */
async function rewardTopupReferral(memo: string, cfg: BattleConfig): Promise<void> {
  if (!cfg.referral.enabled || cfg.referral.topupPct <= 0) return;
  try {
    await sb("rpc/battle_referral_topup", { method: "POST", body: { _memo: memo, _pct: cfg.referral.topupPct } });
  } catch (e) {
    console.error("[battle] referral top-up reward failed", e);
  }
}

export interface BattleFriend {
  name: string;
  username: string;
  plays: number;
  active: boolean;
  earned: number;
  joined_at: string;
}

export interface BattleReferralView {
  /** False until the admin runs the latest supabase/battle.sql. */
  ready: boolean;
  link: string;
  invitedBy: boolean;
  friends: BattleFriend[];
  count: number;
  activeCount: number;
  earned: number;
  topupEarned: number;
}

/** The player's invite link, their friends and what they earned from them. */
export async function battleReferrals(tgId: number, cfg: BattleConfig): Promise<BattleReferralView> {
  const link = battleInviteLink(cfg.botUsername, tgId);
  const empty: BattleReferralView = { ready: false, link, invitedBy: false, friends: [], count: 0, activeCount: 0, earned: 0, topupEarned: 0 };
  try {
    const [friends, earnings, me] = await Promise.all([
      sb(`battle_players?referred_by=eq.${tgId}&select=tg_id,first_name,username,state,created_at&order=created_at.desc&limit=500`) as Promise<
        Array<{ tg_id: number | string; first_name: string | null; username: string | null; state: unknown; created_at: string }>
      >,
      sb(`battle_referral_earnings?tg_id=eq.${tgId}&kind=in.(active,topup)&select=friend,kind,coins&limit=10000`) as Promise<
        Array<{ friend: number | string; kind: string; coins: number | string }>
      >,
      sb(`battle_players?tg_id=eq.${tgId}&select=referred_by`) as Promise<Array<{ referred_by: number | string | null }>>,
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
    const list: BattleFriend[] = (friends ?? []).map((f) => {
      const st = parseBattleState(f.state);
      const got = byFriend.get(Number(f.tg_id));
      const plays = totalBattlePlays(st);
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

/** Referral totals for the admin, or null before the latest battle.sql is run. */
export async function battleReferralStats(): Promise<{ invited: number; active: number; paid_coins: number; topup_coins: number } | null> {
  try {
    const s = (await sb("rpc/battle_referral_stats", { method: "POST", body: {} })) as Record<string, number | string>;
    return { invited: Number(s["invited"]) || 0, active: Number(s["active"]) || 0, paid_coins: Number(s["paid_coins"]) || 0, topup_coins: Number(s["topup_coins"]) || 0 };
  } catch {
    return null;
  }
}

export async function playerWithdrawals(tgId: number): Promise<BattleWithdrawal[]> {
  return guard(
    async () =>
      (await sb(`battle_withdrawals?tg_id=eq.${tgId}&select=*&order=created_at.desc&limit=10`)) as BattleWithdrawal[],
  );
}

/* ---------- Ads ---------- */

/**
 * Checks one ad: "ok" when the ad network confirmed it (and it wasn't used before),
 * "dup" when this same ad was already counted, "pending" while the confirmation is on its way.
 */
async function verifyAd(
  u: TgUser,
  battle: BattleConfig,
  game: BattleGameId | "bonus",
  proof: BattleAdProof,
  partialPct = 0,
): Promise<"ok" | "partial" | "dup" | "pending"> {
  const ads = await import("./battle-host.server");
  // The app already waited for the network: count the ad at the admin's percent.
  const mayShare = proof.provider !== "none" && proof.unconfirmed === true && partialPct > 0;
  let result: "ok" | "partial" = "ok";
  if (proof.provider === "monetag") {
    const ymid = String(proof.ymid ?? "");
    if (!ads.YMID_RE.test(ymid)) throw new Error("Invalid ad session");
    const session = await ads.monetagSession(ymid);
    if (!session || session.owner !== u.id || session.purpose !== "battle") throw new Error("Invalid ad session");
    // "watched" = seen, but the tap the admin asked for hasn't been confirmed (yet).
    if ((await ads.monetagStatus(ymid, u.id)) !== "ok") {
      if (!mayShare || !ads.sessionOldEnough(ymid, 5)) return "pending";
      result = "partial";
    }
    try {
      // One use per ad, so a late confirmation can't pay this ad again.
      await sb("battle_ad_uses", { method: "POST", prefer: "return=minimal", body: { ref: `mt:${ymid}`, tg_id: u.id, game } });
    } catch (e) {
      if (/23505|duplicate/i.test(String(e))) return "dup";
      throw e;
    }
    return result;
  }
  if (proof.provider !== "adsgram") throw new Error("Watch an ad to play.");
  // Adsgram counts at once (no waiting for Adsgram's server). With "Must click inside ad" on,
  // the full value needs the tap the app saw (the player left the app to open the ad).
  if (battle.requireAdClick && proof.clicked !== true) {
    if (partialPct <= 0) throw new Error("Tap inside the ad to count it. Please watch another one.");
    result = "partial";
  }
  await sb("battle_ad_uses", {
    method: "POST",
    prefer: "return=minimal",
    body: { ref: `ag:${u.id}:${Date.now()}:${randomInt(1_000_000)}`, tg_id: u.id, game },
  }).catch(() => {});
  return result;
}

/** The admin's one percent for unclicked / unconfirmed ads (Admin → App settings). */
async function sharePct(app: AppConfig): Promise<number> {
  const { adPartialPercent } = await import("./battle-host.server");
  return adPartialPercent(app.ads);
}

/** Saves a change to the player's state without losing a change made at the same moment. */
async function patchState(u: TgUser, first: Row, change: (s: BattleState) => BattleState): Promise<Row> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const row = attempt === 0 ? first : await readRow(u.id);
    if (!row) throw new Error("Player not found");
    const v = Number(row.version) || 0;
    const updated = (await sb(`battle_players?tg_id=eq.${u.id}&version=eq.${v}`, {
      method: "PATCH",
      prefer: "return=representation",
      body: { state: change(parseBattleState(row.state)), version: v + 1, updated_at: new Date().toISOString() },
    })) as Row[];
    if (Array.isArray(updated) && updated[0]) return updated[0];
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 80));
  }
  throw new Error("The server is busy. Please try again.");
}

export async function openBattleMonetag(u: TgUser): Promise<{ ymid: string; mustClick: boolean }> {
  const ymid = `battle_${Date.now()}_${crypto.randomUUID().replace(/-/g, "")}`;
  const { battle } = await battleConfig();
  await sb("battle_ad_sessions", { method: "POST", prefer: "return=minimal", body: { ymid, telegram_id: u.id, must_click: battle.requireAdClick, purpose: "battle" } });
  return { ymid, mustClick: battle.requireAdClick };
}

/* ---------- Buying coins with TON ---------- */

export interface BattleTopupOrder {
  memo: string;
  wallet: string;
  ton: number;
  coins: number;
  nano: number;
}

/** The wallet Battle top-ups are paid to: the Battle one, or the main app's deposit wallet. */
export function battleTopupWallet(app: AppConfig, battle: BattleConfig): string {
  return battle.topup.wallet || String(app.payout?.depositWallet ?? "").trim();
}

export async function createBattleTopup(u: TgUser, tonRaw: number): Promise<BattleTopupOrder> {
  return guard(async () => {
    const { app, battle } = await battleConfig();
    if (!battle.enabled || !battle.topup.enabled) throw new Error("TON top-ups are turned off right now.");
    const wallet = battleTopupWallet(app, battle);
    if (!wallet) throw new Error("TON top-ups aren't open yet. The admin needs to add a TON wallet.");
    const ton = Math.round(Number(tonRaw) * 10_000) / 10_000;
    if (!Number.isFinite(ton) || ton < battle.topup.minTon || ton > 1000) {
      throw new Error(`Enter between ${battle.topup.minTon} and 1,000 TON.`);
    }
    const coins = tonToBattleCoins(ton, battle.topup.coinsPerTon);
    if (coins <= 0) throw new Error("This amount is too small.");
    await ensureRow(u, battle);
    const memo = `BATTLE${u.id.toString(36).toUpperCase()}${Date.now().toString(36).toUpperCase()}`;
    await sb("battle_deposits", { method: "POST", prefer: "return=minimal", body: { memo, tg_id: u.id, ton, coins } });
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
export async function checkBattleTopup(u: TgUser, memoRaw: string): Promise<{ status: "paid" | "pending"; coins: number; player: BattlePlayerView | null }> {
  return guard(async () => {
    const memo = String(memoRaw ?? "").trim().slice(0, 60);
    const rows = (await sb(`battle_deposits?memo=eq.${encodeURIComponent(memo)}&select=*`)) as DepositRow[];
    const order = rows?.[0];
    if (!order || Number(order.tg_id) !== u.id) throw new Error("This payment wasn't found.");
    const done = async () => {
      const row = await readRow(u.id);
      return { status: "paid" as const, coins: Number(order.coins) || 0, player: row ? view(row) : null };
    };
    const { app, battle } = await battleConfig();
    if (order.status === "paid") {
      await rewardTopupReferral(order.memo, battle);
      return done();
    }
    const wallet = battleTopupWallet(app, battle);
    if (!wallet) return { status: "pending" as const, coins: 0, player: null };
    const tx = await findTonPayment(wallet, order.memo, Math.round(Number(order.ton) * 1_000_000_000), order.created_at);
    if (tx === null) return { status: "pending" as const, coins: 0, player: null };
    const credited = Number(await sb("rpc/battle_credit_deposit", { method: "POST", body: { _memo: order.memo, _tx: tx } })) || 0;
    await rewardTopupReferral(order.memo, battle);
    if (credited > 0) {
      await notifyAdmin(
        `💎 <b>${esc(battle.name)} top-up paid</b>\n👤 ${esc(u.first_name || "Player")}${u.username ? ` (@${esc(u.username)})` : ""} · <code>${u.id}</code>\n${Number(order.ton)} TON added to the balance`,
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
      ((await sb(`battle_deposits?tg_id=eq.${tgId}&status=eq.paid&select=memo,ton,coins,tx_hash,paid_at&order=paid_at.desc&limit=10`)) ?? []) as Array<
        Pick<DepositRow, "memo" | "ton" | "coins" | "tx_hash" | "paid_at">
      >,
  );
}

/* ---------- "Watch ads" button ---------- */

export type BattleBonusOutcome = { pending: true } | { pending: false; coins: number; player: BattlePlayerView; partialPct?: number };

/** An optional ad the player chose to watch: pays the admin's coins per ad, up to the daily limit. */
export async function watchBonusAd(u: TgUser, proof: BattleAdProof): Promise<BattleBonusOutcome> {
  return guard(async () => {
    const { app, battle } = await battleConfig();
    const adsOn = battleAdNetworks(app, battle).on;
    const day = dayKey();
    let row = await ensureRow(u, battle);
    const now = Date.now();
    const playerState = parseBattleState(row.state);
    const blocked = bonusBlocked(battle, playerState, day, now, adsOn);
    if (blocked) throw new Error(blocked);
    if (proof.provider === "none") throw new Error("Watch the ad to get your reward.");
    const pct = await sharePct(app);
    const status = await verifyAd(u, battle, "bonus", proof, pct);
    if (status === "pending") return { pending: true as const };
    if (status === "dup") throw new Error("This ad was already counted.");
    const coins = status === "partial" ? partialCoins(battle.adReward.coins, pct) : battle.adReward.coins;
    const extra = status === "partial" ? { partialPct: pct } : {};
    for (let attempt = 0; attempt < 6; attempt++) {
      if (attempt > 0) row = (await readRow(u.id)) ?? row;
      const now = Date.now();
      const v = Number(row.version) || 0;
      const updated = (await sb(`battle_players?tg_id=eq.${u.id}&version=eq.${v}`, {
        method: "PATCH",
        prefer: "return=representation",
        body: {
          username: u.username ?? row.username ?? "",
          first_name: u.first_name ?? row.first_name ?? "",
          coins: (Number(row.coins) || 0) + coins,
          total_won: (Number(row.total_won) || 0) + coins,
          state: afterBonus(parseBattleState(row.state), day, now),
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
async function creditCoins(u: TgUser, first: Row, step: (s: BattleState) => { coins: number; state: BattleState } | null): Promise<Row | null> {
  let row = first;
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt > 0) row = (await readRow(u.id)) ?? row;
    const next = step(parseBattleState(row.state));
    if (!next) return null;
    const v = Number(row.version) || 0;
    const updated = (await sb(`battle_players?tg_id=eq.${u.id}&version=eq.${v}`, {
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

export type BattlePlayBonusOutcome = { pending: true } | { pending: false; plays: number; game: BattleGameId; player: BattlePlayerView; partialPct?: number };

/** Game bonus: one optional ad gives extra plays of the game the player is on. */
/* ---------- Tasks ---------- */

export async function startBattleTask(u: TgUser, id: string): Promise<{ url: string; player: BattlePlayerView }> {
  return guard(async () => {
    const { battle } = await battleConfig();
    const row = await ensureRow(u, battle);
    const blocked = taskStartBlocked(battle, parseBattleState(row.state), id);
    if (blocked) throw new Error(blocked);
    const after = await patchState(u, row, (s) => afterTaskStart(s, id, Date.now()));
    return { url: battle.tasks.find((t) => t.id === id)!.url, player: view(after) };
  });
}

/** Asks Telegram whether the player is in the channel. */
async function inChannel(battle: BattleConfig, chat: string, tgId: number): Promise<boolean> {
  const ok = (status?: string) => ["creator", "administrator", "member", "restricted"].includes(String(status));
  const token = process.env["BATTLE_BOT_TOKEN"]?.trim();
  if (token) {
    const r = await fetch(`https://api.telegram.org/bot${token}/getChatMember`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chat, user_id: tgId }),
    });
    const j = (await r.json().catch(() => null)) as { ok?: boolean; result?: { status?: string; is_member?: boolean }; description?: string } | null;
    if (!j?.ok) {
      console.error("Battle task channel check failed:", chat, j?.description);
      throw new Error("We couldn't check this channel right now. Please tell the admin (the Battle bot must be an admin in the channel).");
    }
    return ok(j.result?.status) && j.result?.is_member !== false;
  }
  if (battle.botId) throw new Error("We couldn't check this channel right now. Please tell the admin (BATTLE_BOT_TOKEN is missing).");
  const { telegramCall } = await import("./battle-host.server");
  try {
    const r = await telegramCall("getChatMember", { chat_id: chat, user_id: tgId });
    const j = (await r.json().catch(() => null)) as { ok?: boolean; result?: { status?: string; is_member?: boolean }; description?: string } | null;
    if (!j?.ok) throw new Error(j?.description || "check failed");
    return ok(j.result?.status) && j.result?.is_member !== false;
  } catch (e) {
    console.error("Battle task channel check failed:", chat, e);
    throw new Error("We couldn't check this channel right now. Please tell the admin (the bot must be an admin in the channel).");
  }
}

export async function claimBattleTask(u: TgUser, id: string): Promise<{ coins: number; player: BattlePlayerView }> {
  return guard(async () => {
    const { battle } = await battleConfig();
    const row = await ensureRow(u, battle);
    const blocked = taskClaimBlocked(battle, parseBattleState(row.state), id, Date.now());
    if (blocked) throw new Error(blocked);
    const task = battle.tasks.find((t) => t.id === id)!;
    if (task.kind === "channel") {
      const chat = taskChat(task);
      if (!chat) throw new Error("This task's channel isn't set up right. Please tell the admin.");
      if (!(await inChannel(battle, chat, u.id))) throw new Error("You haven't joined yet. Join the channel, then tap Claim again.");
    }
    // Checked again on the newest state, so a double tap can't pay twice.
    const after = await creditCoins(u, row, (st) => (st.tasks.done.includes(id) ? null : { coins: task.coins, state: afterTaskDone(st, id) }));
    if (!after) throw new Error("You've already done this task.");
    return { coins: task.coins, player: view(after) };
  });
}

/**
 * Sponsor (Adsgram Task) done. Once Adsgram confirmations are on (ADSGRAM_REWARD_SECRET), it pays
 * only against Adsgram's server confirmation (Reward URL with &for=battle_task); pending until then.
 */
export async function claimBattleSponsor(u: TgUser): Promise<{ pending: boolean; coins: number; player: BattlePlayerView | null }> {
  return guard(async () => {
    const { app, battle } = await battleConfig();
    if (!battle.enabled || !battle.sponsor.enabled || !battle.sponsor.blockId || app.ads?.enabled === false) {
      throw new Error("Sponsor tasks are turned off right now.");
    }
    const day = dayKey();
    const row = await ensureRow(u, battle);
    const st = parseBattleState(row.state);
    if (sponsorLeft(battle, st, day) === 0) throw new Error(`You've done all ${battle.sponsor.dailyLimit} sponsor tasks for today. Come back tomorrow!`);
    const ads = await import("./battle-host.server");
    if (ads.adsgramVerified() && !(await ads.useAdsgramTask(u.id, "battle_task", "battle_sponsor"))) {
      return { pending: true, coins: 0, player: null };
    }
    const after = await creditCoins(u, row, (st) =>
      sponsorLeft(battle, st, day) === 0 ? null : { coins: battle.sponsor.coins, state: afterSponsor(st, day) },
    );
    if (!after) throw new Error(`You've done all ${battle.sponsor.dailyLimit} sponsor tasks for today. Come back tomorrow!`);
    return { pending: false, coins: battle.sponsor.coins, player: view(after) };
  });
}

export interface BattleTaskStat {
  id: string;
  done: number;
  recent: { tg_id: number; name: string }[];
}

/** For the admin: how many players finished each task, and who. */
export async function adminBattleTaskStats(): Promise<BattleTaskStat[]> {
  return guard(async () => {
    const { battle } = await battleConfig();
    const out: BattleTaskStat[] = [];
    for (const t of battle.tasks) {
      const filter = encodeURIComponent(JSON.stringify([t.id]));
      const rows = (await sb(`battle_players?state->tasks->done=cs.${filter}&select=tg_id,username,first_name&order=updated_at.desc&limit=1000`).catch(() => [])) as Row[];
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

/** Recent paid TON withdrawals from TapStar Battle and the main TapStar app. */
export async function publicBattlePayouts(limit = 500, _app?: AppConfig): Promise<BattlePublicPayout[]> {
  // Only this app's own paid withdrawals: players never see other apps' payouts here.
  const rows = ((await sb(
    `battle_withdrawals?status=eq.paid&select=id,first_name,username,proof_name,coins,ton,wallet,tx_hash,resolved_at&order=resolved_at.desc.nullslast&limit=${limit}`,
  )) ?? []) as BattleWithdrawal[];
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
export interface BattleTickerItem {
  id: number | string;
  name: string;
  coins: number;
  ton: number;
  status: "paid";
  sortAt?: string | null;
}

/** Only completed payments appear in the Battle moving payout reveal. */
export async function battleWithdrawTicker(limit = 500): Promise<BattleTickerItem[]> {
  const rows = (await sb(
    `battle_withdrawals?status=eq.paid&created_at=gte.2026-12-29T00:00:00Z&select=id,username,first_name,proof_name,coins,ton,created_at&order=created_at.desc&limit=${limit}`,
  )) as Array<{ id: number | string; username?: string | null; first_name?: string | null; proof_name?: string | null; coins: number | string; ton: number | string; created_at?: string | null }>;
  const regular: BattleTickerItem[] = (rows ?? []).map((w) => ({
    id: Number(w.id),
    name: w.proof_name ? maskName(w.proof_name) : maskHandle(w.username, w.first_name),
    coins: Number(w.coins) || 0,
    ton: Number(w.ton) || 0,
    status: "paid",
    sortAt: w.created_at,
  }));

  // Include admin-generated Battle withdrawal offers only after an admin marks them paid.
  let adminPaid: BattleTickerItem[] = [];
  try {
    const offers = (await sb(
      `admin_withdrawal_offers?status=eq.paid&app_scope=in.(battle,all)&select=id,display_username,amount,currency,paid_at&order=paid_at.desc&limit=${limit}`,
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

/** The channel Battle proofs go to: the Battle one, or the main app's payout channel. */
export function battleProofChannel(app: AppConfig, battle: BattleConfig): string {
  return battle.proofs.channel || getActivePayoutChannel(app.payout);
}

export function battleProofUrl(app: AppConfig, battle: BattleConfig): string {
  return channelUrl(battle.proofs.channel) || getPayoutProofUrl(app.payout);
}

/** Posts a paid withdrawal to the proof channel: from the Battle bot when it can, else the main bot. */
async function postProof(w: BattleWithdrawal, tx: string, post?: boolean) {
  try {
    const { app, battle } = await battleConfig();
    // The admin's choice for this payment wins; otherwise the Battle setting decides.
    if (!(typeof post === "boolean" ? post : battle.proofs.postToChannel)) return;
    const chat = battleProofChannel(app, battle);
    if (!chat) return;
    const text =
      `🎰 <b>${esc(battle.name.toUpperCase())} PAYOUT CONFIRMED</b> ✅\n\n` +
      `👤 <b>Player:</b> ${esc(maskName(w.proof_name || w.first_name || w.username || ""))}\n` +
      `💎 <b>Amount:</b> ${Number(w.ton)} TON\n` +
      `📬 <b>Wallet:</b> <code>${esc(shortWallet(w.wallet))}</code>\n` +
      (tx ? `🔍 <a href="https://tonviewer.com/transaction/${esc(tx)}">View on Tonviewer</a>\n` : "") +
      (battle.botUsername ? `\n🎮 Play & win: @${esc(battle.botUsername)}` : "");
    const body = { chat_id: chat, parse_mode: "HTML", text, disable_web_page_preview: true };
    const token = process.env["BATTLE_BOT_TOKEN"]?.trim();
    if (token) {
      const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).catch(() => null);
      if (r?.ok) return;
    }
    const { telegramCall } = await import("./battle-host.server");
    await telegramCall("sendMessage", body);
  } catch (e) {
    console.error("Battle payout proof post failed:", e);
  }
}

/* ---------- Withdrawals ---------- */

export async function requestBattleWithdrawal(u: TgUser, coinsRaw: number, walletRaw: string, displayNameRaw = "") {
  return guard(async () => {
    const { battle } = await battleConfig();
    if (!battle.enabled || !battle.withdrawEnabled) throw new Error("Withdrawals are paused right now. Please try again later.");
    const coins = Math.floor(Number(coinsRaw));
    if (!Number.isFinite(coins) || coins < battle.minWithdrawCoins) {
      throw new Error(`The minimum withdrawal is ${fmtCoins(battle.minWithdrawCoins)} TON.`);
    }
    const wallet = String(walletRaw ?? "").trim();
    if (!looksLikeTonAddress(wallet)) throw new Error("That doesn't look like a TON wallet address. Please check it.");
    const ton = coinsToTon(coins, battle.coinsPerTon);
    if (ton <= 0) throw new Error("This amount is too small to send.");
    const playerRow = await ensureRow(u, battle);
    const displayName = playerRow.allow_withdrawal_name_change ? String(displayNameRaw ?? "").trim().replace(/[<>]/g, "").slice(0, 60) : "";
    await sb("rpc/battle_request_withdrawal", { method: "POST", body: { _tg: u.id, _coins: coins, _ton: ton, _wallet: wallet, _display_name: displayName } });
    await notifyAdmin(
      `🎰 <b>New ${battle.name} withdrawal</b>\n👤 ${esc(u.first_name || "Player")}${u.username ? ` (@${esc(u.username)})` : ""} · <code>${u.id}</code>\n💎 <b>${ton} TON</b>\n📬 <code>${esc(wallet)}</code>\n\nApprove it in Admin → Battle.`,
    );
    const row = await readRow(u.id);
    return { player: row ? view(row) : null, ton };
  });
}

const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]!);

async function notifyAdmin(text: string) {
  try {
    const { notifyAdmins } = await import("./battle-host.server");
    await notifyAdmins(text);
  } catch (e) {
    console.error("Battle admin notice failed:", e);
  }
}

/** Message the player from the Battle bot, when BATTLE_BOT_TOKEN is set. */
async function notifyPlayer(tgId: number, text: string) {
  const token = process.env["BATTLE_BOT_TOKEN"]?.trim();
  if (!token) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: tgId, parse_mode: "HTML", text, disable_web_page_preview: true }),
    });
  } catch (e) {
    console.error("Battle player notice failed:", e);
  }
}

/* ---------- Admin ---------- */

export async function adminBattleOverview(status: "waiting" | "paid" | "rejected" | "all") {
  return guard(async () => {
    const filter =
      status === "waiting" ? "status=in.(pending,paying)&" : status === "paid" ? "status=eq.paid&" : status === "rejected" ? "status=eq.rejected&" : "";
    const list = (await sb(`battle_withdrawals?${filter}select=*&order=created_at.desc&limit=200`)) as BattleWithdrawal[];
    const stats = (await sb("rpc/battle_stats", { method: "POST", body: {} })) as Record<string, number>;
    const { tonReady } = await import("./battle-host.server");
    let deposits: Array<DepositRow & { first_name?: string; username?: string }> = [];
    try {
      deposits = ((await sb(`battle_deposits?status=eq.paid&select=*&order=paid_at.desc&limit=50`)) ?? []) as DepositRow[];
      const ids = [...new Set(deposits.map((d) => Number(d.tg_id)))];
      if (ids.length) {
        const names = (await sb(`battle_players?tg_id=in.(${ids.join(",")})&select=tg_id,first_name,username`)) as Array<{ tg_id: number; first_name: string; username: string }>;
        const m = new Map((names ?? []).map((n) => [Number(n.tg_id), n]));
        deposits = deposits.map((d) => ({ ...d, first_name: m.get(Number(d.tg_id))?.first_name ?? "", username: m.get(Number(d.tg_id))?.username ?? "" }));
      }
    } catch {
      deposits = [];
    }
    const referrals = await battleReferralStats();
    return { list, stats, hotWallet: tonReady(), deposits, referrals };
  });
}

async function readWithdrawal(id: number): Promise<BattleWithdrawal> {
  const rows = (await sb(`battle_withdrawals?id=eq.${id}&select=*`)) as BattleWithdrawal[];
  if (!rows?.[0]) throw new Error("Withdrawal not found");
  return rows[0];
}

async function markPaid(w: BattleWithdrawal, from: "pending" | "paying", tx: string, note = "", post?: boolean) {
  const updated = (await sb(`battle_withdrawals?id=eq.${w.id}&status=eq.${from}`, {
    method: "PATCH",
    prefer: "return=representation",
    body: { status: "paid", tx_hash: tx || null, note: note || w.note || null, resolved_at: new Date().toISOString() },
  })) as BattleWithdrawal[];
  if (!Array.isArray(updated) || !updated[0]) throw new Error("This withdrawal was already handled. Refresh the list.");
  await postProof(w, tx, post);
  const { battle } = await battleConfig();
  await notifyPlayer(
    w.tg_id,
    `🎉 <b>Your ${esc(battle.name)} withdrawal was paid!</b>\n💎 ${w.ton} TON was sent to <code>${esc(w.wallet)}</code>` +
      (tx ? `\n🔍 <a href="https://tonviewer.com/transaction/${esc(tx)}">View on Tonviewer</a>` : ""),
  );
  return updated[0];
}

/** Admin approves: pay now from the server wallet, or mark it paid after sending it yourself. */
export async function adminApproveBattleWithdrawal(id: number, mode: "auto" | "manual", txHash: string, post?: boolean) {
  return guard(async () => {
    const w = await readWithdrawal(id);
    if (w.status !== "pending") throw new Error("This withdrawal was already handled. Refresh the list.");
    if (mode === "manual") return markPaid(w, "pending", String(txHash ?? "").trim().slice(0, 200), "", post);

    const { tonReady, sendTon } = await import("./battle-host.server");
    if (!tonReady()) throw new Error("There's no server wallet. Send it yourself and use Mark paid.");
    // Lock it first so it can never be paid twice.
    const locked = (await sb(`battle_withdrawals?id=eq.${id}&status=eq.pending`, {
      method: "PATCH",
      prefer: "return=representation",
      body: { status: "paying" },
    })) as BattleWithdrawal[];
    if (!Array.isArray(locked) || !locked[0]) throw new Error("This withdrawal was already handled. Refresh the list.");
    try {
      const { battle } = await battleConfig();
      const tx = await sendTon(w.wallet, Number(w.ton), `${battle.name} payout`);
      return markPaid(w, "paying", tx, "", post);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/TON sent/i.test(msg)) {
        // The TON left the wallet; never put it back to waiting.
        return markPaid(w, "paying", "", "Sent, confirmation timed out. Check the server wallet on tonviewer.com.", post);
      }
      await sb(`battle_withdrawals?id=eq.${id}&status=eq.paying`, { method: "PATCH", body: { status: "pending" } });
      throw new Error(`Payment failed, nothing was sent: ${msg}`);
    }
  });
}

export async function adminRejectBattleWithdrawal(id: number, note: string) {
  return guard(async () => {
    const w = await readWithdrawal(id);
    const ok = await sb("rpc/battle_reject_withdrawal", { method: "POST", body: { _id: id, _note: String(note ?? "") } });
    if (ok !== true) throw new Error("This withdrawal was already handled. Refresh the list.");
    const { battle } = await battleConfig();
    await notifyPlayer(
      w.tg_id,
      `ℹ️ Your ${esc(battle.name)} withdrawal of ${w.ton} TON was not approved, and the ${fmtCoins(Number(w.coins))} TON is back in your balance.` +
        (note ? `\nReason: ${esc(String(note))}` : ""),
    );
    return { ok: true };
  });
}

/* ---------- Admin: players ---------- */

export type BattlePlayerSort = "newest" | "oldest" | "active" | "coins" | "name";

export interface BattleAdminPlayer {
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

const SORTS: Record<BattlePlayerSort, string> = {
  newest: "created_at.desc",
  oldest: "created_at.asc",
  active: "updated_at.desc",
  coins: "coins.desc",
  name: "first_name.asc",
};

function toAdminPlayer(r: Row & { created_at?: string; updated_at?: string }, day: string, adsToday: number): BattleAdminPlayer {
  const st = parseBattleState(r.state);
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

/** Everyone who opened TapStar Battle, sorted how the admin chose, with today's plays and ads. */
export async function adminBattlePlayers(sort: BattlePlayerSort, query: string, limit = 100) {
  return guard(async () => {
    const order = SORTS[sort] ?? SORTS.newest;
    const q = String(query ?? "").trim();
    let filter = "";
    if (/^\d{3,15}$/.test(q)) filter = `tg_id=eq.${q}&`;
    else {
      const clean = q.replace(/[^\p{L}\p{N}_ ]/gu, "").slice(0, 40);
      if (clean) filter = `or=(first_name.ilike.*${encodeURIComponent(clean)}*,username.ilike.*${encodeURIComponent(clean)}*)&`;
    }
    const rows = (await sb(`battle_players?${filter}select=${COLS},created_at,updated_at&order=${order}&limit=${limit}`)) as Array<
      Row & { created_at: string; updated_at: string }
    >;
    const ids = (rows ?? []).map((r) => Number(r.tg_id)).filter((n) => n > 0);
    const counts = new Map<number, number>();
    if (ids.length) {
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const uses = (await sb(`battle_ad_uses?tg_id=in.(${ids.join(",")})&created_at=gte.${encodeURIComponent(since)}&select=tg_id&limit=20000`)) as Array<{
        tg_id: number | string;
      }>;
      for (const u of uses ?? []) counts.set(Number(u.tg_id), (counts.get(Number(u.tg_id)) ?? 0) + 1);
    }
    const day = dayKey();
    return (rows ?? []).map((r) => toAdminPlayer(r, day, counts.get(Number(r.tg_id)) ?? 0));
  });
}

/** One player in detail: balance, plays per game, every ad they watched lately and their withdrawals. */
export async function adminBattlePlayerDetail(tgId: number) {
  return guard(async () => {
    const id = Math.trunc(Number(tgId));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid player ID");
    const rows = (await sb(`battle_players?tg_id=eq.${id}&select=${COLS},created_at,updated_at`)) as Array<Row & { created_at: string; updated_at: string }>;
    const r = rows?.[0];
    if (!r) throw new Error(`Player ${id} hasn't opened TapStar Battle yet.`);
    const ads = ((await sb(`battle_ad_uses?tg_id=eq.${id}&select=game,created_at&order=created_at.desc&limit=2000`)) ?? []) as Array<{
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
    const withdrawals = (await sb(`battle_withdrawals?tg_id=eq.${id}&select=*&order=created_at.desc&limit=20`)) as BattleWithdrawal[];
    const day = dayKey();
    const st = parseBattleState(r.state);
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
export async function adminSetBattleNamePermission(tgId: number, enabled: boolean) {
  return guard(async () => {
    const id = Math.trunc(Number(tgId));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid player ID");
    const rows = await sb(`battle_players?tg_id=eq.${id}`, {
      method: "PATCH", prefer: "return=representation",
      body: { allow_withdrawal_name_change: enabled === true },
    }) as Array<{ tg_id: number; allow_withdrawal_name_change: boolean }>;
    if (!rows?.[0]) throw new Error("Player not found");
    return { tg_id: id, enabled: rows[0].allow_withdrawal_name_change === true };
  });
}

/** Admin controls whether a player may have multiple pending Battle withdrawals. */
export async function adminSetBattleMultiWithdrawalPermission(tgId: number, enabled: boolean) {
  return guard(async () => {
    const id = Math.trunc(Number(tgId));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid player ID");
    const rows = await sb(`battle_players?tg_id=eq.${id}`, {
      method: "PATCH", prefer: "return=representation",
      body: { allow_multiple_withdrawals: enabled === true },
    }) as Array<{ tg_id: number; allow_multiple_withdrawals: boolean }>;
    if (!rows?.[0]) throw new Error("Player not found");
    return { tg_id: id, enabled: rows[0].allow_multiple_withdrawals === true };
  });
}

/** Admin: add or remove coins for one player. */
export async function adminAdjustBattleCoins(tgId: number, delta: number) {
  return guard(async () => {
    const id = Math.trunc(Number(tgId));
    const d = Math.trunc(Number(delta));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid player ID");
    if (!Number.isFinite(d) || d === 0) throw new Error("Enter a TON amount");
    for (let attempt = 0; attempt < 6; attempt++) {
      const row = await readRow(id);
      if (!row) throw new Error(`Player ${id} hasn't opened TapStar Battle yet.`);
      const v = Number(row.version) || 0;
      const coins = Math.max(0, (Number(row.coins) || 0) + d);
      const updated = (await sb(`battle_players?tg_id=eq.${id}&version=eq.${v}`, {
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
  /** Already has a TapStar Battle account. */
  inBattle: boolean;
  battleCoins: number;
}

/** Search the main TapStar players, showing who already plays TapStar Battle. */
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
    const inBattle = new Map<number, number>();
    if (ids.length) {
      const battleRows = ((await sb(`battle_players?tg_id=in.(${ids.join(",")})&select=tg_id,coins`)) ?? []) as Array<{ tg_id: number; coins: number }>;
      for (const r of battleRows) inBattle.set(Number(r.tg_id), Number(r.coins) || 0);
    }
    return rows.map<TurtlePlayerPick>((r) => ({
      tg_id: Number(r.tg_id),
      name: r.first_name || r.username || `Player ${r.tg_id}`,
      username: r.username || "",
      inBattle: inBattle.has(Number(r.tg_id)),
      battleCoins: inBattle.get(Number(r.tg_id)) ?? 0,
    }));
  });
}

/** Give a TapStar player a TapStar Battle account, the same as opening Battle would (welcome bonus included). */
export async function adminAddTurtlePlayerToBattle(tgId: number) {
  return guard(async () => {
    const id = Math.trunc(Number(tgId));
    if (!Number.isSafeInteger(id) || id === 0) throw new Error("Invalid player ID");
    const existing = await readRow(id);
    if (existing) return { added: false, name: existing.first_name || existing.username || `Player ${id}`, coins: Number(existing.coins) || 0 };
    const rows = ((await sb(`profiles?telegram_id=eq.${id}&select=username,first_name`)) ?? []) as Array<{ username?: string | null; first_name?: string | null }>;
    const p = rows[0];
    if (!p) throw new Error(`No TapStar player with ID ${id}.`);
    const { battle } = await battleConfig();
    const row = await ensureRow({ id, username: p.username ?? "", first_name: p.first_name ?? "Player" } as TgUser, battle);
    return { added: true, name: row.first_name || row.username || `Player ${id}`, coins: Number(row.coins) || 0 };
  });
}

/** The wallet a player used last, from Battle or the main app, to fill in for the admin. */
export async function adminLastWallet(tgId: number) {
  return guard(async () => {
    const id = Math.trunc(Number(tgId));
    if (!Number.isSafeInteger(id) || id === 0) throw new Error("Invalid player ID");
    const row = await readRow(id);
    const [battleW, turtleW] = await Promise.allSettled([
      sb(`battle_withdrawals?tg_id=eq.${id}&select=wallet&order=created_at.desc&limit=1`) as Promise<Array<{ wallet: string }>>,
      sb(`profiles?telegram_id=eq.${id}&select=address:ton_wallet`) as Promise<Array<{ address: string | null }>>,
    ]);
    const wallet =
      (battleW.status === "fulfilled" && battleW.value?.[0]?.wallet) || (turtleW.status === "fulfilled" && turtleW.value?.[0]?.address) || "";
    return {
      inBattle: !!row,
      name: row ? row.first_name || row.username || `Player ${id}` : "",
      coins: row ? Number(row.coins) || 0 : 0,
      wallet,
    };
  });
}

/** Admin requests a withdrawal for a player: the coins come off their balance and it waits for approval like any other. */
export async function adminRequestBattleWithdrawalFor(tgId: number, coinsRaw: number, walletRaw: string) {
  return guard(async () => {
    const id = Math.trunc(Number(tgId));
    if (!Number.isSafeInteger(id) || id === 0) throw new Error("Invalid player ID");
    const { battle } = await battleConfig();
    const coins = Math.floor(Number(coinsRaw));
    if (!Number.isFinite(coins) || coins < battle.minWithdrawCoins) {
      throw new Error(`The minimum withdrawal is ${fmtCoins(battle.minWithdrawCoins)} TON.`);
    }
    const wallet = String(walletRaw ?? "").trim();
    if (!looksLikeTonAddress(wallet)) throw new Error("That doesn't look like a TON wallet address. Please check it.");
    const ton = coinsToTon(coins, battle.coinsPerTon);
    if (ton <= 0) throw new Error("This amount is too small to send.");
    const row = await readRow(id);
    if (!row) throw new Error(`Player ${id} isn't in TapStar Battle yet. Add them first.`);
    if ((Number(row.coins) || 0) < coins) {
      throw new Error(`${row.first_name || "This player"} only has ${fmtCoins(Number(row.coins) || 0)} TON.`);
    }
    let wid: number;
    try {
      wid = Number(await sb("rpc/battle_request_withdrawal", { method: "POST", body: { _tg: id, _coins: coins, _ton: ton, _wallet: wallet } }));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/already have a withdrawal waiting/i.test(msg)) throw new Error("This player already has a withdrawal waiting. Approve or reject that one first.");
      throw e;
    }
    await sb(`battle_withdrawals?id=eq.${wid}`, { method: "PATCH", prefer: "return=minimal", body: { note: "Requested by admin" } }).catch(() => null);
    await notifyPlayer(
      id,
      `💎 <b>A ${esc(battle.name)} withdrawal was started for you</b>\n<b>${ton} TON</b> to <code>${esc(wallet)}</code>.\nYou'll get a message when it's paid.`,
    );
    const after = await readRow(id);
    return { id: wid, ton, coins, left: Number(after?.coins) || 0, name: row.first_name || row.username || `Player ${id}` };
  });
}

/* ---------- App tasks ---------- */

/** Pays the coins of a finished App task (see tasklink.server.ts) into this player's Battle balance. */
export async function creditAppTaskCoins(u: TgUser, coins: number): Promise<void> {
  const { battle: cfg } = await battleConfig();
  const row = await ensureRow(u, cfg);
  const after = await creditCoins(u, row, (s) => ({ coins, state: s }));
  if (!after) throw new Error("Couldn't change the balance. Please try again.");
}

