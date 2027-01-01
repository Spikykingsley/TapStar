// Aviator (Lucky Pilot) actions the browser can call. The server checks the login, the ad and the rules.
import { createServerFn } from "@tanstack/react-start";
import { AVIATOR_GAME_IDS, startParamOf, bonusLeft, playBonusLeft, playsLeftToday, sponsorLeft, aviatorAdNetworks, normalizeAviator, type AviatorChoice, type AviatorConfig, type AviatorGameId } from "./aviator";
import type { AviatorAdProof, AviatorPlayerSort, AviatorPlayerView, AviatorWithdrawal } from "./aviator.server";
import { dayKey } from "./aviator-day";

async function user(initData: string) {
  const { requireUser } = await import("./aviator-host.server");
  return requireUser(initData);
}

/** What the player's screen needs: settings players may see, their balance and withdrawals. */
export const getAviatorHome = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => d)
  .handler(async ({ data }) => {
    const s = await import("./aviator.server");
    const { app, aviator } = await s.aviatorConfig();
    // Aviator uses its own ad blocks (see aviatorAdNetworks). With none set, Aviator is ad-free.
    const nets = aviatorAdNetworks(app, aviator);
    const ads = {
      enabled: nets.on,
      adsgramEnabled: !!nets.adsgramBlockId,
      adsgramBlockId: nets.adsgramBlockId,
      monetagEnabled: !!nets.monetagZoneId,
      monetagZoneId: nets.monetagZoneId,
    };
    const publicCfg = {
      ...aviator,
      botId: "",
      predictorBotId: "",
      adsgramRewardKey: "",
      topup: { ...aviator.topup, wallet: "" },
      // Players never see how hard each plane is set.
      flight: { ...aviator.flight, planes: aviator.flight.planes.map((p) => ({ ...p, difficulty: "normal" as const })) },
    };
    const topupOpen = aviator.topup.enabled && !!s.aviatorTopupWallet(app, aviator);
    // Payout proofs everyone can see (also before signing in).
    let payouts: import("./aviator.server").AviatorPublicPayout[] = [];
    if (aviator.proofs.enabled && aviator.proofs.showPublic) {
      try {
        payouts = await s.publicAviatorPayouts(500, app);
      } catch {
        payouts = [];
      }
    }
    let ticker: import("./aviator.server").AviatorTickerItem[] = [];
    try {
      ticker = await s.aviatorWithdrawTicker(500);
    } catch {
      ticker = [];
    }
    const proofs = {
      ticker,
      showBanner: aviator.proofs.enabled && aviator.proofs.showBanner,
      showPublic: aviator.proofs.enabled && aviator.proofs.showPublic,
      channelUrl: s.aviatorProofUrl(app, aviator),
      payouts,
    };
    const none: {
      player: AviatorPlayerView | null;
      withdrawals: AviatorWithdrawal[];
      playsLeft: Record<AviatorGameId, number | null> | null;
      bonusLeft: number | null;
      playBonusLeft: number | null;
      sponsorLeft: number | null;
      topups: Awaited<ReturnType<typeof import("./aviator.server").playerTopups>>;
      referrals: import("./aviator.server").AviatorReferralView | null;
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
    const player = await s.loadAviatorPlayer(u, aviator, startParamOf(data.initData));
    const referrals = await s.aviatorReferrals(u.id, aviator);
    const withdrawals = await s.playerWithdrawals(u.id);
    const topups = await s.playerTopups(u.id).catch(() => []);
    const day = dayKey();
    const playsLeft = {} as Record<AviatorGameId, number | null>;
    for (const id of AVIATOR_GAME_IDS) playsLeft[id] = playsLeftToday(aviator, player.state, id, day);
    return {
      config: publicCfg,
      ads,
      proofs,
      topupOpen,
      ...none,
      topups,
      referrals,
      player: player as AviatorPlayerView | null,
      withdrawals,
      playsLeft: playsLeft as Record<AviatorGameId, number | null> | null,
      bonusLeft: bonusLeft(aviator, player.state, day),
      playBonusLeft: playBonusLeft(aviator, player.state, day),
      sponsorLeft: sponsorLeft(aviator, player.state, day),
      day,
      serverNow: Date.now(),
    };
  });

/** The latest real paid withdrawals for the moving ticker, refreshed while the page is open. */
export const getAviatorTicker = createServerFn({ method: "POST" }).handler(async () => {
  const { aviatorWithdrawTicker } = await import("./aviator.server");
  try {
    return { items: await aviatorWithdrawTicker(500), serverNow: Date.now() };
  } catch {
    return { items: [], serverNow: Date.now() };
  }
});

/** Opens a Monetag ad session for one Aviator play. */
export const startAviatorAd = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { openAviatorMonetag } = await import("./aviator.server");
    return openAviatorMonetag(u);
  });

