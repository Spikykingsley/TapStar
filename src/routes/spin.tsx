import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  checkSpinTopupOrder,
  createSpinTopupOrder,
  getSpinHome,
  getSpinTicker,
  playSpinGame,
  playSpinTopPrize,
  requestSpinWithdraw,
  watchSpinBonusAd,
  watchSpinPlayBonus,
} from "@/lib/spin.functions";
import { SpinTasks } from "@/components/spin/SpinTasks";
import { AppTasks, useAppTaskCount } from "@/components/tasklink/AppTasks";
import { TapStarCoin } from "@/components/TapStarCoin";
import {
  SPIN_GAME_IDS,
  SPIN_GAME_INFO,
  adCooldownMs,
  adsLeft,
  adsNeeded,
  fmtCountdown,
  coinsToTon,
  fmtCoins,
  fmtMult,
  tonToSpinCoins,
  topMaxMultiplier,
  topMultiplier,
  topPlaysToday,
  looksLikeTonAddress,
  shortWallet,
  type SpinChoice,
  type SpinGameId,
  type SpinResult,
} from "@/lib/spin";
import { readWebSession } from "@/hooks/useTelegram";
import { showSpinAd, spinAdMessage, notConfirmedText, spinNetworks, type SpinAdNetwork } from "@/components/spin/spinAd";
import { CoinFlip, DiceRoll, LuckyWheel, MysteryBox, ScratchCard } from "@/components/spin/SpinGames";
import { PlayerWithdrawalOffers } from "@/components/ManualWithdrawalOffers";

// Perfect Spin: opened by its own Telegram bot (Mini App URL: https://<your-app>/spin).
export const Route = createFileRoute("/spin")({
  head: () => ({
    meta: [
      { title: "Perfect Spin" },
      { name: "description", content: "Spin the wheel, roll the dice and win coins you can withdraw as TON." },
    ],
  }),
  component: SpinPage,
});

type Home = Awaited<ReturnType<typeof getSpinHome>>;

function login(): string {
  if (typeof window === "undefined") return "";
  return (window as any).Telegram?.WebApp?.initData || readWebSession() || "";
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error:\s*/, "");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const STYLES = `
@keyframes spin-bulb { 0%,100% { opacity: 1 } 50% { opacity: .25 } }
.spin-bulb { animation: spin-bulb 1s infinite; filter: drop-shadow(0 0 4px #fde68a); }
.spin-bulb-alt { animation-delay: .5s; }
@keyframes spin-shine { 0% { left: -50% } 60%,100% { left: 130% } }
.spin-shine { animation: spin-shine 2.6s infinite; }
@keyframes spin-shake { 0%,100% { transform: rotate(0) } 20% { transform: rotate(-8deg) scale(1.05) } 40% { transform: rotate(8deg) scale(1.05) } 60% { transform: rotate(-6deg) } 80% { transform: rotate(6deg) } }
.spin-shake { animation: spin-shake .45s infinite; }
@keyframes spin-dice { 0% { transform: rotate(0) translateY(0) } 25% { transform: rotate(90deg) translateY(-14px) } 50% { transform: rotate(180deg) } 75% { transform: rotate(270deg) translateY(-10px) } 100% { transform: rotate(360deg) } }
.spin-dice-roll { animation: spin-dice .35s linear infinite; }
@keyframes spin-pop { 0% { transform: scale(.4); opacity: 0 } 70% { transform: scale(1.15) } 100% { transform: scale(1); opacity: 1 } }
.spin-pop { animation: spin-pop .45s ease-out both; }
@keyframes spin-twinkle { 0%,100% { opacity: .15; transform: scale(.8) } 50% { opacity: .9; transform: scale(1.2) } }
.spin-star { animation: spin-twinkle 3s infinite; }
@keyframes spin-rain { 0% { transform: translateY(-20vh) rotate(0) } 100% { transform: translateY(110vh) rotate(540deg) } }
.spin-coin-rain { animation: spin-rain 1.8s ease-in forwards; }
@keyframes spin-ticker { from { transform: translateX(0) } to { transform: translateX(-50%) } }
.spin-ticker { animation: spin-ticker linear infinite; }
@media (prefers-reduced-motion: reduce) { .spin-ticker { animation: none; } }
`;

const STARS = Array.from({ length: 22 }, (_, i) => ({
  left: (i * 37) % 100,
  top: (i * 53) % 100,
  delay: (i % 7) * 0.4,
  size: 6 + (i % 4) * 3,
}));

