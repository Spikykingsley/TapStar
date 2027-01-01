// TapStar Arcade actions the browser can call. The server checks the login, the ad and the rules.
import { createServerFn } from "@tanstack/react-start";
import { ARCADE_GAME_IDS, startParamOf, bonusLeft, playBonusLeft, playsLeftToday, sponsorLeft, arcadeAdNetworks, normalizeArcade, type ArcadeConfig, type ArcadeGameId } from "./arcade";
import type { ArcadeAdProof, ArcadePlayerSort, ArcadePlayerView, ArcadeWithdrawal } from "./arcade.server";
import { dayKey, weekKey, prevWeekKey, isWeekKey } from "./arcade-day";

async function user(initData: string) {
  const { requireUser } = await import("./arcade-host.server");
  return requireUser(initData);
}

/** What the player's screen needs: settings players may see, their balance and withdrawals. */
export const getArcadeHome = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => d)
  .handler(async ({ data }) => {
    const s = await import("./arcade.server");
    const { app, arcade } = await s.arcadeConfig();
    // Arcade uses its own ad blocks (see arcadeAdNetworks). With none set, Arcade is ad-free.
    const nets = arcadeAdNetworks(app, arcade);
    const ads = {
      enabled: nets.on,
      adsgramEnabled: !!nets.adsgramBlockId,
      adsgramBlockId: nets.adsgramBlockId,
      monetagEnabled: !!nets.monetagZoneId,
      monetagZoneId: nets.monetagZoneId,
    };
    const publicCfg = { ...arcade, botId: "", adsgramRewardKey: "", topup: { ...arcade.topup, wallet: "" } };
    const topupOpen = arcade.topup.enabled && !!s.arcadeTopupWallet(app, arcade);
    // Payout proofs everyone can see (also before signing in).
    let payouts: import("./arcade.server").ArcadePublicPayout[] = [];
    if (arcade.proofs.enabled && arcade.proofs.showPublic) {
      try {
        payouts = await s.publicArcadePayouts(500, app);
      } catch {
        payouts = [];
      }
    }
    let ticker: import("./arcade.server").ArcadeTickerItem[] = [];
    try {
      ticker = await s.arcadeWithdrawTicker(20);
    } catch {
      ticker = [];
    }
    const proofs = {
      ticker,
      showBanner: arcade.proofs.enabled && arcade.proofs.showBanner,
      showPublic: arcade.proofs.enabled && arcade.proofs.showPublic,
      channelUrl: s.arcadeProofUrl(app, arcade),
      payouts,
    };
    const none: {
      player: ArcadePlayerView | null;
      withdrawals: ArcadeWithdrawal[];
      playsLeft: Record<ArcadeGameId, number | null> | null;
      bonusLeft: number | null;
      playBonusLeft: number | null;
      sponsorLeft: number | null;
      topups: Awaited<ReturnType<typeof import("./arcade.server").playerTopups>>;
      referrals: import("./arcade.server").ArcadeReferralView | null;
      /** The player's best score in each game this week. */
      bests: Partial<Record<ArcadeGameId, number>> | null;
    } = {
      player: null,
      withdrawals: [],
      playsLeft: null,
      bonusLeft: null,
      playBonusLeft: null,
      sponsorLeft: null,
      topups: [],
      referrals: null,
      bests: null,
    };
    if (!data.initData) return { config: publicCfg, ads, proofs, topupOpen, ...none, day: dayKey(), serverNow: Date.now() };
    const u = await user(data.initData);
    // The invite code comes from Telegram's signed login data, so it can't be faked.
    const player = await s.loadArcadePlayer(u, arcade, startParamOf(data.initData));
    const referrals = await s.arcadeReferrals(u.id, arcade);
    const withdrawals = await s.playerWithdrawals(u.id);
    const topups = await s.playerTopups(u.id).catch(() => []);
    const bests = arcade.leaderboard.enabled ? await s.arcadeBests(u.id).catch(() => ({}) as Partial<Record<ArcadeGameId, number>>) : ({} as Partial<Record<ArcadeGameId, number>>);
    const day = dayKey();
    const playsLeft = {} as Record<ArcadeGameId, number | null>;
    for (const id of ARCADE_GAME_IDS) playsLeft[id] = playsLeftToday(arcade, player.state, id, day);
    return {
      config: publicCfg,
      ads,
      proofs,
      topupOpen,
      ...none,
      topups,
      referrals,
      bests,
      player: player as ArcadePlayerView | null,
      withdrawals,
      playsLeft: playsLeft as Record<ArcadeGameId, number | null> | null,
      bonusLeft: bonusLeft(arcade, player.state, day),
      playBonusLeft: playBonusLeft(arcade, player.state, day),
      sponsorLeft: sponsorLeft(arcade, player.state, day),
      day,
      serverNow: Date.now(),
    };
  });