export const playAviatorGame = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game: AviatorGameId; choice?: AviatorChoice; ad?: AviatorAdProof }) => d)
  .handler(async ({ data }) => {
    if (!AVIATOR_GAME_IDS.includes(data.game)) throw new Error("Unknown game");
    const u = await user(data.initData);
    const { playAviator } = await import("./aviator.server");
    const choice: AviatorChoice = {};
    if (data.choice?.side === "heads" || data.choice?.side === "tails") choice.side = data.choice.side;
    if (Number.isInteger(data.choice?.box)) choice.box = Number(data.choice!.box);
    return playAviator(u, data.game, choice, cleanProof(data.ad));
  });

function cleanChoice(c: AviatorChoice | undefined): AviatorChoice {
  const choice: AviatorChoice = {};
  if (c?.side === "heads" || c?.side === "tails") choice.side = c.side;
  if (Number.isInteger(c?.box)) choice.box = Number(c!.box);
  return choice;
}

/** Top Prize: play with part of the balance instead of an ad. */
export const playAviatorTopPrize = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game: AviatorGameId; stake: number; choice?: AviatorChoice }) => d)
  .handler(async ({ data }) => {
    if (!AVIATOR_GAME_IDS.includes(data.game)) throw new Error("Unknown game");
    const u = await user(data.initData);
    const { playAviatorTop } = await import("./aviator.server");
    return playAviatorTop(u, data.game, cleanChoice(data.choice), Number(data.stake));
  });

/** Buy coins with TON: makes the order the player then pays from their wallet. */
export const createAviatorTopupOrder = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; ton: number }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { createAviatorTopup } = await import("./aviator.server");
    return createAviatorTopup(u, Number(data.ton));
  });

export const checkAviatorTopupOrder = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; memo: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { checkAviatorTopup } = await import("./aviator.server");
    return checkAviatorTopup(u, String(data.memo ?? ""));
  });

function cleanProof(ad: AviatorAdProof | undefined): AviatorAdProof | undefined {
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
export const watchAviatorBonusAd = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; ad: AviatorAdProof }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { watchBonusAd } = await import("./aviator.server");
    return watchBonusAd(u, cleanProof(data.ad) ?? { provider: "none" });
  });

/** Game bonus: one optional ad for extra plays of a game. */
export const watchAviatorPlayBonus = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game: AviatorGameId; ad: AviatorAdProof }) => d)
  .handler(async ({ data }) => {
    if (!AVIATOR_GAME_IDS.includes(data.game)) throw new Error("Unknown game");
    const u = await user(data.initData);
    const { watchPlayBonus } = await import("./aviator.server");
    return watchPlayBonus(u, data.game, cleanProof(data.ad) ?? { provider: "none" });
  });

export const startAviatorTaskFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; id: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { startAviatorTask } = await import("./aviator.server");
    return startAviatorTask(u, String(data.id ?? ""));
  });

export const claimAviatorTaskFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; id: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { claimAviatorTask } = await import("./aviator.server");
    return claimAviatorTask(u, String(data.id ?? ""));
  });

