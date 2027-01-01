// TapStar Casino actions the browser can call. The server checks the login, the ad and the rules.
import { createServerFn } from "@tanstack/react-start";
import { CASINO_GAME_IDS, startParamOf, bonusLeft, playBonusLeft, playsLeftToday, sponsorLeft, casinoAdNetworks, normalizeCasino, type CasinoChoice, type CasinoConfig, type CasinoGameId } from "./casino";
import type { CasinoAdProof, CasinoPlayerSort, CasinoPlayerView, CasinoWithdrawal } from "./casino.server";
import { dayKey } from "./casino-day";

async function user(initData: string) {
  const { requireUser } = await import("./casino-host.server");
  return requireUser(initData);
}

/** What the player's screen needs: settings players may see, their balance and withdrawals. */
export const getCasinoHome = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => d)
  .handler(async ({ data }) => {
    const s = await import("./casino.server");
    const { app, casino } = await s.casinoConfig();
    // Casino uses its own ad blocks (see casinoAdNetworks). With none set, Casino is ad-free.
    const nets = casinoAdNetworks(app, casino);
    const ads = {
      enabled: nets.on,
      adsgramEnabled: !!nets.adsgramBlockId,
      adsgramBlockId: nets.adsgramBlockId,
      monetagEnabled: !!nets.monetagZoneId,
      monetagZoneId: nets.monetagZoneId,
    };
    const publicCfg = { ...casino, botId: "", adsgramRewardKey: "", topup: { ...casino.topup, wallet: "" } };
    const topupOpen = casino.topup.enabled && !!s.casinoTopupWallet(app, casino);
    // Payout proofs everyone can see (also before signing in).
    let payouts: import("./casino.server").CasinoPublicPayout[] = [];
    if (casino.proofs.enabled && casino.proofs.showPublic) {
      try {
        payouts = await s.publicCasinoPayouts(500, app);
      } catch {
        payouts = [];
      }
    }
    let ticker: import("./casino.server").CasinoTickerItem[] = [];
    try {
      ticker = await s.casinoWithdrawTicker(500);
    } catch {
      ticker = [];
    }
    const proofs = {
      ticker,
      showBanner: casino.proofs.enabled && casino.proofs.showBanner,
      showPublic: casino.proofs.enabled && casino.proofs.showPublic,
      channelUrl: s.casinoProofUrl(app, casino),
      payouts,
    };
    const none: {
      player: CasinoPlayerView | null;
      withdrawals: CasinoWithdrawal[];
      playsLeft: Record<CasinoGameId, number | null> | null;
      bonusLeft: number | null;
      playBonusLeft: number | null;
      sponsorLeft: number | null;
      topups: Awaited<ReturnType<typeof import("./casino.server").playerTopups>>;
      referrals: import("./casino.server").CasinoReferralView | null;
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
    const player = await s.loadCasinoPlayer(u, casino, startParamOf(data.initData));
    const referrals = await s.casinoReferrals(u.id, casino);
    const withdrawals = await s.playerWithdrawals(u.id);
    const topups = await s.playerTopups(u.id).catch(() => []);
    const day = dayKey();
    const playsLeft = {} as Record<CasinoGameId, number | null>;
    for (const id of CASINO_GAME_IDS) playsLeft[id] = playsLeftToday(casino, player.state, id, day);
    return {
      config: publicCfg,
      ads,
      proofs,
      topupOpen,
      ...none,
      topups,
      referrals,
      player: player as CasinoPlayerView | null,
      withdrawals,
      playsLeft: playsLeft as Record<CasinoGameId, number | null> | null,
      bonusLeft: bonusLeft(casino, player.state, day),
      playBonusLeft: playBonusLeft(casino, player.state, day),
      sponsorLeft: sponsorLeft(casino, player.state, day),
      day,
      serverNow: Date.now(),
    };
  });

/** The latest real paid withdrawals for the moving ticker, refreshed while the page is open. */
export const getCasinoTicker = createServerFn({ method: "POST" }).handler(async () => {
  const { casinoWithdrawTicker } = await import("./casino.server");
  try {
    return await casinoWithdrawTicker(500);
  } catch {
    return [];
  }
});

/** Opens a Monetag ad session for one Casino play. */
export const startCasinoAd = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { openCasinoMonetag } = await import("./casino.server");
    return openCasinoMonetag(u);
  });