/** The latest real paid withdrawals for the moving ticker, refreshed while the page is open. */
export const getArcadeTicker = createServerFn({ method: "POST" }).handler(async () => {
  const { arcadeWithdrawTicker } = await import("./arcade.server");
  try {
    return await arcadeWithdrawTicker(20);
  } catch {
    return [];
  }
});

/** Opens a Monetag ad session for one Arcade play. */
export const startArcadeAd = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { openArcadeMonetag } = await import("./arcade.server");
    return openArcadeMonetag(u);
  });

/** Starts a free game (after its ads). The coins come when the score is sent. */
export const startArcadeGame = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game: ArcadeGameId; ad?: ArcadeAdProof }) => d)
  .handler(async ({ data }) => {
    if (!ARCADE_GAME_IDS.includes(data.game)) throw new Error("Unknown game");
    const u = await user(data.initData);
    const { startArcadeRun } = await import("./arcade.server");
    return startArcadeRun(u, data.game, cleanProof(data.ad));
  });

/** Challenge: puts in part of the balance and starts a game with a target score. */
export const startArcadeChallengeFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game: ArcadeGameId; stake: number }) => d)
  .handler(async ({ data }) => {
    if (!ARCADE_GAME_IDS.includes(data.game)) throw new Error("Unknown game");
    const u = await user(data.initData);
    const { startArcadeChallenge } = await import("./arcade.server");
    return startArcadeChallenge(u, data.game, Number(data.stake));
  });

/** The game ended: sends the score, gets the coins and the week's best. */
export const finishArcadeGame = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; runId: string; score: number }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const runId = String(data.runId ?? "");
    if (!/^[a-f0-9]{16,40}$/.test(runId)) throw new Error("Unknown game");
    const { finishArcadeRun } = await import("./arcade.server");
    return finishArcadeRun(u, runId, Number(data.score));
  });

/** This week's leaderboard for one game (anyone may see it; names are shortened). */
export const getArcadeBoard = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game: ArcadeGameId; last?: boolean }) => d)
  .handler(async ({ data }) => {
    if (!ARCADE_GAME_IDS.includes(data.game)) throw new Error("Unknown game");
    let me: number | null = null;
    if (data.initData) {
      try {
        me = (await user(data.initData)).id;
      } catch {
        me = null;
      }
    }
    const { arcadeBoard } = await import("./arcade.server");
    const week = data.last ? prevWeekKey(weekKey()) : weekKey();
    return arcadeBoard(data.game, me, week);
  });

/** Buy coins with TON: makes the order the player then pays from their wallet. */
export const createArcadeTopupOrder = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; ton: number }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { createArcadeTopup } = await import("./arcade.server");
    return createArcadeTopup(u, Number(data.ton));
  });

export const checkArcadeTopupOrder = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; memo: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { checkArcadeTopup } = await import("./arcade.server");
    return checkArcadeTopup(u, String(data.memo ?? ""));
  });

function cleanProof(ad: ArcadeAdProof | undefined): ArcadeAdProof | undefined {
  const u = ad && ad.provider !== "none" && (ad as { unconfirmed?: unknown }).unconfirmed === true ? { unconfirmed: true as const } : {};
  return ad?.provider === "monetag"
    ? { provider: "monetag", ymid: String(ad.ymid ?? ""), ...u }
    : ad?.provider === "adsgram"
      ? { provider: "adsgram", clicked: ad.clicked === true, ...u }
      : ad
        ? { provider: "none" }
        : undefined;
}

/** "Watch ads" button: one optional ad for coins. */
export const watchArcadeBonusAd = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; ad: ArcadeAdProof }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { watchBonusAd } = await import("./arcade.server");
    return watchBonusAd(u, cleanProof(data.ad) ?? { provider: "none" });
  });

/** Game bonus: one optional ad for extra plays of a game. */
export const watchArcadePlayBonus = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game: ArcadeGameId; ad: ArcadeAdProof }) => d)
  .handler(async ({ data }) => {
    if (!ARCADE_GAME_IDS.includes(data.game)) throw new Error("Unknown game");
    const u = await user(data.initData);
    const { watchPlayBonus } = await import("./arcade.server");
    return watchPlayBonus(u, data.game, cleanProof(data.ad) ?? { provider: "none" });
  });

export const startArcadeTaskFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; id: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { startArcadeTask } = await import("./arcade.server");
    return startArcadeTask(u, String(data.id ?? ""));
  });

export const claimArcadeTaskFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; id: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { claimArcadeTask } = await import("./arcade.server");
    return claimArcadeTask(u, String(data.id ?? ""));
  });

export const claimArcadeSponsorFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { claimArcadeSponsor } = await import("./arcade.server");
    return claimArcadeSponsor(u);
  });

export const requestArcadeWithdraw = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; coins: number; wallet: string; displayName?: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { requestArcadeWithdrawal } = await import("./arcade.server");
    return requestArcadeWithdrawal(u, Number(data.coins), String(data.wallet ?? ""), String(data.displayName ?? ""));
  });

