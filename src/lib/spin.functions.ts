// Perfect Spin actions the browser can call. The server checks the login, the ad and the rules.
import { createServerFn } from "@tanstack/react-start";
import { SPIN_GAME_IDS, startParamOf, bonusLeft, playBonusLeft, playsLeftToday, sponsorLeft, spinAdNetworks, normalizeSpin, type SpinChoice, type SpinConfig, type SpinGameId } from "./spin";
import type { SpinAdProof, SpinPlayerSort, SpinPlayerView, SpinWithdrawal } from "./spin.server";
import { dayKey } from "./spin-day";

async function user(initData: string) {
  const { requireUser } = await import("./spin-host.server");
  return requireUser(initData);
}

/** What the player's screen needs: settings players may see, their balance and withdrawals. */
export const getSpinHome = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => d)
  .handler(async ({ data }) => {
    const s = await import("./spin.server");
    const { app, spin } = await s.spinConfig();
    // Spin uses its own ad blocks (see spinAdNetworks). With none set, Spin is ad-free.
    const nets = spinAdNetworks(app, spin);
    const ads = {
      enabled: nets.on,
      adsgramEnabled: !!nets.adsgramBlockId,
      adsgramBlockId: nets.adsgramBlockId,
      monetagEnabled: !!nets.monetagZoneId,
      monetagZoneId: nets.monetagZoneId,
    };
    const publicCfg = { ...spin, botId: "", adsgramRewardKey: "", topup: { ...spin.topup, wallet: "" } };
    const topupOpen = spin.topup.enabled && !!s.spinTopupWallet(app, spin);
    // Payout proofs everyone can see (also before signing in).
    let payouts: import("./spin.server").SpinPublicPayout[] = [];
    if (spin.proofs.enabled && spin.proofs.showPublic) {
      try {
        payouts = await s.publicSpinPayouts(500, app);
      } catch {
        payouts = [];
      }
    }
    let ticker: import("./spin.server").SpinTickerItem[] = [];
    try {
      ticker = await s.spinWithdrawTicker(20);
    } catch {
      ticker = [];
    }
    const proofs = {
      ticker,
      showBanner: spin.proofs.enabled && spin.proofs.showBanner,
      showPublic: spin.proofs.enabled && spin.proofs.showPublic,
      channelUrl: s.spinProofUrl(app, spin),
      payouts,
    };
    const none: {
      player: SpinPlayerView | null;
      withdrawals: SpinWithdrawal[];
      playsLeft: Record<SpinGameId, number | null> | null;
      bonusLeft: number | null;
      playBonusLeft: number | null;
      sponsorLeft: number | null;
      topups: Awaited<ReturnType<typeof import("./spin.server").playerTopups>>;
      referrals: import("./spin.server").SpinReferralView | null;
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
    const player = await s.loadSpinPlayer(u, spin, startParamOf(data.initData));
    const referrals = await s.spinReferrals(u.id, spin);
    const withdrawals = await s.playerWithdrawals(u.id);
    const topups = await s.playerTopups(u.id).catch(() => []);
    const day = dayKey();
    const playsLeft = {} as Record<SpinGameId, number | null>;
    for (const id of SPIN_GAME_IDS) playsLeft[id] = playsLeftToday(spin, player.state, id, day);
    return {
      config: publicCfg,
      ads,
      proofs,
      topupOpen,
      ...none,
      topups,
      referrals,
      player: player as SpinPlayerView | null,
      withdrawals,
      playsLeft: playsLeft as Record<SpinGameId, number | null> | null,
      bonusLeft: bonusLeft(spin, player.state, day),
      playBonusLeft: playBonusLeft(spin, player.state, day),
      sponsorLeft: sponsorLeft(spin, player.state, day),
      day,
      serverNow: Date.now(),
    };
  });

/** The latest real paid withdrawals for the moving ticker, refreshed while the page is open. */
export const getSpinTicker = createServerFn({ method: "POST" }).handler(async () => {
  const { spinWithdrawTicker } = await import("./spin.server");
  try {
    return await spinWithdrawTicker(20);
  } catch {
    return [];
  }
});

/** Opens a Monetag ad session for one Spin play. */
export const startSpinAd = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { openSpinMonetag } = await import("./spin.server");
    return openSpinMonetag(u);
  });