export const playCasinoGame = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game: CasinoGameId; choice?: CasinoChoice; ad?: CasinoAdProof }) => d)
  .handler(async ({ data }) => {
    if (!CASINO_GAME_IDS.includes(data.game)) throw new Error("Unknown game");
    const u = await user(data.initData);
    const { playCasino } = await import("./casino.server");
    const choice: CasinoChoice = {};
    if (data.choice?.side === "heads" || data.choice?.side === "tails") choice.side = data.choice.side;
    if (Number.isInteger(data.choice?.box)) choice.box = Number(data.choice!.box);
    return playCasino(u, data.game, choice, cleanProof(data.ad));
  });

function cleanChoice(c: CasinoChoice | undefined): CasinoChoice {
  const choice: CasinoChoice = {};
  if (c?.side === "heads" || c?.side === "tails") choice.side = c.side;
  if (Number.isInteger(c?.box)) choice.box = Number(c!.box);
  return choice;
}

/** Top Prize: play with part of the balance instead of an ad. */
export const playCasinoTopPrize = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game: CasinoGameId; stake: number; choice?: CasinoChoice }) => d)
  .handler(async ({ data }) => {
    if (!CASINO_GAME_IDS.includes(data.game)) throw new Error("Unknown game");
    const u = await user(data.initData);
    const { playCasinoTop } = await import("./casino.server");
    return playCasinoTop(u, data.game, cleanChoice(data.choice), Number(data.stake));
  });

/** Buy coins with TON: makes the order the player then pays from their wallet. */
export const createCasinoTopupOrder = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; ton: number }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { createCasinoTopup } = await import("./casino.server");
    return createCasinoTopup(u, Number(data.ton));
  });

export const checkCasinoTopupOrder = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; memo: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { checkCasinoTopup } = await import("./casino.server");
    return checkCasinoTopup(u, String(data.memo ?? ""));
  });

function cleanProof(ad: CasinoAdProof | undefined): CasinoAdProof | undefined {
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
export const watchCasinoBonusAd = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; ad: CasinoAdProof }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { watchBonusAd } = await import("./casino.server");
    return watchBonusAd(u, cleanProof(data.ad) ?? { provider: "none" });
  });

/** Game bonus: one optional ad for extra plays of a game. */
export const watchCasinoPlayBonus = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game: CasinoGameId; ad: CasinoAdProof }) => d)
  .handler(async ({ data }) => {
    if (!CASINO_GAME_IDS.includes(data.game)) throw new Error("Unknown game");
    const u = await user(data.initData);
    const { watchPlayBonus } = await import("./casino.server");
    return watchPlayBonus(u, data.game, cleanProof(data.ad) ?? { provider: "none" });
  });

export const startCasinoTaskFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; id: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { startCasinoTask } = await import("./casino.server");
    return startCasinoTask(u, String(data.id ?? ""));
  });

export const claimCasinoTaskFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; id: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { claimCasinoTask } = await import("./casino.server");
    return claimCasinoTask(u, String(data.id ?? ""));
  });

export const claimCasinoSponsorFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { claimCasinoSponsor } = await import("./casino.server");
    return claimCasinoSponsor(u);
  });

export const requestCasinoWithdraw = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; coins: number; wallet: string; displayName?: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { requestCasinoWithdrawal } = await import("./casino.server");
    return requestCasinoWithdrawal(u, Number(data.coins), String(data.wallet ?? ""), String(data.displayName ?? ""));
  });

/* ---------- Admin ---------- */