/* ---------- Admin ---------- */

async function admin(passcode: string, initData: string) {
  const { checkAdmin } = await import("./arcade-host.server");
  await checkAdmin(passcode, initData);
}

export const adminGetArcade = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; status?: "waiting" | "paid" | "rejected" | "all" }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const s = await import("./arcade.server");
    const { arcade } = await s.arcadeConfig();
    let overview: Awaited<ReturnType<typeof s.adminArcadeOverview>> | null = null;
    let dbError = "";
    try {
      overview = await s.adminArcadeOverview(data.status ?? "waiting");
    } catch (e) {
      dbError = e instanceof Error ? e.message : String(e);
    }
    const { monetagPostbackToken } = await import("./arcade-host.server");
    return { config: arcade, overview, dbError, monetagPostbackToken: monetagPostbackToken() };
  });

export const adminArcadeTasks = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminArcadeTaskStats } = await import("./arcade.server");
    return adminArcadeTaskStats();
  });

export const adminSaveArcade = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; arcade: ArcadeConfig }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { readStoredConfig, writeConfig } = await import("./arcade-host.server");
    const current = await readStoredConfig();
    const arcade = normalizeArcade(data.arcade);
    await writeConfig({ ...current, arcade });
    return { config: arcade };
  });

export const adminArcadeDecide = createServerFn({ method: "POST" })
  .inputValidator(
    (d: { passcode: string; initData: string; id: number; action: "pay" | "paid" | "reject"; txHash?: string; note?: string; post?: boolean | undefined }) => d,
  )
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const s = await import("./arcade.server");
    const id = Math.trunc(Number(data.id));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid withdrawal");
    if (data.action === "reject") return s.adminRejectArcadeWithdrawal(id, String(data.note ?? ""));
    await s.adminApproveArcadeWithdrawal(
      id,
      data.action === "pay" ? "auto" : "manual",
      String(data.txHash ?? ""),
      typeof data.post === "boolean" ? data.post : undefined,
    );
    return { ok: true };
  });

export const adminArcadeSetNamePermission = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; enabled: boolean }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminSetArcadeNamePermission } = await import("./arcade.server");
    return adminSetArcadeNamePermission(Number(data.tgId), data.enabled === true);
  });

export const adminArcadeSetMultiWithdrawalPermission = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; enabled: boolean }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminSetArcadeMultiWithdrawalPermission } = await import("./arcade.server");
    return adminSetArcadeMultiWithdrawalPermission(Number(data.tgId), data.enabled === true);
  });

export const adminArcadeAdjust = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; delta: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminAdjustArcadeCoins } = await import("./arcade.server");
    return adminAdjustArcadeCoins(Number(data.tgId), Number(data.delta));
  });

export const adminArcadePlayersList = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; sort: ArcadePlayerSort; query?: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminArcadePlayers } = await import("./arcade.server");
    const sort = (["newest", "oldest", "active", "coins", "name"] as const).includes(data.sort) ? data.sort : "newest";
    return adminArcadePlayers(sort, String(data.query ?? ""));
  });

export const adminArcadePlayerInfo = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminArcadePlayerDetail } = await import("./arcade.server");
    return adminArcadePlayerDetail(Number(data.tgId));
  });

export const adminFindTurtlePlayersFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; query: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminFindTurtlePlayers } = await import("./arcade.server");
    return adminFindTurtlePlayers(String(data.query ?? ""));
  });

export const adminAddTurtlePlayerFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminAddTurtlePlayerToArcade } = await import("./arcade.server");
    return adminAddTurtlePlayerToArcade(Number(data.tgId));
  });

export const adminArcadeLastWalletFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminLastWallet } = await import("./arcade.server");
    return adminLastWallet(Number(data.tgId));
  });

export const adminArcadeWithdrawForFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; coins: number; wallet: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminRequestArcadeWithdrawalFor } = await import("./arcade.server");
    return adminRequestArcadeWithdrawalFor(Number(data.tgId), Number(data.coins), String(data.wallet ?? ""));
  });

/** Admin: last week's and this week's prize status. */
export const adminArcadeWeeks = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminArcadeWeekStatus } = await import("./arcade.server");
    const now = weekKey();
    const last = prevWeekKey(now);
    let lastStatus: Awaited<ReturnType<typeof adminArcadeWeekStatus>> | null = null;
    let error = "";
    try {
      lastStatus = await adminArcadeWeekStatus(last);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    return { current: now, last, lastStatus, error };
  });

/** Admin: pays a finished week's leaderboard prizes (once). */
export const adminArcadeAwardWeekFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; week: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    if (!isWeekKey(data.week)) throw new Error("Unknown week");
    const { adminAwardArcadeWeek } = await import("./arcade.server");
    return adminAwardArcadeWeek(data.week);
  });
