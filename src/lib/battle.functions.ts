// Battle (TapStar Battle) actions the browser can call. The server checks the login, the ad and the rules.
import { createServerFn } from "@tanstack/react-start";
import { BATTLE_GAME_IDS, startParamOf, bonusLeft, playBonusLeft, playsLeftToday, sponsorLeft, battleAdNetworks, normalizeBattle, type BattleChoice, type BattleConfig, type BattleGameId } from "./battle";
import type { BattleAdProof, BattlePlayerSort, BattlePlayerView, BattleWithdrawal } from "./battle.server";
import { dayKey } from "./battle-day";
import type { ArenaGame, ArenaSide } from "./battle-arena";

async function user(initData: string) {
  const { requireUser } = await import("./battle-host.server");
  return requireUser(initData);
}

/** What the player's screen needs: settings players may see, their balance and withdrawals. */
export const getBattleHome = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => d)
  .handler(async ({ data }) => {
    const s = await import("./battle.server");
    const { app, battle } = await s.battleConfig();
    // Battle uses its own ad blocks (see battleAdNetworks). With none set, Battle is ad-free.
    const nets = battleAdNetworks(app, battle);
    const ads = {
      enabled: nets.on,
      adsgramEnabled: !!nets.adsgramBlockId,
      adsgramBlockId: nets.adsgramBlockId,
      monetagEnabled: !!nets.monetagZoneId,
      monetagZoneId: nets.monetagZoneId,
    };
    const publicCfg = {
      ...battle,
      botId: "",
      predictorBotId: "",
      adsgramRewardKey: "",
      topup: { ...battle.topup, wallet: "" },
    };
    const topupOpen = battle.topup.enabled && !!s.battleTopupWallet(app, battle);
    // Payout proofs everyone can see (also before signing in).
    let payouts: import("./battle.server").BattlePublicPayout[] = [];
    if (battle.proofs.enabled && battle.proofs.showPublic) {
      try {
        payouts = await s.publicBattlePayouts(500, app);
      } catch {
        payouts = [];
      }
    }
    let ticker: import("./battle.server").BattleTickerItem[] = [];
    try {
      ticker = await s.battleWithdrawTicker(500);
    } catch {
      ticker = [];
    }
    const proofs = {
      ticker,
      showBanner: battle.proofs.enabled && battle.proofs.showBanner,
      showPublic: battle.proofs.enabled && battle.proofs.showPublic,
      channelUrl: s.battleProofUrl(app, battle),
      payouts,
    };
    const none: {
      player: BattlePlayerView | null;
      withdrawals: BattleWithdrawal[];
      playsLeft: Record<BattleGameId, number | null> | null;
      bonusLeft: number | null;
      playBonusLeft: number | null;
      sponsorLeft: number | null;
      topups: Awaited<ReturnType<typeof import("./battle.server").playerTopups>>;
      referrals: import("./battle.server").BattleReferralView | null;
    } = {
      player: null,
      withdrawals: [],
      playsLeft: null,
      bonusLeft: null,
      playBonusLeft: null,
      sponsorLeft: null,
      topups: [],
      referrals: null,
    };
    if (!data.initData) return { config: publicCfg, ads, proofs, topupOpen, ...none, day: dayKey(), serverNow: Date.now() };
    const u = await user(data.initData);
    // The invite code comes from Telegram's signed login data, so it can't be faked.
    const player = await s.loadBattlePlayer(u, battle, startParamOf(data.initData));
    const referrals = await s.battleReferrals(u.id, battle);
    const withdrawals = await s.playerWithdrawals(u.id);
    const topups = await s.playerTopups(u.id).catch(() => []);
    const day = dayKey();
    const playsLeft = {} as Record<BattleGameId, number | null>;
    for (const id of BATTLE_GAME_IDS) playsLeft[id] = playsLeftToday(battle, player.state, id, day);
    return {
      config: publicCfg,
      ads,
      proofs,
      topupOpen,
      ...none,
      topups,
      referrals,
      player: player as BattlePlayerView | null,
      withdrawals,
      playsLeft: playsLeft as Record<BattleGameId, number | null> | null,
      bonusLeft: bonusLeft(battle, player.state, day),
      playBonusLeft: playBonusLeft(battle, player.state, day),
      sponsorLeft: sponsorLeft(battle, player.state, day),
      day,
      serverNow: Date.now(),
    };
  });