export const claimAviatorSponsorFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { claimAviatorSponsor } = await import("./aviator.server");
    return claimAviatorSponsor(u);
  });

export const requestAviatorWithdraw = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; coins: number; wallet: string; displayName?: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { requestAviatorWithdrawal } = await import("./aviator.server");
    return requestAviatorWithdrawal(u, Number(data.coins), String(data.wallet ?? ""), String(data.displayName ?? ""));
  });

/* ---------- Admin ---------- */

async function admin(passcode: string, initData: string) {
  const { checkAdmin } = await import("./aviator-host.server");
  await checkAdmin(passcode, initData);
}

export const adminGetAviator = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; status?: "waiting" | "paid" | "rejected" | "all" }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const s = await import("./aviator.server");
    const { aviator } = await s.aviatorConfig();
    let overview: Awaited<ReturnType<typeof s.adminAviatorOverview>> | null = null;
    let dbError = "";
    try {
      overview = await s.adminAviatorOverview(data.status ?? "waiting");
    } catch (e) {
      dbError = e instanceof Error ? e.message : String(e);
    }
    const flight = await s.aviatorFlightStats();
    const games = await s.betGameStats();
    const { monetagPostbackToken } = await import("./aviator-host.server");
    return { config: aviator, overview, dbError, flight, games, monetagPostbackToken: monetagPostbackToken() };
  });

export const adminAviatorTasks = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminAviatorTaskStats } = await import("./aviator.server");
    return adminAviatorTaskStats();
  });

export const adminSaveAviator = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; aviator: AviatorConfig }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { readStoredConfig, writeConfig } = await import("./aviator-host.server");
    const current = await readStoredConfig();
    const aviator = normalizeAviator(data.aviator);
    await writeConfig({ ...current, aviator });
    return { config: aviator };
  });

export const adminAviatorDecide = createServerFn({ method: "POST" })
  .inputValidator(
    (d: { passcode: string; initData: string; id: number; action: "pay" | "paid" | "reject"; txHash?: string; note?: string; post?: boolean | undefined }) => d,
  )
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const s = await import("./aviator.server");
    const id = Math.trunc(Number(data.id));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid withdrawal");
    if (data.action === "reject") return s.adminRejectAviatorWithdrawal(id, String(data.note ?? ""));
    await s.adminApproveAviatorWithdrawal(
      id,
      data.action === "pay" ? "auto" : "manual",
      String(data.txHash ?? ""),
      typeof data.post === "boolean" ? data.post : undefined,
    );
    return { ok: true };
  });

export const adminAviatorSetNamePermission = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; enabled: boolean }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminSetAviatorNamePermission } = await import("./aviator.server");
    return adminSetAviatorNamePermission(Number(data.tgId), data.enabled === true);
  });

export const adminAviatorSetMultiWithdrawalPermission = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; enabled: boolean }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminSetAviatorMultiWithdrawalPermission } = await import("./aviator.server");
    return adminSetAviatorMultiWithdrawalPermission(Number(data.tgId), data.enabled === true);
  });

export const adminAviatorAdjust = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; delta: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminAdjustAviatorCoins } = await import("./aviator.server");
    return adminAdjustAviatorCoins(Number(data.tgId), Number(data.delta));
  });

export const adminAviatorPlayersList = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; sort: AviatorPlayerSort; query?: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminAviatorPlayers } = await import("./aviator.server");
    const sort = (["newest", "oldest", "active", "coins", "name"] as const).includes(data.sort) ? data.sort : "newest";
    return adminAviatorPlayers(sort, String(data.query ?? ""));
  });

export const adminAviatorPlayerInfo = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminAviatorPlayerDetail } = await import("./aviator.server");
    return adminAviatorPlayerDetail(Number(data.tgId));
  });

export const adminFindTurtlePlayersFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; query: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminFindTurtlePlayers } = await import("./aviator.server");
    return adminFindTurtlePlayers(String(data.query ?? ""));
  });

export const adminAddTurtlePlayerFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminAddTurtlePlayerToAviator } = await import("./aviator.server");
    return adminAddTurtlePlayerToAviator(Number(data.tgId));
  });

export const adminAviatorLastWalletFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminLastWallet } = await import("./aviator.server");
    return adminLastWallet(Number(data.tgId));
  });

export const adminAviatorWithdrawForFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; coins: number; wallet: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminRequestAviatorWithdrawalFor } = await import("./aviator.server");
    return adminRequestAviatorWithdrawalFor(Number(data.tgId), Number(data.coins), String(data.wallet ?? ""));
  });

/* ---------- Crash game ---------- */

const posInt = (v: unknown) => {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n <= 0) throw new Error("Invalid number.");
  return n;
};

export const aviatorLiveFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; track?: number }) => ({
    initData: String(d?.initData ?? ""),
    track: Math.min(4, Math.max(1, Math.floor(Number(d?.track) || 1))),
  }))
  .handler(async ({ data }) => {
    const { aviatorLive } = await import("./aviator.server");
    return aviatorLive(await user(data.initData), data.track);
  });

export const placeAviatorBetFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; round: number; slot: 1 | 2; stake: number; auto: number | null; free: boolean }) => ({
    initData: String(d?.initData ?? ""),
    round: posInt(d?.round),
    slot: (d?.slot === 2 ? 2 : 1) as 1 | 2,
    stake: Math.floor(Number(d?.stake) || 0),
    auto: d?.auto == null ? null : Number(d.auto),
    free: d?.free === true,
  }))
  .handler(async ({ data }) => {
    const { placeAviatorBet } = await import("./aviator.server");
    return placeAviatorBet(await user(data.initData), data.round, data.slot, data.stake, data.auto, data.free);
  });

export const cancelAviatorBetFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; bet: number }) => ({ initData: String(d?.initData ?? ""), bet: posInt(d?.bet) }))
  .handler(async ({ data }) => {
    const { cancelAviatorBet } = await import("./aviator.server");
    return cancelAviatorBet(await user(data.initData), data.bet);
  });

export const cashoutAviatorFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; bet: number }) => ({ initData: String(d?.initData ?? ""), bet: posInt(d?.bet) }))
  .handler(async ({ data }) => {
    const { cashoutAviator } = await import("./aviator.server");
    return cashoutAviator(await user(data.initData), data.bet);
  });

export const aviatorTopFn = createServerFn({ method: "POST" })
  .inputValidator((d: { period: "day" | "week" }) => ({ period: d?.period === "week" ? ("week" as const) : ("day" as const) }))
  .handler(async ({ data }) => {
    const { aviatorTopBoard } = await import("./aviator.server");
    return aviatorTopBoard(data.period);
  });

export const aviatorMyBetsFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => ({ initData: String(d?.initData ?? "") }))
  .handler(async ({ data }) => {
    const { aviatorMyBets } = await import("./aviator.server");
    return aviatorMyBets(await user(data.initData));
  });

export const aviatorRoundProofFn = createServerFn({ method: "POST" })
  .inputValidator((d: { round: number }) => ({ round: posInt(d?.round) }))
  .handler(async ({ data }) => {
    const { aviatorRoundProof } = await import("./aviator.server");
    return aviatorRoundProof(data.round);
  });

export const aviatorCashbackFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => ({ initData: String(d?.initData ?? "") }))
  .handler(async ({ data }) => {
    const { aviatorCashbackInfo } = await import("./aviator.server");
    return aviatorCashbackInfo(await user(data.initData));
  });

export const claimAviatorCashbackFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => ({ initData: String(d?.initData ?? "") }))
  .handler(async ({ data }) => {
    const { claimAviatorCashback } = await import("./aviator.server");
    return claimAviatorCashback(await user(data.initData));
  });

export const catchAviatorRainFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; rain: number }) => ({ initData: String(d?.initData ?? ""), rain: posInt(d?.rain) }))
  .handler(async ({ data }) => {
    const { catchAviatorRain } = await import("./aviator.server");
    return catchAviatorRain(await user(data.initData), data.rain);
  });