function SpinPage() {
  const [initData, setInitData] = useState("");
  const [home, setHome] = useState<Home | null>(null);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState<"play" | "tasks" | "friends" | "wallet">("play");
  const [game, setGame] = useState<SpinGameId>("wheel");
  const [busy, setBusy] = useState(false);
  const [win, setWin] = useState<SpinResult | null>(null);
  /** Which ad of the play is showing, when a play needs more than one. */
  const [adStep, setAdStep] = useState<{ n: number; of: number } | null>(null);
  const [proofTab, setProofTab] = useState<"public" | "history">("public");
  const [bonusBusy, setBonusBusy] = useState(false);
  const [extraBusy, setExtraBusy] = useState(false);
  /** Free (ads) or Top Prize (play with part of the balance). */
  const [mode, setMode] = useState<"free" | "top">("free");
  const [stakeText, setStakeText] = useState("");
  /** What the last Top Prize play cost, for the result popup. */
  const [lastStake, setLastStake] = useState<number | null>(null);
  /** Server clock minus this phone's clock, so the ad countdown matches the server. */
  const [clockSkew, setClockSkew] = useState(0);
  /** Ticks every second while the ad cooldown is running, so the countdown moves. */
  const [nowTick, setNowTick] = useState(() => Date.now());

  const load = useCallback(async (auth: string) => {
    try {
      const asked = Date.now();
      const h = await getSpinHome({ data: { initData: auth } });
      const got = Date.now();
      if (typeof h.serverNow === "number") setClockSkew(h.serverNow - Math.round((asked + got) / 2));
      setHome(h);
      setLoadError("");
    } catch (e) {
      setLoadError(errText(e));
    }
  }, []);

  useEffect(() => {
    const wa = (window as any).Telegram?.WebApp;
    try {
      wa?.setHeaderColor?.("#140a33");
      wa?.setBackgroundColor?.("#0c0622");
    } catch {}
    const auth = login();
    setInitData(auth);
    void load(auth);
  }, [load]);

  const cfg = home?.config;
  const enabledGames = useMemo(() => (cfg ? SPIN_GAME_IDS.filter((g) => cfg.games[g].enabled) : []), [cfg]);
  useEffect(() => {
    if (enabledGames.length && !enabledGames.includes(game)) setGame(enabledGames[0]!);
  }, [enabledGames, game]);

  const topOn = !!cfg?.topPrize.enabled && mode === "top";
  /** Balance after a Top Prize win, shown once the animation ends. */
  const pendingCoins = useRef<number | null>(null);
  useEffect(() => {
    if (!cfg) return;
    if (!stakeText) setStakeText(String(cfg.topPrize.minStake));
    if (!cfg.topPrize.enabled && mode === "top") setMode("free");
  }, [cfg, stakeText, mode]);

  const play = useCallback(
    async (choice?: SpinChoice): Promise<SpinResult | null> => {
      if (!home || !cfg || busy || !home.player) return null;
      if (topOn) {
        const stake = Math.floor(Number(stakeText) || 0);
        if (stake < cfg.topPrize.minStake) {
          toast.error(`The smallest amount is ${fmtCoins(cfg.topPrize.minStake)} coins.`);
          return null;
        }
        if (stake > cfg.topPrize.maxStake) {
          toast.error(`The biggest amount is ${fmtCoins(cfg.topPrize.maxStake)} coins.`);
          return null;
        }
        if (stake > home.player.coins) {
          toast.error("You don't have enough coins. Lower the amount or buy coins in Wallet.");
          return null;
        }
        setBusy(true);
        try {
          const r = await playSpinTopPrize({ data: { initData, game, stake, ...(choice ? { choice } : {}) } });
          // Take the stake off at once; the win is added when the game finishes.
          setHome((h) => (h && h.player ? { ...h, player: { ...r.player, coins: r.player.coins - r.win } } : h));
          setLastStake(stake);
          pendingCoins.current = r.player.coins;
          return r.result as SpinResult;
        } catch (e) {
          toast.error(errText(e));
          return null;
        } finally {
          setBusy(false);
        }
      }
      setLastStake(null);
      setBusy(true);
      type Proof = { provider: "none" } | { provider: "adsgram"; clicked?: boolean } | { provider: "monetag"; ymid: string };
      // Sends one ad (or none) to the server, waiting while the ad network confirms it.
      // Still unconfirmed after ~15s: the ad counts at the admin's percent (when that is on).
      const send = async (ad: Proof) => {
        for (let i = 0; i < 8; i++) {
          const r = await playSpinGame({ data: { initData, game, ...(choice ? { choice } : {}), ad } });
          if (!r.pending) return r;
          await wait(2000);
        }
        if (ad.provider !== "none") {
          const r = await playSpinGame({ data: { initData, game, ...(choice ? { choice } : {}), ad: { ...ad, unconfirmed: true } } });
          if (!r.pending) return r;
        }
        return null;
      };
      const need = adsNeeded(cfg, game, home.ads.enabled);
      try {
        let left = adsLeft(cfg, home.player.state, game, home.ads.enabled);
        let r: Awaited<ReturnType<typeof send>> = null;
        if (left <= 0) {
          r = await send({ provider: "none" });
          if (!r) throw new Error("Please try again.");
        }
        while (left > 0) {
          setAdStep({ n: need - left + 1, of: need });
          const out = await showSpinAd(home.ads, initData, cfg.requireAdClick);
          if (out.result !== "ok") {
            toast.error(spinAdMessage(out.result, undefined, "reason" in out ? out.reason : undefined));
            return null;
          }
          r = await send(out.proof);
          if (!r) {
            toast.error(
              notConfirmedText(out.proof.provider, cfg.requireAdClick),
            );
            return null;
          }
          const player = r.player;
          setHome((h) => (h ? { ...h, player } : h));
          if (r.needMore > 0) {
            // Ads already watched are kept, even if the player stops here.
            if (r.needMore < left) toast.success(`Ad ${need - r.needMore} of ${need} done. ${r.needMore} more to play!`);
            left = r.needMore;
            continue;
          }
          break;
        }
        if (!r || !("result" in r)) return null;
        const done = r;
        const pct = Number((done as { partialPct?: number }).partialPct) || 0;
        if (pct) {
          toast.info(`Your ad wasn't confirmed, so this play pays ${pct}% of the prize. Tap inside the ad next time for the full prize!`);
        }
        setHome((h) =>
          h
            ? {
                ...h,
                player: done.player,
                playsLeft: h.playsLeft ? { ...h.playsLeft, [game]: h.playsLeft[game] === null ? null : Math.max(0, (h.playsLeft[game] ?? 0) - 1) } : h.playsLeft,
              }
            : h,
        );
        return done.result as SpinResult;
      } catch (e) {
        toast.error(errText(e));
        return null;
      } finally {
        setAdStep(null);
        setBusy(false);
      }
    },
    [home, cfg, busy, initData, game, topOn, stakeText],
  );

  /** Ad cooldown left (ms): shared by "Watch ads for coins" and "Game bonus", every network. */
  const adCoolLeft = (at = Date.now()) => (cfg && home?.player ? adCooldownMs(cfg, home.player.state, at + clockSkew) : 0);
  const adCool = adCoolLeft(nowTick);
  useEffect(() => {
    if (adCool <= 0) return;
    const t = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, [adCool > 0]);
  /** Stops the ad from opening while the cooldown runs. */
  const coolingDown = () => {
    const left = adCoolLeft();
    if (left <= 0) return false;
    setNowTick(Date.now());
    toast.error(`Ad cooldown: please wait ${fmtCountdown(left)} before the next ad.`);
    return true;
  };

  /** "Watch ads" button: one optional ad that pays coins. */
  const watchForCoins = useCallback(async (net?: SpinAdNetwork) => {
    if (!home || !cfg || busy || bonusBusy || extraBusy || !home.player) return;
    if (coolingDown()) return;
    setBonusBusy(true);
    try {
      const out = await showSpinAd(home.ads, initData, cfg.requireAdClick, net);
      if (out.result !== "ok") {
        toast.error(spinAdMessage(out.result, "Watch the whole ad to get your coins.", "reason" in out ? out.reason : undefined));
        return;
      }
      for (let i = 0; i < 9; i++) {
        // Last try: still unconfirmed, so the ad counts at the admin's percent.
        const ad = i === 8 ? { ...out.proof, unconfirmed: true } : out.proof;
        const r = await watchSpinBonusAd({ data: { initData, ad } });
        if (!r.pending) {
          toast.success(r.partialPct ? `+${fmtCoins(r.coins)} coins (${r.partialPct}%). Tap inside the ad next time for the full reward!` : `+${fmtCoins(r.coins)} coins!`);
          setHome((h) =>
            h ? { ...h, player: r.player, bonusLeft: h.bonusLeft === null ? null : Math.max(0, h.bonusLeft - 1) } : h,
          );
          return;
        }
        await wait(2000);
      }
      toast.error(
        notConfirmedText(out.proof.provider, cfg.requireAdClick),
      );
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBonusBusy(false);
    }
  }, [home, cfg, busy, bonusBusy, extraBusy, initData, clockSkew]);

  /** Game bonus: one optional ad for extra plays of the game the player is on. */
  const watchForPlays = useCallback(async (net?: SpinAdNetwork) => {
    if (!home || !cfg || busy || bonusBusy || extraBusy || !home.player) return;
    if (coolingDown()) return;
    const g = game;
    setExtraBusy(true);
    try {
      const out = await showSpinAd(home.ads, initData, cfg.requireAdClick, net);
      if (out.result !== "ok") {
        toast.error(spinAdMessage(out.result, "Watch the whole ad to get your extra plays.", "reason" in out ? out.reason : undefined));
        return;
      }
      for (let i = 0; i < 9; i++) {
        const ad = i === 8 ? { ...out.proof, unconfirmed: true } : out.proof;
        const r = await watchSpinPlayBonus({ data: { initData, game: g, ad } });
        if (!r.pending) {
          toast.success(
            r.partialPct
              ? `+${r.plays} plays of ${SPIN_GAME_INFO[g].name} (${r.partialPct}%). Tap inside the ad next time for all of them!`
              : `+${r.plays} plays of ${SPIN_GAME_INFO[g].name}!`,
          );
          setHome((h) =>
            h
              ? {
                  ...h,
                  player: r.player,
                  playBonusLeft: h.playBonusLeft === null ? null : Math.max(0, h.playBonusLeft - 1),
                  playsLeft: h.playsLeft && h.playsLeft[g] !== null ? { ...h.playsLeft, [g]: (h.playsLeft[g] ?? 0) + r.plays } : h.playsLeft,
                }
              : h,
          );
          return;
        }
        await wait(2000);
      }
      toast.error(
        notConfirmedText(out.proof.provider, cfg.requireAdClick),
      );
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setExtraBusy(false);
    }
  }, [home, cfg, busy, bonusBusy, extraBusy, initData, game, clockSkew]);

  const openProofs = (t: "public" | "history") => {
    setProofTab(t);
    setTab("wallet");
    setTimeout(() => document.getElementById("spin-proofs")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };

  const coins = home?.player?.coins ?? 0;
  const ton = cfg ? coinsToTon(coins, cfg.coinsPerTon) : 0;
  const playAds = cfg && home ? adsNeeded(cfg, game, home.ads.enabled) : 0;
  const anyAds = !!cfg && !!home && cfg.requireAd && home.ads.enabled;
  const showBonus = !!cfg && !!home?.player && cfg.adReward.enabled && home.ads.enabled;
  const nets = home ? spinNetworks(home.ads) : [];
  const showExtra = !!cfg && !!home?.player && cfg.playBonus.enabled && home.ads.enabled && (cfg.games[game]?.dailyLimit ?? 0) > 0;
  const appTaskCount = useAppTaskCount("spin", initData);
  const showTasks = appTaskCount > 0 || !!cfg && (cfg.tasks.some((t) => t.enabled && t.url) || (cfg.sponsor.enabled && !!cfg.sponsor.blockId && home?.ads.enabled !== false));

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#0c0622] text-white">
      <style>{STYLES}</style>
      <div className="pointer-events-none fixed inset-0">
        <div className="absolute -left-24 -top-24 h-80 w-80 rounded-full bg-fuchsia-600/30 blur-3xl" />
        <div className="absolute -right-24 top-1/3 h-80 w-80 rounded-full bg-violet-600/30 blur-3xl" />
        <div className="absolute bottom-0 left-1/4 h-72 w-72 rounded-full bg-amber-500/15 blur-3xl" />
        {STARS.map((s, i) => (
          <span
            key={i}
            className="spin-star absolute text-amber-200"
            style={{ left: `${s.left}%`, top: `${s.top}%`, animationDelay: `${s.delay}s`, fontSize: s.size }}
          >
            ✦
          </span>
        ))}
      </div>

      <div className="relative mx-auto flex min-h-screen max-w-md flex-col px-4 pb-28 pt-4">
        <header className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h1 className="bg-gradient-to-b from-yellow-100 via-amber-300 to-orange-500 bg-clip-text font-display text-3xl leading-none tracking-wide text-transparent drop-shadow-[0_2px_10px_rgba(251,191,36,0.45)]">
              {(cfg?.name ?? "Perfect Spin").toUpperCase()}
            </h1>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-violet-200/70">{anyAds ? "Watch · Play · Win" : "Play · Win · Withdraw"}</p>
          </div>
          {home?.player && (
            <button
              onClick={() => setTab("wallet")}
              className="rounded-2xl border border-amber-300/40 bg-gradient-to-b from-violet-800/80 to-violet-950/80 px-3 py-1.5 text-right shadow-[0_0_18px_rgba(251,191,36,0.25)]"
            >
              <p className="flex items-center justify-end gap-1.5 font-display text-lg leading-tight text-amber-300">
                <TapStarCoin className="h-5 w-5" />
                {fmtCoins(coins)}
              </p>
              <p className="text-[10px] font-bold text-violet-200/80">≈ {ton} TON</p>
            </button>
          )}
        </header>

        {home && cfg && cfg.proofs.enabled && cfg.proofs.showTicker && (
          <WithdrawTicker initial={home.proofs.ticker ?? []} minCoins={cfg.minWithdrawCoins} coinsPerTon={cfg.coinsPerTon} />
        )}

        {!home && !loadError && <p className="mt-24 text-center font-display text-xl text-amber-200">Loading…</p>}
        {loadError && (
          <div className="mt-10 rounded-3xl border border-rose-400/40 bg-rose-950/40 p-5 text-center">
            <p className="font-bold">Something went wrong</p>
            <p className="mt-1 text-sm text-rose-100/80">{loadError}</p>
            <button className="mt-4 rounded-xl bg-white/10 px-4 py-2 text-sm font-bold" onClick={() => load(initData)}>
              Try again
            </button>
          </div>
        )}

        {home && cfg && !home.player && (
          <div className="mt-6 space-y-4">
            <section className="rounded-3xl border border-amber-300/30 bg-violet-950/60 p-5 text-center">
              <div className="mb-3 inline-flex rounded-full border border-amber-300/30 bg-amber-300/10 px-3 py-1 text-[10px] font-black tracking-[0.2em] text-amber-200">PUBLIC PREVIEW · DEMO MODE</div>
              <p className="text-6xl">🎰</p>
              <p className="mt-2 font-display text-2xl text-amber-300">{cfg.name}</p>
              <p className="mt-2 text-sm text-violet-100/80">Explore the games and payout information without signing in. Demo visitors cannot play for rewards, create balances, deposit or withdraw.</p>
              {cfg.botUsername && (
                <a
                  href={`https://t.me/${cfg.botUsername}`}
                  className="mt-4 block rounded-2xl bg-gradient-to-b from-yellow-300 to-orange-500 py-3 font-display text-lg text-[#3b1600]"
                >
                  Open @{cfg.botUsername} in Telegram
                </a>
              )}
            </section>
            <section className="rounded-3xl border border-violet-400/25 bg-violet-950/50 p-4">
              <h2 className="mb-3 font-display text-lg text-amber-200">Explore the games</h2>
              <div className="grid grid-cols-2 gap-2">
                {enabledGames.map((id) => (
                  <div key={id} className="rounded-2xl border border-white/10 bg-white/5 p-3">
                    <div className="text-2xl">{SPIN_GAME_INFO[id].emoji}</div>
                    <div className="mt-1 text-sm font-bold text-violet-50">{SPIN_GAME_INFO[id].name}</div>
                    <div className="mt-1 text-[10px] text-violet-200/70">Demo preview · Sign in through Telegram to play</div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {home && cfg && home.player && !cfg.enabled && (
          <div className="mt-6 rounded-3xl border border-white/10 bg-violet-950/60 p-6 text-center">
            <p className="text-5xl">🔧</p>
            <p className="mt-2 font-display text-xl text-amber-300">We'll be right back</p>
            <p className="text-sm text-violet-100/80">{cfg.name} is closed for a moment. Your coins are safe.</p>
          </div>
        )}

        {home && cfg && home.player && cfg.enabled && tab === "play" && (
          <>
            <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {enabledGames.map((g) => (
                <button
                  key={g}
                  onClick={() => !busy && setGame(g)}
                  className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-extrabold transition ${
                    game === g
                      ? "border-amber-300 bg-gradient-to-b from-amber-300 to-orange-500 text-[#3b1600] shadow-[0_0_16px_rgba(251,191,36,0.5)]"
                      : "border-violet-400/30 bg-violet-900/50 text-violet-100"
                  }`}
                >
                  <span>{SPIN_GAME_INFO[g].emoji}</span>
                  {SPIN_GAME_INFO[g].name}
                </button>
              ))}
            </div>

            {enabledGames.length === 0 ? (
              <p className="mt-10 text-center text-violet-100/80">No games are open right now. Please check back soon.</p>
            ) : (
              <section className="rounded-[28px] border border-violet-400/25 bg-gradient-to-b from-violet-900/50 to-[#120830]/80 p-4 shadow-[0_20px_60px_rgba(0,0,0,0.45)] backdrop-blur">
                {cfg.topPrize.enabled && (
                  <ModeSwitch mode={mode} busy={busy} anyAds={anyAds} onChange={setMode} />
                )}
                {topOn && (
                  <StakePanel
                    value={stakeText}
                    onChange={setStakeText}
                    min={cfg.topPrize.minStake}
                    max={Math.min(cfg.topPrize.maxStake, Math.floor(coins))}
                    hardMax={cfg.topPrize.maxStake}
                    coins={coins}
                    maxMult={topMaxMultiplier(cfg, game)}
                    busy={busy}
                    onBuy={() => setTab("wallet")}
                  />
                )}
                <p className="mb-2 text-center text-sm text-violet-100/80">{topOn ? TOP_BLURB[game] : SPIN_GAME_INFO[game].blurb}</p>
                {(() => {
                  const need = topOn ? 0 : playAds;
                  if (need === 0 || (need === 1 && !cfg.requireAdClick)) return <div className="mb-2" />;
                  const watched = Math.min(need, home.player.state.ads?.[game] ?? 0);
                  return (
                    <div className="mb-4 rounded-2xl border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-center text-xs font-bold text-amber-100">
                      {adStep
                        ? `📺 Ad ${adStep.n} of ${adStep.of}…`
                        : need > 1
                          ? `📺 Watch ${need} ads to play${watched > 0 ? ` · ${watched} of ${need} watched` : ""}`
                          : "📺 Watch an ad to play"}
                      {cfg.requireAdClick && <span className="block font-semibold text-amber-200/90">👆 Monetag ads count only when you tap inside them</span>}
                    </div>
                  );
                })()}
                {(() => {
                  const props = {
                    config: cfg,
                    play,
                    busy,
                    left: home.playsLeft?.[game] ?? null,
                    adsNeeded: playAds,
                    onDone: (r: SpinResult) => {
                      const after = pendingCoins.current;
                      pendingCoins.current = null;
                      if (after !== null) setHome((h) => (h && h.player ? { ...h, player: { ...h.player, coins: after } } : h));
                      setWin(r);
                    },
                    ...(topOn
                      ? {
                          stake: Math.floor(Number(stakeText) || 0),
                          left: cfg.topPrize.dailyLimit > 0 ? Math.max(0, cfg.topPrize.dailyLimit - topPlaysToday(home.player.state, home.day)) : null,
                          adsNeeded: 0,
                          fmt: (c: number) => fmtMult(topMultiplier(cfg, game, c)),
                        }
                      : {}),
                  };
                  switch (game) {
                    case "wheel":
                      return <LuckyWheel key="wheel" {...props} />;
                    case "dice":
                      return <DiceRoll key="dice" {...props} />;
                    case "scratch":
                      return <ScratchCard key="scratch" {...props} />;
                    case "coin":
                      return <CoinFlip key="coin" {...props} />;
                    case "box":
                      return <MysteryBox key="box" {...props} />;
                  }
                })()}
              </section>
            )}

            {showExtra && enabledGames.length > 0 && (
              <GameBonus
                game={game}
                plays={cfg.playBonus.playsPerAd}
                playsLeft={home.playsLeft?.[game] ?? null}
                left={home.playBonusLeft}
                limit={cfg.playBonus.dailyAds}
                nets={nets}
                busy={extraBusy}
                disabled={busy || bonusBusy}
                cooldownMs={adCool}
                onWatch={watchForPlays}
              />
            )}

            {showBonus && (
              <WatchAds
                coinsEach={cfg.adReward.coins}
                left={home.bonusLeft}
                limit={cfg.adReward.dailyLimit}
                nets={nets}
                busy={bonusBusy}
                disabled={busy || extraBusy}
                cooldownMs={adCool}
                onWatch={watchForCoins}
              />
            )}

            {showTasks && (
              <button
                onClick={() => setTab("tasks")}
                className="mt-4 flex w-full items-center justify-between rounded-[24px] border border-emerald-300/30 bg-gradient-to-r from-emerald-500/15 via-violet-950/60 to-teal-500/15 p-4 text-left"
              >
                <span>
                  <span className="block font-display text-lg text-emerald-200">✅ Tasks</span>
                  <span className="block text-[11px] text-violet-100/80">Complete simple tasks and earn extra coins.</span>
                </span>
                <span className="rounded-2xl bg-emerald-400/20 px-3 py-2 font-display text-sm text-emerald-100">Open ›</span>
              </button>
            )}
            {home.proofs.showBanner && (
              <div className="mt-4">
                <ProofBanner url={home.proofs.channelUrl} onOpen={() => openProofs(home.proofs.showPublic ? "public" : "history")} />
              </div>
            )}
          </>
        )}

        {home && cfg && home.player && tab === "tasks" && (
        <>
          <SpinTasks
            config={cfg}
            state={home.player.state}
            sponsorOn={home.ads.enabled !== false}
            sponsorLeft={home.sponsorLeft}
            initData={initData}
            onPlayer={(player, change) => setHome((h) => (h ? { ...h, player, ...(change ?? {}) } : h))}
          />
          <div className="mt-4">
            <AppTasks space="spin" initData={initData} onPaid={() => load(initData)} />
          </div>
        </>
        )}

        {home && cfg && home.player && tab === "friends" && <Friends home={home} />}

        {home && cfg && home.player && tab === "wallet" && (
          <Wallet home={home} initData={initData} onChanged={() => load(initData)} proofTab={proofTab} setProofTab={setProofTab} />
        )}

        {home && cfg && !home.player && (home.proofs.showBanner || home.proofs.showPublic) && (
          <div className="mt-4 space-y-4">
            {home.proofs.showBanner && <ProofBanner url={home.proofs.channelUrl} />}
            {home.proofs.showPublic && (
              <section className="rounded-[28px] border border-violet-400/25 bg-violet-950/50 p-5">
                <PublicPayouts list={home.proofs.payouts} url={home.proofs.channelUrl} coinsPerTon={cfg.coinsPerTon} />
              </section>
            )}
          </div>
        )}
      </div>

      {home?.player && (
        <nav className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-md px-4 pb-[max(env(safe-area-inset-bottom),12px)]">
          <div className={`grid ${["grid-cols-2", "grid-cols-2", "grid-cols-3", "grid-cols-4"][1 + Number(home.config.referral.enabled) + Number(showTasks)]} gap-1.5 rounded-3xl border border-violet-400/30 bg-[#140a33]/95 p-2 shadow-[0_-10px_40px_rgba(0,0,0,0.5)] backdrop-blur`}>
            {(
              [
                ["play", "🎰", "Play"],
                ["tasks", "✅", "Tasks"],
                ["friends", "👥", "Friends"],
                ["wallet", "💎", "Wallet"],
              ] as const
            )
              .filter(([k]) => (k !== "friends" || home.config.referral.enabled) && (k !== "tasks" || showTasks))
              .map(([k, icon, label]) => (
              <button
                key={k}
                onClick={() => !busy && setTab(k)}
                className={`flex flex-col items-center rounded-2xl py-2 font-display text-sm leading-tight tracking-wide transition ${
                  tab === k ? "bg-gradient-to-b from-amber-300 to-orange-500 text-[#3b1600]" : "text-violet-100"
                }`}
              >
                <span className="text-lg leading-none">{icon}</span>
                {label}
              </button>
              ))}
          </div>
        </nav>
      )}

      {win && <WinPopup result={win} stake={lastStake} onClose={() => setWin(null)} />}
    </div>
  );
}

const TOP_BLURB: Record<SpinGameId, string> = {
  wheel: "Each slice multiplies the amount you play",
  dice: "Your total multiplies the amount you play",
  scratch: "Match 3 to multiply the amount you play",
  coin: "Guess right to multiply the amount you play",
  box: "Every box hides a multiplier",
};

function ModeSwitch({ mode, busy, anyAds, onChange }: { mode: "free" | "top"; busy: boolean; anyAds: boolean; onChange: (m: "free" | "top") => void }) {
  return (
    <div className="mb-3 grid grid-cols-2 gap-1 rounded-2xl border border-violet-400/30 bg-black/30 p-1">
      {(
        [
          ["free", anyAds ? "📺 Free mode" : "🎁 Free mode", anyAds ? "Watch an ad, win coins" : "Play free, win coins"],
          ["top", "🏆 Top Prize", "Play with your coins, win more"],
        ] as const
      ).map(([k, label, sub]) => (
        <button
          key={k}
          disabled={busy}
          onClick={() => onChange(k)}
          className={`rounded-xl px-2 py-2 text-center transition ${
            mode === k ? "bg-gradient-to-b from-amber-300 to-orange-500 text-[#3b1600] shadow-[0_0_16px_rgba(251,191,36,0.45)]" : "text-violet-100"
          }`}
        >
          <span className="block font-display text-base leading-tight">{label}</span>
          <span className={`block text-[10px] font-bold ${mode === k ? "text-[#3b1600]/80" : "text-violet-200/70"}`}>{sub}</span>
        </button>
      ))}
    </div>
  );
}

function StakePanel({
  value,
  onChange,
  min,
  max,
  hardMax,
  coins,
  maxMult,
  busy,
  onBuy,
}: {
  value: string;
  onChange: (v: string) => void;
  min: number;
  max: number;
  hardMax: number;
  coins: number;
  maxMult: number;
  busy: boolean;
  onBuy: () => void;
}) {
  const n = Math.floor(Number(value) || 0);
  const chips = [min, min * 3, min * 10, min * 50].filter((c, i, a) => c <= hardMax && a.indexOf(c) === i);
  const tooLow = coins < min;
  return (
    <div className="mb-3 rounded-2xl border border-amber-300/40 bg-gradient-to-b from-amber-400/15 to-transparent p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-display text-sm tracking-wide text-amber-200">Amount to play</p>
        <p className="text-[11px] font-bold text-violet-200/80">
          {fmtCoins(min)} – {fmtCoins(hardMax)} coins
        </p>
      </div>
      <div className="mt-2 flex gap-2">
        <input
          inputMode="numeric"
          value={value}
          disabled={busy}
          onChange={(e) => onChange(e.target.value.replace(/[^0-9]/g, "").slice(0, 13))}
          className="w-full rounded-xl border border-violet-400/30 bg-black/40 px-3 py-2.5 font-display text-lg text-white focus:border-amber-300 focus:outline-none"
        />
        <button
          disabled={busy || max < min}
          onClick={() => onChange(String(Math.max(min, max)))}
          className="rounded-xl bg-white/10 px-3 text-sm font-bold disabled:opacity-40"
        >
          Max
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {chips.map((c) => (
          <button
            key={c}
            disabled={busy}
            onClick={() => onChange(String(c))}
            className={`rounded-full px-3 py-1 text-xs font-extrabold ${n === c ? "bg-amber-300 text-[#3b1600]" : "bg-white/10 text-violet-100"}`}
          >
            {fmtCoins(c)}
          </button>
        ))}
        <button disabled={busy || n < 2} onClick={() => onChange(String(Math.max(min, Math.floor(n / 2))))} className="rounded-full bg-white/10 px-3 py-1 text-xs font-extrabold text-violet-100">
          ½
        </button>
        <button disabled={busy || !n} onClick={() => onChange(String(Math.min(hardMax, n * 2)))} className="rounded-full bg-white/10 px-3 py-1 text-xs font-extrabold text-violet-100">
          ×2
        </button>
      </div>
      {n > 0 && maxMult > 0 && (
        <p className="mt-2 text-center text-xs text-violet-100/90">
          Win up to <b className="font-display text-base text-amber-300">{fmtCoins(Math.floor(n * maxMult))}</b> coins ({fmtMult(maxMult)})
        </p>
      )}
      {tooLow && (
        <button onClick={onBuy} className="mt-2 w-full rounded-xl bg-sky-500/20 py-2 text-xs font-bold text-sky-100">
          Not enough coins for Top Prize · 💎 Buy coins with TON
        </button>
      )}
    </div>
  );
}

function WinPopup({ result, stake, onClose }: { result: SpinResult; stake: number | null; onClose: () => void }) {
  const top = stake !== null;
  const big = top ? result.coins > stake : result.coins > 0;
  const lostFlip = result.game === "coin" && !result.won;
  const title = top
    ? result.coins > stake
      ? "TOP PRIZE!"
      : result.coins > 0
        ? "Part back"
        : "Not this time"
    : lostFlip
      ? "So close!"
      : big
        ? result.game === "dice" && result.dice[0] === result.dice[1]
          ? "DOUBLES!"
          : "YOU WON!"
        : "No match this time";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm" onClick={onClose}>
      {big &&
        Array.from({ length: 18 }).map((_, i) => (
          <span key={i} className="spin-coin-rain pointer-events-none absolute top-0 text-2xl" style={{ left: `${(i * 57) % 100}%`, animationDelay: `${(i % 6) * 0.12}s` }}>
            🪙
          </span>
        ))}
      <div className="spin-pop w-full max-w-xs rounded-[28px] bg-gradient-to-b from-amber-300 via-pink-500 to-violet-600 p-[3px] shadow-[0_0_60px_rgba(251,191,36,0.5)]" onClick={(e) => e.stopPropagation()}>
        <div className="rounded-[25px] bg-[#1b0c3f] p-6 text-center">
          <p className="text-6xl">{lostFlip ? "🪙" : big ? "🎉" : "🍀"}</p>
          <p className="mt-2 font-display text-3xl tracking-wide text-amber-300">{title}</p>
          {result.coins > 0 ? (
            <p className="mt-1 font-display text-4xl text-white">+{fmtCoins(result.coins)}</p>
          ) : (
            <p className="mt-1 text-sm text-violet-100/80">{top ? `Your ${fmtCoins(stake!)} coins didn't win this round.` : "Better luck on the next card!"}</p>
          )}
          {result.coins > 0 && <p className="text-sm font-bold text-violet-100/80">coins added to your balance</p>}
          {top && result.coins > 0 && (
            <p className="mt-1 text-xs text-violet-200/80">
              You played {fmtCoins(stake!)} · {result.coins >= stake! ? `profit +${fmtCoins(result.coins - stake!)}` : `${fmtCoins(stake! - result.coins)} less than you played`}
            </p>
          )}
          <button onClick={onClose} className="mt-5 w-full rounded-2xl bg-gradient-to-b from-yellow-300 to-orange-500 py-3 font-display text-lg text-[#3b1600]">
            Play again
          </button>
        </div>
      </div>
    </div>
  );
}

const STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: "⏳ Waiting", cls: "bg-amber-400/20 text-amber-200" },
  paying: { label: "📤 Sending…", cls: "bg-sky-400/20 text-sky-200" },
  paid: { label: "✅ Paid", cls: "bg-emerald-400/20 text-emerald-200" },
  rejected: { label: "❌ Not approved", cls: "bg-rose-400/20 text-rose-200" },
};

function Wallet({
  home,
  initData,
  onChanged,
  proofTab,
  setProofTab,
}: {
  home: Home;
  initData: string;
  onChanged: () => void;
  proofTab: "public" | "history";
  setProofTab: (t: "public" | "history") => void;
}) {
  const cfg = home.config;
  const coins = home.player?.coins ?? 0;
  const [amount, setAmount] = useState("");
  const [proofName, setProofName] = useState("");
  const [wallet, setWallet] = useState(() => {
    try {
      return localStorage.getItem("spin_wallet") ?? "";
    } catch {
      return "";
    }
  });
  const [sending, setSending] = useState(false);
  const hasWaiting = home.withdrawals.some((w) => w.status === "pending" || w.status === "paying");
  const waiting = hasWaiting && !home.player?.allowMultipleWithdrawals;
  const n = Math.floor(Number(amount) || 0);
  const progress = Math.min(100, (coins / cfg.minWithdrawCoins) * 100);
  const showPublic = home.proofs.showPublic;
  const tabNow = showPublic ? proofTab : "history";

  const submit = async () => {
    if (n < cfg.minWithdrawCoins) {
      toast.error(`The minimum is ${fmtCoins(cfg.minWithdrawCoins)} coins.`);
      return;
    }
    if (n > coins) {
      toast.error("You don't have that many coins.");
      return;
    }
    if (!looksLikeTonAddress(wallet)) {
      toast.error("Enter a valid TON wallet address.");
      return;
    }
    setSending(true);
    try {
      const r = await requestSpinWithdraw({ data: { initData, coins: n, wallet: wallet.trim(), displayName: proofName.trim() } });
      try {
        localStorage.setItem("spin_wallet", wallet.trim());
      } catch {}
      toast.success(`Withdrawal of ${r.ton} TON sent for approval.`);
      setAmount("");
      setProofName("");
      onChanged();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      {home.proofs.showBanner && <ProofBanner url={home.proofs.channelUrl} onOpen={() => document.getElementById("spin-proofs")?.scrollIntoView({ behavior: "smooth" })} />}
      <PlayerWithdrawalOffers initData={initData} app="spin" hideWhenEmpty />
      <section className="rounded-[28px] bg-gradient-to-br from-amber-300 via-pink-500 to-violet-600 p-[3px]">
        <div className="rounded-[25px] bg-[#1b0c3f] p-5 text-center">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-violet-200/70">Your balance</p>
          <div className="mt-1 flex items-center justify-center gap-2">
            <TapStarCoin className="h-10 w-10" />
            <p className="font-display text-4xl text-amber-300">{fmtCoins(coins)}</p>
          </div>
          <p className="text-sm font-bold text-violet-100">≈ {coinsToTon(coins, cfg.coinsPerTon)} TON</p>
          <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-gradient-to-r from-amber-300 to-orange-500" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-1.5 text-[11px] text-violet-200/80">
            {coins >= cfg.minWithdrawCoins
              ? "You can withdraw now!"
              : `${fmtCoins(cfg.minWithdrawCoins - coins)} more coins to reach the ${fmtCoins(cfg.minWithdrawCoins)} minimum`}
          </p>
        </div>
      </section>

      {home.topupOpen && cfg.topup.enabled && <BuyCoins home={home} initData={initData} onChanged={onChanged} />}

      <section className="space-y-3 rounded-[28px] border border-violet-400/25 bg-violet-950/50 p-5">
        <p className="font-display text-xl text-amber-300">Withdraw to TON wallet</p>
        {!cfg.withdrawEnabled ? (
          <p className="text-sm text-violet-100/80">Withdrawals are paused right now. Please check back soon.</p>
        ) : waiting ? (
          <p className="rounded-2xl bg-amber-400/10 p-3 text-sm text-amber-100">Your withdrawal is waiting for approval. You can ask for another one once it's handled.</p>
        ) : (
          <>
            <div>
              <label className="text-xs font-bold text-violet-200">Coins</label>
              <div className="mt-1 flex gap-2">
                <input
                  inputMode="numeric"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ""))}
                  placeholder={`Min ${fmtCoins(cfg.minWithdrawCoins)}`}
                  className="w-full rounded-xl border border-violet-400/30 bg-black/30 px-3 py-2.5 text-white placeholder:text-violet-300/50 focus:border-amber-300 focus:outline-none"
                />
                <button onClick={() => setAmount(String(Math.floor(coins)))} className="rounded-xl bg-white/10 px-3 text-sm font-bold">
                  Max
                </button>
              </div>
              {n > 0 && <p className="mt-1 text-xs text-violet-200/80">You'll get {coinsToTon(n, cfg.coinsPerTon)} TON</p>}
            </div>
            {home.player?.allowWithdrawalNameChange && (
              <div>
                <label className="text-xs font-bold text-violet-200">Name to show on payout proof</label>
                <input
                  value={proofName}
                  maxLength={60}
                  onChange={(e) => setProofName(e.target.value.replace(/[<>]/g, ""))}
                  placeholder="Enter the name you want displayed"
                  className="mt-1 w-full rounded-xl border border-violet-400/30 bg-black/30 px-3 py-2.5 text-white placeholder:text-violet-300/50 focus:border-amber-300 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-violet-200/70">This changes only the name shown on your payout proof, not your account or wallet.</p>
              </div>
            )}
            <div>
              <label className="text-xs font-bold text-violet-200">TON wallet address</label>
              <input
                value={wallet}
                onChange={(e) => setWallet(e.target.value.trim())}
                placeholder="UQ… or EQ…"
                className="mt-1 w-full rounded-xl border border-violet-400/30 bg-black/30 px-3 py-2.5 font-mono text-sm text-white placeholder:text-violet-300/50 focus:border-amber-300 focus:outline-none"
              />
            </div>
            <button
              onClick={submit}
              disabled={sending || coins < cfg.minWithdrawCoins}
              className="w-full rounded-2xl bg-gradient-to-b from-yellow-300 to-orange-500 py-3 font-display text-lg text-[#3b1600] disabled:opacity-50"
            >
              {sending ? "Sending…" : "Request withdrawal"}
            </button>
            <p className="text-[11px] text-violet-200/70">Every withdrawal is checked and approved by the admin before the TON is sent.</p>
          </>
        )}
      </section>

      <section id="spin-proofs" className="scroll-mt-4 rounded-[28px] border border-violet-400/25 bg-violet-950/50 p-5">
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-white/10 pb-3">
          <p className="font-display text-xl text-amber-300">{showPublic ? "Payout proofs" : "My withdrawals"}</p>
          {showPublic && (
            <div className="flex gap-1 rounded-xl bg-black/30 p-1 text-[11px] font-bold">
              {(
                [
                  ["public", "🛡️ Public Proofs"],
                  ["history", "🕘 My History"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setProofTab(k)}
                  className={`rounded-lg px-2.5 py-1.5 ${tabNow === k ? "bg-gradient-to-b from-amber-300 to-orange-500 text-[#3b1600]" : "text-violet-100"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        {tabNow === "public" ? (
          <PublicPayouts list={home.proofs.payouts} url={home.proofs.channelUrl} coinsPerTon={cfg.coinsPerTon} />
        ) : home.withdrawals.length === 0 ? (
          <p className="text-sm text-violet-100/70">No withdrawals yet. Your requests show here as Waiting, Paid or Not approved.</p>
        ) : (
          <ul className="space-y-2">
            {home.withdrawals.map((w) => (
              <li key={w.id} className="rounded-2xl bg-white/5 p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-bold">
                    <TapStarCoin className="h-[18px] w-[18px]" />
                    {fmtCoins(Number(w.coins))} coins <span className="text-violet-200/80">(≈ {Number(w.ton)} TON)</span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${STATUS[w.status]?.cls ?? ""}`}>{STATUS[w.status]?.label ?? w.status}</span>
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-violet-200/70">
                  <span className="font-mono">{shortWallet(w.wallet)}</span>
                  <span>{new Date(w.created_at).toLocaleString()}</span>
                </div>
                {w.status === "paid" && w.tx_hash && (
                  <a
                    className="mt-1 inline-block text-xs text-amber-300 underline"
                    href={w.tx_hash.startsWith("http") ? w.tx_hash : `https://tonviewer.com/transaction/${w.tx_hash}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    🔍 View on Tonviewer
                  </a>
                )}
                {w.status === "rejected" && w.note && <p className="text-xs text-rose-200/80">Reason: {w.note}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

type TopupOrder = Awaited<ReturnType<typeof createSpinTopupOrder>>;
const ORDER_KEY = "spin_topup_order";

/** Buy Spin coins with TON: pay from a TON wallet, the coins arrive once the payment is seen on the blockchain. */
function BuyCoins({ home, initData, onChanged }: { home: Home; initData: string; onChanged: () => void }) {
  const cfg = home.config;
  const [ton, setTon] = useState(() => String(Math.max(cfg.topup.minTon, 1)));
  const [order, setOrder] = useState<TopupOrder | null>(() => {
    try {
      const raw = localStorage.getItem(ORDER_KEY);
      return raw ? (JSON.parse(raw) as TopupOrder) : null;
    } catch {
      return null;
    }
  });
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const amount = Number(ton) || 0;
  const coinsFor = tonToSpinCoins(amount, cfg.topup.coinsPerTon);
  const packs = [cfg.topup.minTon, 1, 5, 10].filter((v, i, a) => v >= cfg.topup.minTon && a.indexOf(v) === i);

  const clear = () => {
    try {
      localStorage.removeItem(ORDER_KEY);
    } catch {}
    setOrder(null);
  };

  const check = useCallback(
    async (o: TopupOrder, quiet: boolean) => {
      if (checking) return;
      setChecking(true);
      try {
        const r = await checkSpinTopupOrder({ data: { initData, memo: o.memo } });
        if (r.status === "paid") {
          toast.success(`+${fmtCoins(r.coins)} coins added to your balance! 💎`);
          clear();
          onChanged();
        } else if (!quiet) {
          toast.message("The payment hasn't arrived yet. TON can take up to a minute.");
        }
      } catch (e) {
        if (!quiet) toast.error(errText(e));
      } finally {
        setChecking(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [initData, checking, onChanged],
  );

  useEffect(() => {
    if (!order) return;
    const id = window.setInterval(() => void check(order, true), 10_000);
    return () => window.clearInterval(id);
  }, [order, check]);

  const buy = async () => {
    if (amount < cfg.topup.minTon) {
      toast.error(`The minimum is ${cfg.topup.minTon} TON.`);
      return;
    }
    setBusy(true);
    try {
      const o = order && order.ton === amount ? order : await createSpinTopupOrder({ data: { initData, ton: amount } });
      setOrder(o);
      try {
        localStorage.setItem(ORDER_KEY, JSON.stringify(o));
      } catch {}
      const { payWithWallet } = await import("@/lib/wallet");
      const r = await payWithWallet(o.wallet, o.nano, o.memo);
      if (r.openedWallet) toast.message("Connect your TON wallet, then tap Pay again.");
      else toast.success("Payment sent. Your coins arrive as soon as TON confirms it.");
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const copy = (t: string) => {
    void navigator.clipboard?.writeText(t);
    toast.success("Copied");
  };

  return (
    <section className="space-y-3 rounded-[28px] border border-sky-300/40 bg-gradient-to-b from-sky-500/15 to-violet-950/50 p-5">
      <div>
        <p className="font-display text-xl text-sky-200">💎 Buy coins with TON</p>
        <p className="text-[11px] text-violet-100/80">
          1 TON = <b className="text-amber-300">{fmtCoins(cfg.topup.coinsPerTon)} coins</b>. Use them in 🏆 Top Prize on any game.
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {packs.map((p) => (
          <button
            key={p}
            onClick={() => setTon(String(p))}
            className={`rounded-full px-3 py-1 text-xs font-extrabold ${amount === p ? "bg-sky-300 text-[#0b1b3a]" : "bg-white/10 text-violet-100"}`}
          >
            {p} TON
          </button>
        ))}
      </div>
      <div>
        <label className="text-xs font-bold text-violet-200">TON amount</label>
        <input
          inputMode="decimal"
          value={ton}
          onChange={(e) => setTon(e.target.value.replace(/[^0-9.]/g, "").slice(0, 10))}
          className="mt-1 w-full rounded-xl border border-violet-400/30 bg-black/30 px-3 py-2.5 text-white focus:border-sky-300 focus:outline-none"
        />
        {coinsFor > 0 && <p className="mt-1 text-xs text-violet-200/80">You'll get {fmtCoins(coinsFor)} coins</p>}
      </div>
      <button
        onClick={buy}
        disabled={busy}
        className="w-full rounded-2xl bg-gradient-to-b from-sky-300 to-blue-600 py-3 font-display text-lg text-white shadow-[0_4px_0_#1e3a8a] disabled:opacity-50"
      >
        {busy ? "Opening wallet…" : `Pay ${amount || 0} TON`}
      </button>
      {order && (
        <div className="space-y-2 rounded-2xl bg-black/30 p-3 text-xs text-violet-100/90">
          <p className="font-bold text-amber-200">⏳ Waiting for your payment of {order.ton} TON</p>
          <p>Paying from another wallet? Send exactly {order.ton} TON with this comment, or the coins can't be matched to you:</p>
          <button className="block w-full break-all rounded-lg bg-white/5 p-2 text-left font-mono" onClick={() => copy(order.wallet)}>
            To: {order.wallet} 📋
          </button>
          <button className="block w-full rounded-lg bg-white/5 p-2 text-left font-mono" onClick={() => copy(order.memo)}>
            Comment: {order.memo} 📋
          </button>
          <div className="flex gap-2">
            <button onClick={() => void check(order, false)} disabled={checking} className="flex-1 rounded-xl bg-amber-300 py-2 font-bold text-[#3b1600] disabled:opacity-60">
              {checking ? "Checking…" : "I've paid, check now"}
            </button>
            <button onClick={clear} className="rounded-xl bg-white/10 px-3 font-bold">
              Cancel
            </button>
          </div>
        </div>
      )}
      {home.topups.length > 0 && (
        <ul className="space-y-1 text-[11px] text-violet-200/80">
          {home.topups.slice(0, 3).map((t) => (
            <li key={t.memo} className="flex justify-between">
              <span>✅ {Number(t.ton)} TON → {fmtCoins(Number(t.coins))} coins</span>
              <span>{t.paid_at ? new Date(t.paid_at).toLocaleDateString() : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** "Official payout proofs" banner with the payout channel link, like the main app's. */
type TickerItem = Home["proofs"]["ticker"][number];

/** Moving line of real paid withdrawals at the top. With none yet, it shows the minimum withdrawal. */
function WithdrawTicker({ initial, minCoins, coinsPerTon }: { initial: TickerItem[]; minCoins: number; coinsPerTon: number }) {
  const [items, setItems] = useState<TickerItem[]>(initial);
  useEffect(() => setItems(initial), [initial]);
  useEffect(() => {
    const t = setInterval(() => {
      getSpinTicker()
        .then((list) => Array.isArray(list) && setItems(list))
        .catch(() => {});
    }, 60_000);
    return () => clearInterval(t);
  }, []);

  // Keep a single ticker row and rotate the order periodically so every payout
  // remains visible without creating multiple staggered lanes.
  const [order, setOrder] = useState<TickerItem[]>(initial);
  useEffect(() => {
    setOrder(items.length === 4 ? [items[3]!, items[0]!, items[2]!, items[1]!] : items);
  }, [items]);
  useEffect(() => {
    const t = setInterval(() => {
      setOrder((current) => {
        if (current.length < 2) return current;
        const next = [...current];
        // Shuffle the whole sequence and avoid leaving it in the same order.
        for (let i = next.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [next[i], next[j]] = [next[j]!, next[i]!];
        }
        if (next.every((item, index) => String(item.id) === String(current[index]?.id))) {
          next.push(next.shift()!);
        }
        return next;
      });
    }, 7_000);
    return () => clearInterval(t);
  }, []);

  const minTon = coinsToTon(minCoins, coinsPerTon);
  const lines =
    order.length > 0
      ? order.map((w) => ({
          key: String(w.id),
          text: (
            <>
              🎉 <b className="text-amber-200">{w.name}</b> {w.status === "paid" ? "withdrew" : "requested a withdrawal of"} <b className="text-amber-300">{fmtCoins(w.coins)} MUT</b>
              {w.ton > 0 && <span className="text-emerald-300"> ({w.ton} TON)</span>}
            </>
          ),
        }))
      : [
          {
            key: "min",
            text: (
              <>
                💎 Withdraw from <b className="text-amber-300">{fmtCoins(minCoins)} MUT</b>
                {minTon > 0 && <span className="text-emerald-300"> ({minTon} TON)</span>}
              </>
            ),
          },
        ];
  const seconds = Math.max(20, lines.length * 6);
  return (
    <div className="-mx-4 mb-4 overflow-hidden border-y border-amber-300/25 bg-gradient-to-r from-violet-950/80 via-fuchsia-950/60 to-violet-950/80 py-2" aria-label="Recent withdrawals">
      <div className="overflow-hidden">
        <div className="spin-ticker flex w-max whitespace-nowrap text-xs text-violet-50" style={{ animationDuration: `${seconds}s` }}>
          {[0, 1].map((copy) => (
            <div key={copy} className="flex shrink-0" style={{ minWidth: "28rem" }} aria-hidden={copy === 1}>
              {lines.map((l) => (
                <span key={`${copy}-${l.key}`} className="px-5">{l.text}</span>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ProofBanner({ url, onOpen }: { url: string; onOpen?: () => void }) {
  return (
    <section className="rounded-[24px] border border-emerald-300/40 bg-gradient-to-r from-emerald-500/15 via-violet-950/60 to-emerald-500/10 p-4">
      <div className="flex items-center gap-3">
        <TapStarCoin className="h-11 w-11 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="font-display text-base text-emerald-200">🛡️ Official Payout Proofs</p>
          <p className="text-[11px] leading-relaxed text-violet-100/80">
            Every TON withdrawal is sent on the TON blockchain{url ? " and posted to our public Telegram channel" : ""} with its transaction link.
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {onOpen && (
          <button onClick={onOpen} className="rounded-full bg-gradient-to-b from-amber-300 to-orange-500 px-3.5 py-1.5 text-[11px] font-black text-[#3b1600]">
            👀 See proofs
          </button>
        )}
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer" className="rounded-full bg-emerald-400/20 px-3.5 py-1.5 text-[11px] font-bold text-emerald-100">
            View payout channel ↗
          </a>
        )}
      </div>
    </section>
  );
}

const NET_LABEL: Record<SpinAdNetwork, string> = { adsgram: "Adsgram", monetag: "Monetag" };

/** One button per ad network (Adsgram, Monetag), or a single button when only one is set up. */
function NetButtons({
  nets,
  busy,
  disabled,
  label,
  onWatch,
  tone,
  cooldownMs = 0,
}: {
  nets: SpinAdNetwork[];
  busy: boolean;
  disabled: boolean;
  label: string;
  onWatch: (n: SpinAdNetwork) => void;
  tone: "sky" | "amber";
  cooldownMs?: number;
}) {
  if (cooldownMs > 0 && !busy) {
    return (
      <div
        role="status"
        className="mt-3 flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-3 py-2.5 font-display text-sm text-violet-100/90"
      >
        <span aria-hidden>⏳</span>
        <span>
          Next ad in <b className="tabular-nums text-amber-300">{fmtCountdown(cooldownMs)}</b>
        </span>
      </div>
    );
  }
  const cls =
    tone === "sky"
      ? "bg-gradient-to-b from-sky-300 to-blue-600 text-white shadow-[0_4px_0_#1e3a8a]"
      : "bg-gradient-to-b from-yellow-300 to-orange-500 text-[#3b1600] shadow-[0_4px_0_#9a3412]";
  return (
    <div className={`mt-3 grid gap-2 ${nets.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
      {nets.map((n) => (
        <button
          key={n}
          onClick={() => onWatch(n)}
          disabled={busy || disabled}
          className={`rounded-2xl px-3 py-2.5 font-display text-sm disabled:opacity-50 ${cls}`}
        >
          {busy ? "Loading ad…" : nets.length > 1 ? `▶ ${NET_LABEL[n]}` : `▶ ${label}`}
        </button>
      ))}
    </div>
  );
}

/** Game bonus: watch an optional ad for extra plays of the game the player is on. */
function GameBonus({
  game,
  plays,
  playsLeft,
  left,
  limit,
  nets,
  busy,
  disabled,
  cooldownMs,
  onWatch,
}: {
  game: SpinGameId;
  plays: number;
  playsLeft: number | null;
  left: number | null;
  limit: number;
  nets: SpinAdNetwork[];
  busy: boolean;
  disabled: boolean;
  cooldownMs: number;
  onWatch: (n: SpinAdNetwork) => void;
}) {
  const out = left !== null && left <= 0;
  const empty = playsLeft !== null && playsLeft <= 0;
  return (
    <section
      className={`mt-4 rounded-[24px] border p-4 ${
        empty ? "border-amber-300/60 bg-gradient-to-r from-amber-500/25 via-violet-950/60 to-orange-500/20 shadow-[0_0_24px_rgba(251,191,36,0.25)]" : "border-amber-300/30 bg-gradient-to-r from-amber-500/10 via-violet-950/60 to-orange-500/10"
      }`}
    >
      <p className="font-display text-lg text-amber-200">🎁 Game bonus</p>
      <p className="text-[11px] text-violet-100/85">
        {empty ? "Out of plays? " : ""}Watch an ad and get <b className="text-amber-300">+{plays} plays</b> of {SPIN_GAME_INFO[game].emoji} {SPIN_GAME_INFO[game].name}.
        {left !== null ? ` ${left} of ${limit} bonus ads left today.` : ""}
      </p>
      {out ? (
        <p className="mt-3 rounded-2xl bg-white/5 py-2.5 text-center text-sm font-bold text-violet-200/80">Done for today. Come back tomorrow!</p>
      ) : (
        <NetButtons nets={nets} busy={busy} disabled={disabled} label={`Watch ad · +${plays} plays`} onWatch={onWatch} tone="amber" cooldownMs={cooldownMs} />
      )}
    </section>
  );
}

/** "Watch ads" card: optional ads that pay coins, separate from the games. */
function WatchAds({
  coinsEach,
  left,
  limit,
  nets,
  busy,
  disabled,
  cooldownMs,
  onWatch,
}: {
  coinsEach: number;
  left: number | null;
  limit: number;
  nets: SpinAdNetwork[];
  busy: boolean;
  disabled: boolean;
  cooldownMs: number;
  onWatch: (n: SpinAdNetwork) => void;
}) {
  const out = left !== null && left <= 0;
  return (
    <section className="mt-4 rounded-[24px] border border-sky-300/40 bg-gradient-to-r from-sky-500/15 via-violet-950/60 to-fuchsia-500/15 p-4">
      <p className="font-display text-lg text-sky-200">📺 Watch ads for coins</p>
      <p className="text-[11px] text-violet-100/80">
        Earn <b className="text-amber-300">{fmtCoins(coinsEach)} coins</b> for each ad you choose to watch.
        {left !== null ? ` ${left} of ${limit} left today.` : ""}
      </p>
      {out ? (
        <p className="mt-3 rounded-2xl bg-white/5 py-2.5 text-center text-sm font-bold text-violet-200/80">Done for today. Come back tomorrow!</p>
      ) : (
        <NetButtons nets={nets} busy={busy} disabled={disabled} label={`Watch ad · +${fmtCoins(coinsEach)}`} onWatch={onWatch} tone="sky" cooldownMs={cooldownMs} />
      )}
    </section>
  );
}

/** Recent paid withdrawals everyone can check on Tonviewer. */
function PublicPayouts({ list, url, coinsPerTon }: { list: Home["proofs"]["payouts"]; url: string; coinsPerTon: number }) {
  return (
    <div>
      <p className="mb-3 text-[11px] text-violet-200/70">Historical verified Ninja Turtle payouts and current Perfect Spin payouts. Ninja Turtle amounts remain in Mutagen; every receipt includes its TON transaction link.</p>
      {list.length === 0 ? (
        <p className="rounded-2xl bg-white/5 p-3 text-center text-sm text-violet-100/70">
          The first payouts will show here.
          {url && (
            <>
              {" "}
              <a href={url} target="_blank" rel="noopener noreferrer" className="font-bold text-amber-300 underline">
                Open the payout channel
              </a>
            </>
          )}
        </p>
      ) : (
        <ul className="space-y-2">
          {list.map((p) => (
            <li key={p.id} className="rounded-2xl bg-white/5 p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-bold">
                  <TapStarCoin className="h-[22px] w-[22px]" />
                  {p.name}
                </span>
                <span className="font-display text-emerald-300">+{p.ton} TON</span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-violet-200/70">
                <span className="font-mono">{p.wallet}</span>
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-bold text-emerald-300">✅ Paid</span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-violet-200/70">
                <span>{fmtCoins(p.coins)} {p.currency_label || "coins"}{p.source_app ? ` · ${p.source_app}` : ""}</span>
                <span>{p.paid_at ? new Date(p.paid_at).toLocaleDateString() : ""}</span>
              </div>
              {p.tx_hash && (
                <a
                  className="mt-1 inline-block text-xs text-amber-300 underline"
                  href={p.tx_hash.startsWith("http") ? p.tx_hash : `https://tonviewer.com/transaction/${p.tx_hash}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  🔍 View on Tonviewer
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------- Invite friends ---------- */

function Friends({ home }: { home: Home }) {
  const cfg = home.config;
  const r = cfg.referral;
  const ref = home.referrals;
  const link = ref?.link ?? "";
  const shareText = `🎰 Play ${cfg.name} with me and win coins you can withdraw as TON!${r.friendBonus > 0 ? ` Join with my link and get ${fmtCoins(r.friendBonus)} bonus coins.` : ""}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Invite link copied");
    } catch {
      toast.error("Couldn't copy. Press and hold the link to copy it.");
    }
  };
  const share = () => {
    const url = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(shareText)}`;
    const wa = (window as any).Telegram?.WebApp;
    if (wa?.openTelegramLink) wa.openTelegramLink(url);
    else window.open(url, "_blank");
  };

  const rules: string[] = [];
  if (r.friendBonus > 0) rules.push(`Your friend gets ${fmtCoins(r.friendBonus)} bonus coins for joining with your link.`);
  if (r.activeBonus > 0) rules.push(`You get ${fmtCoins(r.activeBonus)} coins when a friend plays ${r.activePlays} ${r.activePlays === 1 ? "time" : "times"}.`);
  if (r.topupPct > 0) rules.push(`You get ${r.topupPct}% of the coins your friends buy with TON, every time.`);
  rules.push("Only new players count, and you can't invite yourself.");

  return (
    <div className="space-y-4">
      <section className="rounded-[28px] border border-amber-300/30 bg-gradient-to-b from-violet-900/60 to-[#120830]/90 p-5 text-center shadow-[0_20px_60px_rgba(0,0,0,0.45)]">
        <p className="text-5xl">👥</p>
        <h2 className="mt-2 font-display text-2xl text-amber-300">Invite friends, earn coins</h2>
        <ul className="mt-3 space-y-1.5 text-left text-sm text-violet-100/90">
          {rules.map((t) => (
            <li key={t} className="flex gap-2">
              <span className="text-amber-300">✦</span>
              <span>{t}</span>
            </li>
          ))}
        </ul>
        {link ? (
          <>
            <div className="mt-4 break-all rounded-2xl border border-violet-400/30 bg-black/30 px-3 py-2.5 text-left font-mono text-xs text-violet-100 select-all">{link}</div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button onClick={share} className="rounded-2xl bg-gradient-to-b from-yellow-300 to-orange-500 py-3 font-display text-base text-[#3b1600]">
                📤 Share
              </button>
              <button onClick={copy} className="rounded-2xl border border-amber-300/50 bg-white/5 py-3 font-display text-base text-amber-200">
                📋 Copy link
              </button>
            </div>
          </>
        ) : (
          <p className="mt-4 rounded-2xl bg-white/5 p-3 text-sm text-violet-100/80">Invite links aren't ready yet. Please check back soon.</p>
        )}
      </section>

      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          ["Friends", String(ref?.count ?? 0)],
          ["Active", String(ref?.activeCount ?? 0)],
          ["Earned", fmtCoins(ref?.earned ?? 0)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-violet-400/25 bg-violet-950/60 p-3">
            <p className="font-display text-xl text-amber-300">{value}</p>
            <p className="text-[11px] font-bold uppercase tracking-wider text-violet-200/70">{label}</p>
          </div>
        ))}
      </div>
      {(ref?.topupEarned ?? 0) > 0 && (
        <p className="text-center text-xs text-violet-200/80">Including {fmtCoins(ref!.topupEarned)} coins from friends' top-ups</p>
      )}

      <section className="rounded-[28px] border border-violet-400/25 bg-violet-950/50 p-5">
        <h3 className="mb-3 font-display text-lg text-amber-200">Your friends</h3>
        {!ref || ref.friends.length === 0 ? (
          <p className="text-center text-sm text-violet-100/70">No friends yet. Share your link to start earning.</p>
        ) : (
          <ul className="space-y-2">
            {ref.friends.map((f, i) => (
              <li key={`${f.joined_at}-${i}`} className="flex items-center justify-between gap-3 rounded-2xl bg-white/5 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate font-bold">{f.name}</p>
                  <p className="truncate text-xs text-violet-200/70">
                    {f.username ? `@${f.username} · ` : ""}
                    {f.active ? "Active ✅" : `${Math.min(f.plays, r.activePlays)} of ${r.activePlays} plays`}
                  </p>
                </div>
                <p className="shrink-0 font-display text-amber-300">{f.earned > 0 ? `+${fmtCoins(f.earned)}` : "—"}</p>
              </li>
            ))}
          </ul>
        )}
        {ref && ref.count > ref.friends.length && (
          <p className="mt-2 text-center text-xs text-violet-200/70">Showing your newest {ref.friends.length} of {ref.count} friends</p>
        )}
      </section>
    </div>
  );
}