/** The latest real paid withdrawals for the moving ticker, refreshed while the page is open. */
export const getBattleTicker = createServerFn({ method: "POST" }).handler(async () => {
  const { battleWithdrawTicker } = await import("./battle.server");
  try {
    return { items: await battleWithdrawTicker(500), serverNow: Date.now() };
  } catch {
    return { items: [], serverNow: Date.now() };
  }
});

/** Opens a Monetag ad session for one Battle play. */
export const startBattleAd = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { openBattleMonetag } = await import("./battle.server");
    return openBattleMonetag(u);
  });

export const createBattleTopupOrder = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; ton: number }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { createBattleTopup } = await import("./battle.server");
    return createBattleTopup(u, Number(data.ton));
  });

export const checkBattleTopupOrder = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; memo: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { checkBattleTopup } = await import("./battle.server");
    return checkBattleTopup(u, String(data.memo ?? ""));
  });

function cleanProof(ad: BattleAdProof | undefined): BattleAdProof | undefined {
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
export const watchBattleBonusAd = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; ad: BattleAdProof }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { watchBonusAd } = await import("./battle.server");
    return watchBonusAd(u, cleanProof(data.ad) ?? { provider: "none" });
  });

/** Game bonus: one optional ad for extra plays of a game. */
export const startBattleTaskFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; id: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { startBattleTask } = await import("./battle.server");
    return startBattleTask(u, String(data.id ?? ""));
  });

export const claimBattleTaskFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; id: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { claimBattleTask } = await import("./battle.server");
    return claimBattleTask(u, String(data.id ?? ""));
  });

export const claimBattleSponsorFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { claimBattleSponsor } = await import("./battle.server");
    return claimBattleSponsor(u);
  });

export const requestBattleWithdraw = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; coins: number; wallet: string; displayName?: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { requestBattleWithdrawal } = await import("./battle.server");
    return requestBattleWithdrawal(u, Number(data.coins), String(data.wallet ?? ""), String(data.displayName ?? ""));
  });

/* ---------- Admin ---------- */

async function admin(passcode: string, initData: string) {
  const { checkAdmin } = await import("./battle-host.server");
  await checkAdmin(passcode, initData);
}

export const adminGetBattle = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; status?: "waiting" | "paid" | "rejected" | "all" }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const s = await import("./battle.server");
    const { battle } = await s.battleConfig();
    let overview: Awaited<ReturnType<typeof s.adminBattleOverview>> | null = null;
    let dbError = "";
    try {
      overview = await s.adminBattleOverview(data.status ?? "waiting");
    } catch (e) {
      dbError = e instanceof Error ? e.message : String(e);
    }
    const { arenaStats } = await import("./battle-arena.server");
    const arena = await arenaStats();
    const { monetagPostbackToken } = await import("./battle-host.server");
    return { config: battle, overview, dbError, arena, monetagPostbackToken: monetagPostbackToken() };
  });

export const adminBattleTasks = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminBattleTaskStats } = await import("./battle.server");
    return adminBattleTaskStats();
  });

export const adminSaveBattle = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; battle: BattleConfig }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { readStoredConfig, writeConfig } = await import("./battle-host.server");
    const current = await readStoredConfig();
    const battle = normalizeBattle(data.battle);
    await writeConfig({ ...current, battle });
    return { config: battle };
  });