export const playSpinGame = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game: SpinGameId; choice?: SpinChoice; ad?: SpinAdProof }) => d)
  .handler(async ({ data }) => {
    if (!SPIN_GAME_IDS.includes(data.game)) throw new Error("Unknown game");
    const u = await user(data.initData);
    const { playSpin } = await import("./spin.server");
    const choice: SpinChoice = {};
    if (data.choice?.side === "heads" || data.choice?.side === "tails") choice.side = data.choice.side;
    if (Number.isInteger(data.choice?.box)) choice.box = Number(data.choice!.box);
    return playSpin(u, data.game, choice, cleanProof(data.ad));
  });

function cleanChoice(c: SpinChoice | undefined): SpinChoice {
  const choice: SpinChoice = {};
  if (c?.side === "heads" || c?.side === "tails") choice.side = c.side;
  if (Number.isInteger(c?.box)) choice.box = Number(c!.box);
  return choice;
}

/** Top Prize: play with part of the balance instead of an ad. */
export const playSpinTopPrize = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game: SpinGameId; stake: number; choice?: SpinChoice }) => d)
  .handler(async ({ data }) => {
    if (!SPIN_GAME_IDS.includes(data.game)) throw new Error("Unknown game");
    const u = await user(data.initData);
    const { playSpinTop } = await import("./spin.server");
    return playSpinTop(u, data.game, cleanChoice(data.choice), Number(data.stake));
  });

/** Buy coins with TON: makes the order the player then pays from their wallet. */
export const createSpinTopupOrder = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; ton: number }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { createSpinTopup } = await import("./spin.server");
    return createSpinTopup(u, Number(data.ton));
  });

export const checkSpinTopupOrder = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; memo: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { checkSpinTopup } = await import("./spin.server");
    return checkSpinTopup(u, String(data.memo ?? ""));
  });

function cleanProof(ad: SpinAdProof | undefined): SpinAdProof | undefined {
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
export const watchSpinBonusAd = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; ad: SpinAdProof }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { watchBonusAd } = await import("./spin.server");
    return watchBonusAd(u, cleanProof(data.ad) ?? { provider: "none" });
  });

/** Game bonus: one optional ad for extra plays of a game. */
export const watchSpinPlayBonus = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; game: SpinGameId; ad: SpinAdProof }) => d)
  .handler(async ({ data }) => {
    if (!SPIN_GAME_IDS.includes(data.game)) throw new Error("Unknown game");
    const u = await user(data.initData);
    const { watchPlayBonus } = await import("./spin.server");
    return watchPlayBonus(u, data.game, cleanProof(data.ad) ?? { provider: "none" });
  });

export const startSpinTaskFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; id: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { startSpinTask } = await import("./spin.server");
    return startSpinTask(u, String(data.id ?? ""));
  });

export const claimSpinTaskFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; id: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { claimSpinTask } = await import("./spin.server");
    return claimSpinTask(u, String(data.id ?? ""));
  });

export const claimSpinSponsorFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { claimSpinSponsor } = await import("./spin.server");
    return claimSpinSponsor(u);
  });

export const requestSpinWithdraw = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; coins: number; wallet: string; displayName?: string }) => d)
  .handler(async ({ data }) => {
    const u = await user(data.initData);
    const { requestSpinWithdrawal } = await import("./spin.server");
    return requestSpinWithdrawal(u, Number(data.coins), String(data.wallet ?? ""), String(data.displayName ?? ""));
  });

/* ---------- Admin ---------- */

async function admin(passcode: string, initData: string) {
  const { checkAdmin } = await import("./spin-host.server");
  await checkAdmin(passcode, initData);
}