export const adminStartAviatorRainFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; coinsEach: number; players: number; minutes: number }) => ({
    passcode: String(d?.passcode ?? ""),
    initData: String(d?.initData ?? ""),
    coinsEach: posInt(d?.coinsEach),
    players: posInt(d?.players),
    minutes: posInt(d?.minutes),
  }))
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminStartAviatorRain } = await import("./aviator.server");
    return adminStartAviatorRain(data.coinsEach, data.players, data.minutes);
  });

/** Admin-only Predictor: the round in the air and the stop points of the next rounds. */
export const getAviatorPredictor = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; count?: number; track?: number }) => d)
  .handler(async ({ data }) => {
    const { requirePredictorAdmin } = await import("./aviator-host.server");
    await requirePredictorAdmin(data.initData);
    const s = await import("./aviator.server");
    return s.aviatorPredictor(
      Math.min(10, Math.max(1, Math.floor(Number(data.count) || 5))),
      Math.min(4, Math.max(1, Math.floor(Number(data.track) || 1))),
    );
  });

/** Admin-only Predictor for the Games tab: what the next games of one game will bring. */
export const getGamesPredictor = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game?: string; count?: number }) => d)
  .handler(async ({ data }) => {
    const { requirePredictorAdmin } = await import("./aviator-host.server");
    await requirePredictorAdmin(data.initData);
    const s = await import("./aviator.server");
    return s.gamesPredictor(String(data.game ?? "keno").slice(0, 20), Math.min(10, Math.max(1, Math.floor(Number(data.count) || 5))));
  });

/* ---------- Games tab ---------- */

export const startAviatorBetGameFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game: string; stake: number; level?: string; mines?: number; risk?: string; target?: number; picks?: number[] }) => ({
    initData: String(d?.initData ?? ""),
    game: String(d?.game ?? ""),
    stake: Math.floor(Number(d?.stake) || 0),
    level: String(d?.level ?? ""),
    mines: Math.floor(Number(d?.mines) || 3),
    risk: String(d?.risk ?? "medium"),
    target: Number(d?.target) || 2,
    picks: Array.isArray(d?.picks) ? d.picks.slice(0, 10).map((n) => Math.floor(Number(n) || 0)) : [],
  }))
  .handler(async ({ data }) => {
    const s = await import("./aviator.server");
    const g = data.game;
    const start =
      g === "tower" ? { game: "tower" as const, level: data.level as any }
      : g === "mines" ? { game: "mines" as const, mines: data.mines }
      : g === "chicken" ? { game: "chicken" as const, level: data.level as any }
      : g === "plinko" ? { game: "plinko" as const, risk: data.risk as any }
      : g === "limbo" ? { game: "limbo" as const, target: data.target }
      : g === "keno" ? { game: "keno" as const, risk: (["low", "medium", "high"].includes(data.risk) ? data.risk : "medium") as "low" | "medium" | "high", picks: data.picks }
      : g === "balloon" ? { game: "balloon" as const }
      : g === "tictactoe" ? { game: "tictactoe" as const, level: (data.level === "hard" ? "hard" : "normal") as "normal" | "hard" }
      : null;
    if (!start) throw new Error("Unknown game.");
    return s.startBetGame(await user(data.initData), start, data.stake);
  });

export const aviatorBetGameMoveFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; type: string; index?: number }) => ({
    initData: String(d?.initData ?? ""),
    type: String(d?.type ?? ""),
    index: Math.floor(Number(d?.index) || 0),
  }))
  .handler(async ({ data }) => {
    const s = await import("./aviator.server");
    const t = data.type;
    const action =
      t === "pick" ? { type: "pick" as const, index: data.index }
      : t === "pump" || t === "step" || t === "cashout" ? { type: t as "pump" | "step" | "cashout" }
      : null;
    if (!action) throw new Error("Unknown move.");
    return s.betGameMove(await user(data.initData), action);
  });