async function admin(passcode: string, initData: string) {
  const { checkAdmin } = await import("./casino-host.server");
  await checkAdmin(passcode, initData);
}

export const adminGetCasino = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; status?: "waiting" | "paid" | "rejected" | "all" }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const s = await import("./casino.server");
    const { casino } = await s.casinoConfig();
    let overview: Awaited<ReturnType<typeof s.adminCasinoOverview>> | null = null;
    let dbError = "";
    try {
      overview = await s.adminCasinoOverview(data.status ?? "waiting");
    } catch (e) {
      dbError = e instanceof Error ? e.message : String(e);
    }
    const { monetagPostbackToken } = await import("./casino-host.server");
    return { config: casino, overview, dbError, monetagPostbackToken: monetagPostbackToken() };
  });

export const adminCasinoTasks = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminCasinoTaskStats } = await import("./casino.server");
    return adminCasinoTaskStats();
  });

export const adminSaveCasino = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; casino: CasinoConfig }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { readStoredConfig, writeConfig } = await import("./casino-host.server");
    const current = await readStoredConfig();
    const casino = normalizeCasino(data.casino);
    await writeConfig({ ...current, casino });
    return { config: casino };
  });

export const adminCasinoDecide = createServerFn({ method: "POST" })
  .inputValidator(
    (d: { passcode: string; initData: string; id: number; action: "pay" | "paid" | "reject"; txHash?: string; note?: string; post?: boolean | undefined }) => d,
  )
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const s = await import("./casino.server");
    const id = Math.trunc(Number(data.id));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid withdrawal");
    if (data.action === "reject") return s.adminRejectCasinoWithdrawal(id, String(data.note ?? ""));
    await s.adminApproveCasinoWithdrawal(
      id,
      data.action === "pay" ? "auto" : "manual",
      String(data.txHash ?? ""),
      typeof data.post === "boolean" ? data.post : undefined,
    );
    return { ok: true };
  });

export const adminCasinoSetNamePermission = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; enabled: boolean }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminSetCasinoNamePermission } = await import("./casino.server");
    return adminSetCasinoNamePermission(Number(data.tgId), data.enabled === true);
  });

export const adminCasinoSetMultiWithdrawalPermission = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; enabled: boolean }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminSetCasinoMultiWithdrawalPermission } = await import("./casino.server");
    return adminSetCasinoMultiWithdrawalPermission(Number(data.tgId), data.enabled === true);
  });

export const adminCasinoAdjust = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; delta: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminAdjustCasinoCoins } = await import("./casino.server");
    return adminAdjustCasinoCoins(Number(data.tgId), Number(data.delta));
  });

export const adminCasinoPlayersList = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; sort: CasinoPlayerSort; query?: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminCasinoPlayers } = await import("./casino.server");
    const sort = (["newest", "oldest", "active", "coins", "name"] as const).includes(data.sort) ? data.sort : "newest";
    return adminCasinoPlayers(sort, String(data.query ?? ""));
  });

export const adminCasinoPlayerInfo = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminCasinoPlayerDetail } = await import("./casino.server");
    return adminCasinoPlayerDetail(Number(data.tgId));
  });

export const adminFindTurtlePlayersFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; query: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminFindTurtlePlayers } = await import("./casino.server");
    return adminFindTurtlePlayers(String(data.query ?? ""));
  });

export const adminAddTurtlePlayerFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminAddTurtlePlayerToCasino } = await import("./casino.server");
    return adminAddTurtlePlayerToCasino(Number(data.tgId));
  });

export const adminCasinoLastWalletFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminLastWallet } = await import("./casino.server");
    return adminLastWallet(Number(data.tgId));
  });

export const adminCasinoWithdrawForFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; coins: number; wallet: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminRequestCasinoWithdrawalFor } = await import("./casino.server");
    return adminRequestCasinoWithdrawalFor(Number(data.tgId), Number(data.coins), String(data.wallet ?? ""));
  });