export const adminGetSpin = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; status?: "waiting" | "paid" | "rejected" | "all" }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const s = await import("./spin.server");
    const { spin } = await s.spinConfig();
    let overview: Awaited<ReturnType<typeof s.adminSpinOverview>> | null = null;
    let dbError = "";
    try {
      overview = await s.adminSpinOverview(data.status ?? "waiting");
    } catch (e) {
      dbError = e instanceof Error ? e.message : String(e);
    }
    const { monetagPostbackToken } = await import("./spin-host.server");
    return { config: spin, overview, dbError, monetagPostbackToken: monetagPostbackToken() };
  });

export const adminSpinTasks = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminSpinTaskStats } = await import("./spin.server");
    return adminSpinTaskStats();
  });

export const adminSaveSpin = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; spin: SpinConfig }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { readStoredConfig, writeConfig } = await import("./spin-host.server");
    const current = await readStoredConfig();
    const spin = normalizeSpin(data.spin);
    await writeConfig({ ...current, spin });
    return { config: spin };
  });

export const adminSpinApproveMany = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; ids: number[] }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminApproveSpinWithdrawals } = await import("./spin.server");
    return adminApproveSpinWithdrawals(data.ids);
  });

export const adminSpinDecide = createServerFn({ method: "POST" })
  .inputValidator(
    (d: { passcode: string; initData: string; id: number; action: "pay" | "paid" | "reject"; txHash?: string; note?: string; post?: boolean | undefined }) => d,
  )
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const s = await import("./spin.server");
    const id = Math.trunc(Number(data.id));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid withdrawal");
    if (data.action === "reject") return s.adminRejectSpinWithdrawal(id, String(data.note ?? ""));
    await s.adminApproveSpinWithdrawal(
      id,
      data.action === "pay" ? "auto" : "manual",
      String(data.txHash ?? ""),
      typeof data.post === "boolean" ? data.post : undefined,
    );
    return { ok: true };
  });

export const adminSpinSetNamePermission = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; enabled: boolean }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminSetSpinNamePermission } = await import("./spin.server");
    return adminSetSpinNamePermission(Number(data.tgId), data.enabled === true);
  });

export const adminSpinSetMultiWithdrawalPermission = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; enabled: boolean }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminSetSpinMultiWithdrawalPermission } = await import("./spin.server");
    return adminSetSpinMultiWithdrawalPermission(Number(data.tgId), data.enabled === true);
  });

export const adminSpinAdjust = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; delta: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminAdjustSpinCoins } = await import("./spin.server");
    return adminAdjustSpinCoins(Number(data.tgId), Number(data.delta));
  });

export const adminSpinPlayersList = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; sort: SpinPlayerSort; query?: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminSpinPlayers } = await import("./spin.server");
    const sort = (["newest", "oldest", "active", "coins", "name"] as const).includes(data.sort) ? data.sort : "newest";
    return adminSpinPlayers(sort, String(data.query ?? ""));
  });

export const adminSpinPlayerInfo = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminSpinPlayerDetail } = await import("./spin.server");
    return adminSpinPlayerDetail(Number(data.tgId));
  });

export const adminFindTurtlePlayersFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; query: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminFindTurtlePlayers } = await import("./spin.server");
    return adminFindTurtlePlayers(String(data.query ?? ""));
  });

export const adminAddTurtlePlayerFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminAddTurtlePlayerToSpin } = await import("./spin.server");
    return adminAddTurtlePlayerToSpin(Number(data.tgId));
  });

export const adminSpinLastWalletFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminLastWallet } = await import("./spin.server");
    return adminLastWallet(Number(data.tgId));
  });

export const adminSpinWithdrawForFn = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; initData: string; tgId: number; coins: number; wallet: string }) => d)
  .handler(async ({ data }) => {
    await admin(data.passcode, data.initData);
    const { adminRequestSpinWithdrawalFor } = await import("./spin.server");
    return adminRequestSpinWithdrawalFor(Number(data.tgId), Number(data.coins), String(data.wallet ?? ""));
  });