export const adminBattleDecide = createServerFn({ method: "POST" })
  .inputValidator(
    (d: { passcode: string; initData: string; id: number; action: "pay" | "paid" | "reject"; txHash?: string; note?: string; post?: boolean | undefined }) => d,
  )
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const s = await import("./battle.server");
    const id = Math.trunc(Number(data.id));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid withdrawal");
    if (data.action === "reject") return s.adminRejectBattleWithdrawal(id, String(data.note ?? ""));
    await s.adminApproveBattleWithdrawal(
      id,
      data.action === "pay" ? "auto" : "manual",
      String(data.txHash ?? ""),
      typeof data.post === "boolean" ? data.post : undefined,
    );
    return { ok: true };
  });

export const adminBattleSetNamePermission = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; enabled: boolean }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminSetBattleNamePermission } = await import("./battle.server");
    return adminSetBattleNamePermission(Number(data.tgId), data.enabled === true);
  });

export const adminBattleSetMultiWithdrawalPermission = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; enabled: boolean }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminSetBattleMultiWithdrawalPermission } = await import("./battle.server");
    return adminSetBattleMultiWithdrawalPermission(Number(data.tgId), data.enabled === true);
  });

export const adminBattleAdjust = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; delta: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminAdjustBattleCoins } = await import("./battle.server");
    return adminAdjustBattleCoins(Number(data.tgId), Number(data.delta));
  });

export const adminBattlePlayersList = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; sort: BattlePlayerSort; query?: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminBattlePlayers } = await import("./battle.server");
    const sort = (["newest", "oldest", "active", "coins", "name"] as const).includes(data.sort) ? data.sort : "newest";
    return adminBattlePlayers(sort, String(data.query ?? ""));
  });

export const adminBattlePlayerInfo = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminBattlePlayerDetail } = await import("./battle.server");
    return adminBattlePlayerDetail(Number(data.tgId));
  });

export const adminFindTurtlePlayersFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; query: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminFindTurtlePlayers } = await import("./battle.server");
    return adminFindTurtlePlayers(String(data.query ?? ""));
  });

export const adminAddTurtlePlayerFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminAddTurtlePlayerToBattle } = await import("./battle.server");
    return adminAddTurtlePlayerToBattle(Number(data.tgId));
  });

export const adminBattleLastWalletFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminLastWallet } = await import("./battle.server");
    return adminLastWallet(Number(data.tgId));
  });

export const adminBattleWithdrawForFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; coins: number; wallet: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminRequestBattleWithdrawalFor } = await import("./battle.server");
    return adminRequestBattleWithdrawalFor(Number(data.tgId), Number(data.coins), String(data.wallet ?? ""));
  });

/* ---------- PvP Battle and Ice vs Fire ---------- */

const posInt = (v: unknown) => {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n <= 0) throw new Error("Invalid number.");
  return n;
};

const gameOf = (v: unknown): ArenaGame => (v === "icefire" ? "icefire" : "pvp");

/** Everything one game's screen shows. Players poll it about once a second. */
export const battleLiveFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game: ArenaGame }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const s = await import("./battle.server");
    const { battle } = await s.battleConfig();
    const { arenaLive } = await import("./battle-arena.server");
    return arenaLive(u, battle, gameOf(data.game));
  });

export const battleJoinFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game: ArenaGame; round: number; side: ArenaSide; stake: number }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const s = await import("./battle.server");
    const { battle } = await s.battleConfig();
    const game = gameOf(data.game);
    const side: ArenaSide = game === "pvp" ? "pvp" : data.side === "fire" ? "fire" : "ice";
    const { arenaJoin } = await import("./battle-arena.server");
    return arenaJoin(u, battle, game, posInt(data.round), side, posInt(data.stake));
  });

export const battleLeaveFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; round: number }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { arenaLeave } = await import("./battle-arena.server");
    return arenaLeave(u, posInt(data.round));
  });

export const battleMyRoundsFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { arenaMyRounds } = await import("./battle-arena.server");
    return arenaMyRounds(u);
  });

export const battleRoundProofFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; round: number }) => d)
  .handler(async ({ data }) => {
    await user(data.initData);
    const { arenaRoundProof } = await import("./battle-arena.server");
    return arenaRoundProof(posInt(data.round));
  });
