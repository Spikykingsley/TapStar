import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Gamepad2, Trophy, ListChecks, Users, Wallet as WalletIcon } from "lucide-react";
import {
  checkArcadeTopupOrder,
  createArcadeTopupOrder,
  getArcadeHome,
  getArcadeTicker,
  finishArcadeGame,
  getArcadeBoard,
  startArcadeChallengeFn,
  startArcadeGame,
  requestArcadeWithdraw,
  watchArcadeBonusAd,
  watchArcadePlayBonus,
} from "@/lib/arcade.functions";
import { ArcadeTasks } from "@/components/arcade/ArcadeTasks";
import { AppTasks, useAppTaskCount } from "@/components/tasklink/AppTasks";
import { ArcadeChip } from "@/components/arcade/ArcadeChip";
import {
  ARCADE_GAME_IDS,
  ARCADE_GAME_INFO,
  adCooldownMs,
  adsLeft,
  adsNeeded,
  fmtCountdown,
  coinsToTon,
  fmtCoins,
  challengeWin,
  tonToArcadeCoins,
  topPlaysToday,
  looksLikeTonAddress,
  shortWallet,
  type ArcadeGameId,
  type ArcadeResult,
} from "@/lib/arcade";
import { readWebSession } from "@/hooks/useTelegram";
import { showArcadeAd, arcadeAdMessage, notConfirmedText, arcadeNetworks, type ArcadeAdNetwork } from "@/components/arcade/arcadeAd";
import { ArcadeGame } from "@/components/arcade/ArcadeGames";
import { PlayerWithdrawalOffers } from "@/components/ManualWithdrawalOffers";

// Arcade: opened by its own Telegram bot (Mini App URL: https://<your-app>/arcade).
const ARCADE_OG_IMAGE = "https://tapstars.evangkingsleyanijah.workers.dev/arcade-og.jpg";
const ARCADE_LOGO = "/arcade/logo.webp";
/** Cover art for each game. */
const GAME_ART: Record<ArcadeGameId, string> = {
  stack: "/arcade/games/stack.webp",
  slice: "/arcade/games/slice.webp",
  flappy: "/arcade/games/flappy.webp",
  merge: "/arcade/games/merge.webp",
  snake: "/arcade/games/snake.webp",
};

export const Route = createFileRoute("/arcade")({
  head: () => ({
    meta: [
      { title: "Pixel Rush Arcade" },
      { property: "og:title", content: "Pixel Rush Arcade" },
      { name: "twitter:title", content: "Pixel Rush Arcade" },
      { name: "theme-color", content: "#07051a" },
      { name: "description", content: "Play Stack Tower, Fruit Slice, Flappy Ninja, 2048 and Snake, climb the weekly leaderboard and win coins you can withdraw as TON." },
      { property: "og:description", content: "Play Stack Tower, Fruit Slice, Flappy Ninja, 2048 and Snake, climb the weekly leaderboard and win coins you can withdraw as TON." },
      { name: "twitter:description", content: "Play Stack Tower, Fruit Slice, Flappy Ninja, 2048 and Snake, climb the weekly leaderboard and win coins you can withdraw as TON." },
      { property: "og:image", content: ARCADE_OG_IMAGE },
      { name: "twitter:image", content: ARCADE_OG_IMAGE },
      { property: "og:site_name", content: "Pixel Rush Arcade" },
    ],
    links: [
      { rel: "icon", href: "/arcade-icon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/arcade-icon.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Orbitron:wght@600;700;800;900&family=Inter:wght@400;500;600;700;800&display=swap" },
    ],
  }),
  component: ArcadePage,
});

type Home = Awaited<ReturnType<typeof getArcadeHome>>;

function login(): string {
  if (typeof window === "undefined") return "";
  return (window as any).Telegram?.WebApp?.initData || readWebSession() || "";
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error:\s*/, "");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const STYLES = `
@keyframes arcade-bulb { 0%,100% { opacity: 1 } 50% { opacity: .25 } }
.arcade-bulb { animation: arcade-bulb 1s infinite; filter: drop-shadow(0 0 4px #fde68a); }
.arcade-bulb-alt { animation-delay: .5s; }
@keyframes arcade-shine { 0% { left: -50% } 60%,100% { left: 130% } }
.arcade-shine { animation: arcade-shine 2.6s infinite; }
@keyframes arcade-shake { 0%,100% { transform: rotate(0) } 20% { transform: rotate(-8deg) scale(1.05) } 40% { transform: rotate(8deg) scale(1.05) } 60% { transform: rotate(-6deg) } 80% { transform: rotate(6deg) } }
.arcade-shake { animation: arcade-shake .45s infinite; }
@keyframes arcade-dice { 0% { transform: rotate(0) translateY(0) } 25% { transform: rotate(90deg) translateY(-14px) } 50% { transform: rotate(180deg) } 75% { transform: rotate(270deg) translateY(-10px) } 100% { transform: rotate(360deg) } }
.arcade-dice-roll { animation: arcade-dice .35s linear infinite; }
@keyframes arcade-pop { 0% { transform: scale(.4); opacity: 0 } 70% { transform: scale(1.15) } 100% { transform: scale(1); opacity: 1 } }
.arcade-pop { animation: arcade-pop .45s ease-out both; }
@keyframes arcade-twinkle { 0%,100% { opacity: .15; transform: scale(.8) } 50% { opacity: .9; transform: scale(1.2) } }
.arcade-star { animation: arcade-twinkle 3s infinite; }
@keyframes arcade-rain { 0% { transform: translateY(-20vh) rotate(0) } 100% { transform: translateY(110vh) rotate(540deg) } }
.arcade-coin-rain { animation: arcade-rain 1.8s ease-in forwards; }
@keyframes arcade-proof-slide { 0% { opacity: 0; transform: translateY(14px) } 18%,82% { opacity: 1; transform: translateY(0) } 100% { opacity: 0; transform: translateY(-10px) } }
.arcade-proof-slide { animation: arcade-proof-slide .65s ease-out both; }
@media (prefers-reduced-motion: reduce) { .arcade-proof-slide { animation: none; } }

/* ---- Arcade look: midnight purple with neon cyan and magenta ---- */
.lv-arcade {
  --color-violet-950: #0c0824; --color-violet-900: #1a1240;
  --color-amber-300: #fcd34d; --color-amber-200: #fde68a;
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background:
    radial-gradient(120% 60% at 50% -10%, rgba(139, 92, 246, 0.30), transparent 60%),
    radial-gradient(80% 50% at 100% 100%, rgba(236, 72, 153, 0.14), transparent 70%),
    radial-gradient(70% 40% at 0% 70%, rgba(34, 211, 238, 0.12), transparent 70%),
    #07051a;
}
.lv-arcade .font-display { font-family: "Orbitron", "Inter", sans-serif; font-weight: 800; letter-spacing: .03em; }
.lv-felt {
  background-image:
    linear-gradient(rgba(139,92,246,.07) 1px, transparent 1px),
    linear-gradient(90deg, rgba(139,92,246,.07) 1px, transparent 1px);
  background-size: 28px 28px;
}
.lv-goldline { height: 1px; background: linear-gradient(90deg, transparent, rgba(34,211,238,.7), rgba(236,72,153,.7), transparent); }
.lv-gold-text { background: linear-gradient(90deg, #67e8f9 0%, #a78bfa 50%, #f472b6 100%); -webkit-background-clip: text; background-clip: text; color: transparent; }
.lv-arcade section, .lv-arcade nav > div { box-shadow: inset 0 1px 0 rgba(167,139,250,.12), 0 18px 50px rgba(0,0,0,.45); }

/* Loading screen */
@keyframes lv-spin { to { transform: rotate(360deg) } }
.lv-wheel { animation: lv-spin 3.2s linear infinite; }
.lv-wheel-rev { animation: lv-spin 6s linear infinite reverse; }
@keyframes lv-reel { 0% { transform: translateY(0) } 100% { transform: translateY(-50%) } }
.lv-reel { animation: lv-reel .9s linear infinite; }
.lv-reel-2 { animation-duration: .75s; }
.lv-reel-3 { animation-duration: 1.05s; }
@keyframes lv-bar { 0% { transform: translateX(-100%) } 100% { transform: translateX(250%) } }
.lv-bar { animation: lv-bar 1.4s ease-in-out infinite; }
@keyframes lv-fade { from { opacity: 0; transform: translateY(6px) } to { opacity: 1; transform: none } }
.lv-fade { animation: lv-fade .6s ease-out both; }
@keyframes lv-hop { 0%,100% { transform: translateY(0) } 40% { transform: translateY(-14px) } }
.lv-hop { display: inline-block; animation: lv-hop 1s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .lv-wheel, .lv-wheel-rev, .lv-reel, .lv-bar, .lv-hop { animation: none; } }
`;


function ArcadePage() {
  const [initData, setInitData] = useState("");
  const [home, setHome] = useState<Home | null>(null);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState<"play" | "ranks" | "tasks" | "friends" | "wallet">("play");
  const [game, setGame] = useState<ArcadeGameId>("stack");
  const [busy, setBusy] = useState(false);
  const [win, setWin] = useState<ArcadeResult | null>(null);
  /** Which ad of the play is showing, when a play needs more than one. */
  const [adStep, setAdStep] = useState<{ n: number; of: number } | null>(null);
  const [proofTab, setProofTab] = useState<"public" | "history">("public");
  const [bonusBusy, setBonusBusy] = useState(false);
  const [extraBusy, setExtraBusy] = useState(false);
  /** The game being played right now (started on the server). */
  const [run, setRun] = useState<{ id: string; game: ArcadeGameId; stake: number; target: number } | null>(null);
  /** Sending the score of a finished game. */
  const [sending, setSending] = useState(false);
  /** Bumped after each game, so the leaderboard reloads. */
  const [boardKey, setBoardKey] = useState(0);
  /** Free (ads) or Challenge (play with part of the balance). */
  const [mode, setMode] = useState<"free" | "top">("free");
  const [stakeText, setStakeText] = useState("");
  /** Server clock minus this phone's clock, so the ad countdown matches the server. */
  const [clockSkew, setClockSkew] = useState(0);
  /** Ticks every second while the ad cooldown is running, so the countdown moves. */
  const [nowTick, setNowTick] = useState(() => Date.now());

  const load = useCallback(async (auth: string) => {
    try {
      const asked = Date.now();
      const h = await getArcadeHome({ data: { initData: auth } });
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
      wa?.setHeaderColor?.("#0b0720");
      wa?.setBackgroundColor?.("#07051a");
    } catch {}
    const auth = login();
    setInitData(auth);
    void load(auth);
  }, [load]);

  const cfg = home?.config;
  useEffect(() => {
    if (!cfg?.name) return;
    document.title = cfg.name;
    try {
      localStorage.setItem("lv-arcade-name", cfg.name);
    } catch {}
  }, [cfg?.name]);
  const enabledGames = useMemo(() => (cfg ? ARCADE_GAME_IDS.filter((g) => cfg.games[g].enabled) : []), [cfg]);
  useEffect(() => {
    if (enabledGames.length && !enabledGames.includes(game)) setGame(enabledGames[0]!);
  }, [enabledGames, game]);

  const topOn = !!cfg?.topPrize.enabled && mode === "top";
  useEffect(() => {
    if (!cfg) return;
    if (!stakeText) setStakeText(String(cfg.topPrize.minStake));
    if (!cfg.topPrize.enabled && mode === "top") setMode("free");
  }, [cfg, stakeText, mode]);

  /** Starts a game: watches its ads (free) or puts in the stake (Challenge), then the game appears. */
  const start = useCallback(async () => {
    if (!home || !cfg || busy || run || !home.player) return;
    const target = cfg.scoring[game].target;
    if (topOn) {
      const stake = Math.floor(Number(stakeText) || 0);
      if (stake < cfg.topPrize.minStake) {
        toast.error(`The smallest amount is ${fmtCoins(cfg.topPrize.minStake)} coins.`);
        return;
      }
      if (stake > cfg.topPrize.maxStake) {
        toast.error(`The biggest amount is ${fmtCoins(cfg.topPrize.maxStake)} coins.`);
        return;
      }
      if (stake > home.player.coins) {
        toast.error("You don't have enough coins. Lower the amount or buy coins in Wallet.");
        return;
      }
      setBusy(true);
      try {
        const r = await startArcadeChallengeFn({ data: { initData, game, stake } });
        setHome((h) => (h ? { ...h, player: r.player } : h));
        setRun({ id: r.runId, game, stake: r.stake, target });
      } catch (e) {
        toast.error(errText(e));
      } finally {
        setBusy(false);
      }
      return;
    }
    setBusy(true);
    type Proof = { provider: "none" } | { provider: "adsgram"; clicked?: boolean } | { provider: "monetag"; ymid: string };
    // Sends one ad (or none) to the server, waiting while the ad network confirms it.
    // Still unconfirmed after ~15s: the ad counts at the admin's percent (when that is on).
    const send = async (ad: Proof) => {
      for (let i = 0; i < 8; i++) {
        const r = await startArcadeGame({ data: { initData, game, ad } });
        if (!r.pending) return r;
        await wait(2000);
      }
      if (ad.provider !== "none") {
        const r = await startArcadeGame({ data: { initData, game, ad: { ...ad, unconfirmed: true } } });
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
        const out = await showArcadeAd(home.ads, initData, cfg.requireAdClick);
        if (out.result !== "ok") {
          toast.error(arcadeAdMessage(out.result, undefined, "reason" in out ? out.reason : undefined));
          return;
        }
        r = await send(out.proof);
        if (!r) {
          toast.error(notConfirmedText(out.proof.provider, cfg.requireAdClick));
          return;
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
      if (!r || r.pending || r.needMore !== 0) return;
      const done = r as unknown as { runId: string; partialPct?: number; player: typeof r.player };
      const pct = Number(done.partialPct) || 0;
      if (pct) toast.info(`Your ad wasn't confirmed, so this game pays ${pct}% of its coins. Tap inside the ad next time for the full amount!`);
      setHome((h) =>
        h
          ? {
              ...h,
              player: done.player,
              playsLeft: h.playsLeft ? { ...h.playsLeft, [game]: h.playsLeft[game] === null ? null : Math.max(0, (h.playsLeft[game] ?? 0) - 1) } : h.playsLeft,
            }
          : h,
      );
      setRun({ id: done.runId, game, stake: 0, target: 0 });
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setAdStep(null);
      setBusy(false);
    }
  }, [home, cfg, busy, run, initData, game, topOn, stakeText]);

  /** The game ended: sends the score and shows what it paid. */
  const finish = useCallback(
    async (score: number) => {
      const r0 = run;
      if (!r0) return;
      setSending(true);
      for (let i = 0; i < 3; i++) {
        try {
          const r = await finishArcadeGame({ data: { initData, runId: r0.id, score } });
          setHome((h) => (h ? { ...h, player: r.player, bests: { ...(h.bests ?? {}), [r.result.game]: r.result.best } } : h));
          setWin(r.result as ArcadeResult);
          setBoardKey((k) => k + 1);
          break;
        } catch (e) {
          const msg = errText(e);
          // A network error: try again. Anything the server refused is final.
          if (i < 2 && /fetch|network|load failed|timeout/i.test(msg)) {
            await wait(1500);
            continue;
          }
          toast.error(msg);
          break;
        }
      }
      setSending(false);
      setRun(null);
    },
    [run, initData],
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
  const watchForCoins = useCallback(async (net?: ArcadeAdNetwork) => {
    if (!home || !cfg || busy || bonusBusy || extraBusy || !home.player) return;
    if (coolingDown()) return;
    setBonusBusy(true);
    try {
      const out = await showArcadeAd(home.ads, initData, cfg.requireAdClick, net);
      if (out.result !== "ok") {
        toast.error(arcadeAdMessage(out.result, "Watch the whole ad to get your coins.", "reason" in out ? out.reason : undefined));
        return;
      }
      for (let i = 0; i < 9; i++) {
        // Last try: still unconfirmed, so the ad counts at the admin's percent.
        const ad = i === 8 ? { ...out.proof, unconfirmed: true } : out.proof;
        const r = await watchArcadeBonusAd({ data: { initData, ad } });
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
  const watchForPlays = useCallback(async (net?: ArcadeAdNetwork) => {
    if (!home || !cfg || busy || bonusBusy || extraBusy || !home.player) return;
    if (coolingDown()) return;
    const g = game;
    setExtraBusy(true);
    try {
      const out = await showArcadeAd(home.ads, initData, cfg.requireAdClick, net);
      if (out.result !== "ok") {
        toast.error(arcadeAdMessage(out.result, "Watch the whole ad to get your extra plays.", "reason" in out ? out.reason : undefined));
        return;
      }
      for (let i = 0; i < 9; i++) {
        const ad = i === 8 ? { ...out.proof, unconfirmed: true } : out.proof;
        const r = await watchArcadePlayBonus({ data: { initData, game: g, ad } });
        if (!r.pending) {
          toast.success(
            r.partialPct
              ? `+${r.plays} plays of ${ARCADE_GAME_INFO[g].name} (${r.partialPct}%). Tap inside the ad next time for all of them!`
              : `+${r.plays} plays of ${ARCADE_GAME_INFO[g].name}!`,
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
    setTimeout(() => document.getElementById("arcade-proofs")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };

  const coins = home?.player?.coins ?? 0;
  const ton = cfg ? coinsToTon(coins, cfg.coinsPerTon) : 0;
  const playAds = cfg && home ? adsNeeded(cfg, game, home.ads.enabled) : 0;
  const anyAds = !!cfg && !!home && cfg.requireAd && home.ads.enabled;
  const showBonus = !!cfg && !!home?.player && cfg.adReward.enabled && home.ads.enabled;
  const nets = home ? arcadeNetworks(home.ads) : [];
  const showExtra = !!cfg && !!home?.player && cfg.playBonus.enabled && home.ads.enabled && (cfg.games[game]?.dailyLimit ?? 0) > 0;
  const appTaskCount = useAppTaskCount("arcade", initData);
  const showTasks = appTaskCount > 0 || !!cfg && (cfg.tasks.some((t) => t.enabled && t.url) || (cfg.sponsor.enabled && !!cfg.sponsor.blockId && home?.ads.enabled !== false));

  return (
    <div className="lv-arcade relative min-h-screen overflow-hidden text-white">
      <style>{STYLES}</style>
      <div className="lv-felt pointer-events-none fixed inset-0 opacity-70" />
      <div className="pointer-events-none fixed inset-x-0 top-0 h-40 bg-gradient-to-b from-black/50 to-transparent" />

      <div className="relative mx-auto flex min-h-screen max-w-md flex-col px-4 pb-28 pt-4">
        {!home && !loadError && <ArcadeLoader />}

        {home && (
          <header className="lv-fade mb-3 flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <img src={ARCADE_LOGO} alt="" width={44} height={44} className="h-11 w-11 shrink-0 rounded-2xl object-cover shadow-[0_6px_18px_rgba(139,92,246,0.45)] ring-1 ring-white/15" />
              <div className="min-w-0">
                <h1 className="lv-gold-text font-display text-[19px] leading-[1.05] tracking-[0.06em]">
                  {(() => {
                    const w = (cfg?.name ?? "").toUpperCase().split(" ");
                    const tail = w.length > 1 ? w.pop() : "";
                    return (
                      <>
                        <span className="block whitespace-nowrap">{w.join(" ")}</span>
                        {tail && <span className="block text-[11px] tracking-[0.5em]">{tail}</span>}
                      </>
                    );
                  })()}
                </h1>
                <p className="mt-1 text-[9px] font-semibold uppercase tracking-[0.28em] text-violet-200/70">{anyAds ? "Watch · Play · Win" : "Play · Win · Withdraw"}</p>
              </div>
            </div>
            {home?.player && (
              <button
                onClick={() => setTab("wallet")}
                className="shrink-0 rounded-2xl border border-white/10 bg-white/[0.06] px-3 py-1.5 text-right shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur transition active:scale-[0.97]"
              >
                <p className="flex items-center justify-end gap-1.5 font-display text-lg leading-tight text-amber-200">
                  <ArcadeChip className="h-5 w-5" />
                  {fmtCoins(coins)}
                </p>
                <p className="text-[10px] font-semibold tracking-wide text-violet-200/80">≈ {ton} TON</p>
              </button>
            )}
          </header>
        )}
        {home && <div className="lv-goldline -mx-4 mb-3" />}

        {home && cfg && cfg.proofs.enabled && cfg.proofs.showTicker && (
          <WithdrawTicker initial={home.proofs.ticker ?? []} minCoins={cfg.minWithdrawCoins} coinsPerTon={cfg.coinsPerTon} unit={cfg.proofs.tickerUnitOn ? cfg.proofs.tickerUnit : ""} />
        )}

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
              <img src={ARCADE_LOGO} alt="" width={88} height={88} className="mx-auto block rounded-3xl shadow-[0_10px_30px_rgba(139,92,246,0.5)] ring-1 ring-white/15" style={{ width: 88, height: 88 }} />
              <p className="mt-3 font-display text-2xl text-white">{cfg.name}</p>
              <p className="mt-2 text-sm text-violet-100/80">Explore the games and payout information without signing in. Demo visitors cannot play for rewards, create balances, deposit or withdraw.</p>
              {cfg.botUsername && (
                <a
                  href={`https://t.me/${cfg.botUsername}`}
                  className="mt-4 block rounded-2xl bg-gradient-to-r from-cyan-300 via-violet-400 to-fuchsia-500 py-3 font-display text-lg text-[#12052a] shadow-[0_10px_30px_rgba(168,85,247,0.4)]"
                >
                  Open @{cfg.botUsername} in Telegram
                </a>
              )}
            </section>
            <section className="rounded-3xl border border-violet-400/25 bg-violet-950/50 p-4">
              <h2 className="mb-3 font-display text-lg text-amber-200">Explore the games</h2>
              <div className="grid grid-cols-2 gap-2">
                {enabledGames.map((id) => (
                  <div key={id} className="overflow-hidden rounded-2xl border border-white/10 bg-white/5">
                    <img src={GAME_ART[id]} alt="" width={256} height={160} loading="lazy" className="aspect-[16/10] w-full object-cover" />
                    <div className="px-3 pt-2 text-sm font-bold text-violet-50">{ARCADE_GAME_INFO[id].name}</div>
                    <div className="px-3 pb-3 pt-0.5 text-[10px] text-violet-200/70">Demo preview · Sign in through Telegram to play</div>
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
            <div className="-mx-4 mb-4 flex gap-3 overflow-x-auto px-4 pb-1 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {enabledGames.map((g) => (
                <button
                  key={g}
                  onClick={() => !busy && !run && setGame(g)}
                  aria-pressed={game === g}
                  className="w-[74px] shrink-0 text-center transition active:scale-95"
                >
                  <span
                    className={`block overflow-hidden rounded-[20px] ring-2 transition ${
                      game === g
                        ? "ring-cyan-300 shadow-[0_0_20px_rgba(34,211,238,0.5)]"
                        : "opacity-70 ring-white/10 saturate-[0.8]"
                    }`}
                  >
                    <img src={GAME_ART[g]} alt="" width={74} height={74} loading="lazy" className="aspect-square w-full object-cover" />
                  </span>
                  <span className={`mt-1.5 block truncate text-[11px] font-bold ${game === g ? "text-white" : "text-violet-200/70"}`}>
                    {ARCADE_GAME_INFO[g].name}
                  </span>
                </button>
              ))}
            </div>

            {enabledGames.length === 0 ? (
              <p className="mt-10 text-center text-violet-100/80">No games are open right now. Please check back soon.</p>
            ) : run ? (
              <section className="rounded-[28px] border border-cyan-300/25 bg-gradient-to-b from-violet-900/50 to-[#07051a]/80 p-3 shadow-[0_20px_60px_rgba(0,0,0,0.45)] backdrop-blur">
                <div className="mb-2 flex items-center justify-between px-1">
                  <p className="font-display text-sm text-cyan-200">
                    <img src={GAME_ART[run.game]} alt="" className="mr-1.5 inline-block h-6 w-6 rounded-lg align-middle" />
                    {ARCADE_GAME_INFO[run.game].name}
                  </p>
                  <p className="text-[11px] font-bold text-violet-200/80">
                    {run.stake > 0 ? `Challenge · ${fmtCoins(run.stake)} in · win ${fmtCoins(challengeWin(cfg, run.stake))}` : "Free game"}
                  </p>
                </div>
                <ArcadeGame key={run.id} game={run.game} target={run.target} onEnd={(score) => void finish(score)} />
                {sending && <p className="mt-3 text-center text-sm font-bold text-cyan-100">Counting your score…</p>}
              </section>
            ) : (
              <section className="rounded-[28px] border border-violet-400/25 bg-gradient-to-b from-violet-900/50 to-[#07051a]/80 p-4 shadow-[0_20px_60px_rgba(0,0,0,0.45)] backdrop-blur">
                {cfg.topPrize.enabled && <ModeSwitch mode={mode} busy={busy} anyAds={anyAds} onChange={setMode} />}
                {topOn && (
                  <StakePanel
                    value={stakeText}
                    onChange={setStakeText}
                    min={cfg.topPrize.minStake}
                    max={Math.min(cfg.topPrize.maxStake, Math.floor(coins))}
                    hardMax={cfg.topPrize.maxStake}
                    coins={coins}
                    win={(n) => challengeWin(cfg, n)}
                    target={cfg.scoring[game].target}
                    unit={ARCADE_GAME_INFO[game].unit}
                    busy={busy}
                    onBuy={() => setTab("wallet")}
                  />
                )}
                <div className="flex flex-col items-center pb-2 text-center">
                  <div className="relative w-full overflow-hidden rounded-[22px] ring-1 ring-white/10">
                    <img src={GAME_ART[game]} alt="" width={512} height={320} className="aspect-[16/10] w-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0d0826] via-[#0d0826]/25 to-transparent" />
                    <p className="absolute bottom-3 left-4 right-4 text-left font-display text-2xl text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]">{ARCADE_GAME_INFO[game].name}</p>
                  </div>
                  <p className="mt-3 text-sm text-violet-100/80">{ARCADE_GAME_INFO[game].blurb}</p>
                  {topOn ? (
                    <p className="mt-3 rounded-full bg-amber-300/10 px-3 py-1 text-xs font-bold text-amber-200 ring-1 ring-amber-300/25">
                      🎯 Reach {fmtCoins(cfg.scoring[game].target)} {ARCADE_GAME_INFO[game].unit} to win {fmtCoins(challengeWin(cfg, Math.floor(Number(stakeText) || 0)))} coins
                    </p>
                  ) : (
                    <p className="mt-3 rounded-full bg-cyan-400/10 px-3 py-1 text-xs font-bold text-cyan-200 ring-1 ring-cyan-300/25">
                      🪙 {cfg.scoring[game].coinsPerPoint} coins per {ARCADE_GAME_INFO[game].unit.replace(/s$/, "")} · up to {fmtCoins(cfg.scoring[game].maxCoins)} per game
                    </p>
                  )}
                  {cfg.leaderboard.enabled && (home.bests?.[game] ?? 0) > 0 && (
                    <p className="mt-1 text-[11px] font-semibold text-violet-200/80">🏆 Your best this week: {fmtCoins(home.bests![game]!)}</p>
                  )}
                </div>
                {(() => {
                  const need = topOn ? 0 : playAds;
                  if (need === 0 || (need === 1 && !cfg.requireAdClick)) return null;
                  const watched = Math.min(need, home.player.state.ads?.[game] ?? 0);
                  return (
                    <div className="mt-2 rounded-2xl border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-center text-xs font-bold text-amber-100">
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
                  const left = topOn
                    ? cfg.topPrize.dailyLimit > 0
                      ? Math.max(0, cfg.topPrize.dailyLimit - topPlaysToday(home.player.state, home.day))
                      : null
                    : (home.playsLeft?.[game] ?? null);
                  const out = left !== null && left <= 0;
                  return (
                    <>
                      <button
                        disabled={busy || out}
                        onClick={() => void start()}
                        className="mt-3 w-full rounded-2xl bg-gradient-to-r from-cyan-300 via-violet-400 to-fuchsia-500 py-3.5 font-display text-xl text-[#12052a] shadow-[0_10px_30px_rgba(168,85,247,0.4),inset_0_1px_0_rgba(255,255,255,0.5)] transition active:scale-[0.98] disabled:opacity-50"
                      >
                        {busy ? (adStep ? "Watching ad…" : "Starting…") : out ? "No plays left today" : topOn ? "▶ Start Challenge" : playAds > 0 ? "📺 Watch ad & play" : "▶ Play"}
                      </button>
                      {left !== null && <p className="mt-2 text-center text-[11px] text-violet-200/70">{left} {topOn ? "Challenges" : "plays"} left today</p>}
                    </>
                  );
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

        {home && cfg && home.player && tab === "ranks" && cfg.leaderboard.enabled && (
          <Leaderboard initData={initData} games={enabledGames} start={game} reload={boardKey} />
        )}

        {home && cfg && home.player && tab === "tasks" && (
        <>
          <ArcadeTasks
            config={cfg}
            state={home.player.state}
            sponsorOn={home.ads.enabled !== false}
            sponsorLeft={home.sponsorLeft}
            initData={initData}
            onPlayer={(player, change) => setHome((h) => (h ? { ...h, player, ...(change ?? {}) } : h))}
          />
          <div className="mt-4">
            <AppTasks space="arcade" initData={initData} onPaid={() => load(initData)} />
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
          <div className={`grid ${["grid-cols-2", "grid-cols-3", "grid-cols-4", "grid-cols-5"][Number(home.config.referral.enabled) + Number(showTasks) + Number(home.config.leaderboard.enabled)]} gap-1.5 rounded-3xl border border-white/10 bg-[#0b0720]/85 p-1.5 shadow-[0_-10px_40px_rgba(0,0,0,0.55)] backdrop-blur-xl`}>
            {(
              [
                ["play", Gamepad2, "Play"],
                ["ranks", Trophy, "Ranks"],
                ["tasks", ListChecks, "Tasks"],
                ["friends", Users, "Friends"],
                ["wallet", WalletIcon, "Wallet"],
              ] as const
            )
              .filter(([k]) => (k !== "friends" || home.config.referral.enabled) && (k !== "tasks" || showTasks) && (k !== "ranks" || home.config.leaderboard.enabled))
              .map(([k, Icon, label]) => (
              <button
                key={k}
                onClick={() => !busy && !run && setTab(k)}
                aria-current={tab === k ? "page" : undefined}
                className={`flex flex-col items-center gap-1 rounded-2xl py-2 text-[11px] font-semibold leading-tight tracking-wide transition ${
                  tab === k
                    ? "bg-gradient-to-b from-cyan-400/25 to-fuchsia-500/25 text-white ring-1 ring-cyan-300/40 shadow-[0_0_18px_rgba(34,211,238,0.25)]"
                    : "text-violet-200/60"
                }`}
              >
                <Icon className={`h-5 w-5 ${tab === k ? "text-cyan-200" : ""}`} strokeWidth={2.2} />
                {label}
              </button>
              ))}
          </div>
        </nav>
      )}

      {win && <WinPopup result={win} onClose={() => setWin(null)} />}
    </div>
  );
}

function ModeSwitch({ mode, busy, anyAds, onChange }: { mode: "free" | "top"; busy: boolean; anyAds: boolean; onChange: (m: "free" | "top") => void }) {
  return (
    <div className="mb-3 grid grid-cols-2 gap-1 rounded-2xl border border-violet-400/30 bg-black/30 p-1">
      {(
        [
          ["free", anyAds ? "📺 Free game" : "🎮 Free game", anyAds ? "Watch an ad, score coins" : "Play free, score coins"],
          ["top", "🎯 Challenge", "Beat the target, double up"],
        ] as const
      ).map(([k, label, sub]) => (
        <button
          key={k}
          disabled={busy}
          onClick={() => onChange(k)}
          className={`rounded-xl px-2 py-2 text-center transition ${
            mode === k ? "bg-gradient-to-b from-cyan-300 to-fuchsia-500 text-[#12052a] shadow-[0_0_16px_rgba(34,211,238,0.4)]" : "text-violet-100"
          }`}
        >
          <span className="block font-display text-sm leading-tight">{label}</span>
          <span className={`block text-[10px] font-bold ${mode === k ? "text-[#12052a]/80" : "text-violet-200/70"}`}>{sub}</span>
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
  win,
  target,
  unit,
  busy,
  onBuy,
}: {
  value: string;
  onChange: (v: string) => void;
  min: number;
  max: number;
  hardMax: number;
  coins: number;
  win: (stake: number) => number;
  target: number;
  unit: string;
  busy: boolean;
  onBuy: () => void;
}) {
  const n = Math.floor(Number(value) || 0);
  const chips = [min, min * 3, min * 10, min * 50].filter((c, i, a) => c <= hardMax && a.indexOf(c) === i);
  const tooLow = coins < min;
  return (
    <div className="mb-3 rounded-2xl border border-amber-300/40 bg-gradient-to-b from-amber-400/15 to-transparent p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-display text-xs tracking-wide text-amber-200">Coins to put in</p>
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
          className="w-full rounded-xl border border-violet-400/30 bg-black/40 px-3 py-2.5 font-display text-lg text-white focus:border-cyan-300 focus:outline-none"
        />
        <button disabled={busy || max < min} onClick={() => onChange(String(Math.max(min, max)))} className="rounded-xl bg-white/10 px-3 text-sm font-bold disabled:opacity-40">
          Max
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {chips.map((c) => (
          <button
            key={c}
            disabled={busy}
            onClick={() => onChange(String(c))}
            className={`rounded-full px-3 py-1 text-xs font-extrabold ${n === c ? "bg-cyan-300 text-[#12052a]" : "bg-white/10 text-violet-100"}`}
          >
            {fmtCoins(c)}
          </button>
        ))}
      </div>
      {n > 0 && (
        <p className="mt-2 text-center text-xs text-violet-100/90">
          Score <b>{fmtCoins(target)}</b> {unit} or more to get <b className="font-display text-base text-amber-300">{fmtCoins(win(n))}</b> coins. Below that, the coins you put in are lost.
        </p>
      )}
      {tooLow && (
        <button onClick={onBuy} className="mt-2 w-full rounded-xl bg-sky-500/20 py-2 text-xs font-bold text-sky-100">
          Not enough coins for a Challenge · 💎 Buy coins with TON
        </button>
      )}
    </div>
  );
}

function WinPopup({ result, onClose }: { result: ArcadeResult; onClose: () => void }) {
  const challenge = result.stake > 0;
  const good = result.coins > 0;
  const info = ARCADE_GAME_INFO[result.game];
  const record = result.score > 0 && result.score >= result.best;
  const title = challenge ? (result.won ? "CHALLENGE WON!" : "Target missed") : record ? "NEW BEST!" : good ? "NICE GAME!" : "Game over";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm" onClick={onClose}>
      {good &&
        Array.from({ length: 18 }).map((_, i) => (
          <span key={i} className="arcade-coin-rain pointer-events-none absolute top-0 text-2xl" style={{ left: `${(i * 57) % 100}%`, animationDelay: `${(i % 6) * 0.12}s` }}>
            🪙
          </span>
        ))}
      <div className="arcade-pop w-full max-w-xs rounded-[28px] bg-gradient-to-b from-cyan-300 via-fuchsia-500 to-violet-600 p-[3px] shadow-[0_0_60px_rgba(34,211,238,0.4)]" onClick={(e) => e.stopPropagation()}>
        <div className="rounded-[25px] bg-[#0c0824] p-6 text-center">
          <p className="text-5xl">{info.emoji}</p>
          <p className="mt-2 font-display text-2xl tracking-wide text-cyan-200">{title}</p>
          <p className="mt-2 text-xs font-bold uppercase tracking-widest text-violet-200/70">Score</p>
          <p className="font-display text-4xl text-white">{fmtCoins(result.score)}</p>
          {challenge && (
            <p className="mt-1 text-xs text-violet-200/80">
              Target {fmtCoins(result.target)} {info.unit} · you put in {fmtCoins(result.stake)}
            </p>
          )}
          {good ? (
            <p className="mt-3 font-display text-2xl text-amber-300">+{fmtCoins(result.coins)} coins</p>
          ) : (
            <p className="mt-3 text-sm text-violet-100/80">{challenge ? `Your ${fmtCoins(result.stake)} coins didn't win this time.` : "Score more next time to earn coins!"}</p>
          )}
          {result.partialPct ? <p className="mt-1 text-[11px] text-amber-200/80">Paid at {result.partialPct}% because the ad wasn't confirmed.</p> : null}
          <p className="mt-2 text-xs text-violet-200/80">🏆 Your best this week: {fmtCoins(result.best)}</p>
          <button onClick={onClose} className="mt-5 w-full rounded-2xl bg-gradient-to-b from-cyan-300 to-fuchsia-500 py-3 font-display text-lg text-[#12052a]">
            Play again
          </button>
        </div>
      </div>
    </div>
  );
}

type Board = Awaited<ReturnType<typeof getArcadeBoard>>;

/** Weekly leaderboard: the top scores of each game, the prizes and a countdown to the week's end. */
function Leaderboard({ initData, games, start, reload }: { initData: string; games: ArcadeGameId[]; start: ArcadeGameId; reload: number }) {
  const [game, setGame] = useState<ArcadeGameId>(start);
  const [last, setLast] = useState(false);
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let off = false;
    setBoard(null);
    setError("");
    getArcadeBoard({ data: { initData, game, last } })
      .then((b) => !off && setBoard(b))
      .catch((e) => !off && setError(errText(e)));
    return () => {
      off = true;
    };
  }, [initData, game, last, reload]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const left = board ? board.endsAt - now : 0;
  const d = Math.floor(left / 86_400_000);
  const h = Math.floor((left % 86_400_000) / 3_600_000);
  const m = Math.floor((left % 3_600_000) / 60_000);
  const medal = ["🥇", "🥈", "🥉"];
  return (
    <section className="rounded-[28px] border border-violet-400/25 bg-gradient-to-b from-violet-900/50 to-[#07051a]/80 p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg text-cyan-200">🏆 Weekly leaderboard</h2>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-black/30 p-0.5 text-[11px] font-bold">
          {[false, true].map((l) => (
            <button key={String(l)} onClick={() => setLast(l)} className={`rounded-lg px-2 py-1 ${last === l ? "bg-cyan-300 text-[#12052a]" : "text-violet-100"}`}>
              {l ? "Last week" : "This week"}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-xs text-violet-200/80">
        {last ? "Final results of last week." : board && left > 0 ? `Ends in ${d > 0 ? `${d}d ` : ""}${h}h ${m}m. Your best score in each game counts.` : "Your best score in each game counts."}
      </p>
      <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {games.map((g) => (
          <button
            key={g}
            onClick={() => setGame(g)}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-extrabold ${game === g ? "border-cyan-300 bg-cyan-300 text-[#12052a]" : "border-violet-400/30 bg-violet-900/50 text-violet-100"}`}
          >
            {ARCADE_GAME_INFO[g].emoji} {ARCADE_GAME_INFO[g].name}
          </button>
        ))}
      </div>
      {board && board.prizes.some((p) => p > 0) && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {board.prizes.map((p, i) =>
            p > 0 ? (
              <span key={i} className="rounded-full bg-amber-300/15 px-2.5 py-1 text-[11px] font-bold text-amber-100">
                {medal[i] ?? `#${i + 1}`} {fmtCoins(p)} coins
              </span>
            ) : null,
          )}
        </div>
      )}
      {error && <p className="mt-4 text-center text-sm text-rose-200">{error}</p>}
      {!board && !error && <p className="mt-6 text-center text-sm text-violet-200/70">Loading…</p>}
      {board && board.rows.length === 0 && (
        <p className="mt-6 text-center text-sm text-violet-200/80">{last ? "Nobody played this game last week." : "No scores yet this week. Play now and take 1st place!"}</p>
      )}
      {board && board.rows.length > 0 && (
        <ol className="mt-3 space-y-1.5">
          {board.rows.map((r) => (
            <li key={r.rank} className={`flex items-center gap-3 rounded-2xl px-3 py-2 ${r.me ? "border border-cyan-300/60 bg-cyan-300/10" : "bg-white/5"}`}>
              <span className="w-8 text-center font-display text-sm text-violet-100">{medal[r.rank - 1] ?? `#${r.rank}`}</span>
              <span className="min-w-0 flex-1 truncate text-sm font-bold">{r.me ? "You" : r.name}</span>
              {r.prize > 0 && <span className="text-[10px] font-bold text-amber-200">+{fmtCoins(r.prize)}</span>}
              <span className="font-display text-sm text-white">{fmtCoins(r.score)}</span>
            </li>
          ))}
        </ol>
      )}
      {board?.me && !board.rows.some((r) => r.me) && (
        <p className="mt-3 rounded-2xl bg-cyan-300/10 px-3 py-2 text-center text-xs font-bold text-cyan-100">
          You're #{board.me.rank} with {fmtCoins(board.me.score)}
        </p>
      )}
      <p className="mt-3 text-center text-[11px] text-violet-200/60">Prizes are added to your balance after the week ends.</p>
    </section>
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
      return localStorage.getItem("arcade_wallet") ?? "";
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
      const r = await requestArcadeWithdraw({ data: { initData, coins: n, wallet: wallet.trim(), displayName: proofName.trim() } });
      try {
        localStorage.setItem("arcade_wallet", wallet.trim());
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
      {home.proofs.showBanner && <ProofBanner url={home.proofs.channelUrl} onOpen={() => document.getElementById("arcade-proofs")?.scrollIntoView({ behavior: "smooth" })} />}
      <PlayerWithdrawalOffers initData={initData} app="arcade" hideWhenEmpty />
      <section className="rounded-[28px] bg-gradient-to-br from-amber-300 via-pink-500 to-violet-600 p-[3px]">
        <div className="rounded-[25px] bg-[#0a1f18] p-5 text-center">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-violet-200/70">Your balance</p>
          <div className="mt-1 flex items-center justify-center gap-2">
            <ArcadeChip className="h-10 w-10" />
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

      <section id="arcade-proofs" className="scroll-mt-4 rounded-[28px] border border-violet-400/25 bg-violet-950/50 p-5">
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
                    <ArcadeChip className="h-[18px] w-[18px]" />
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

type TopupOrder = Awaited<ReturnType<typeof createArcadeTopupOrder>>;
const ORDER_KEY = "arcade_topup_order";

/** Buy Arcade coins with TON: pay from a TON wallet, the coins arrive once the payment is seen on the blockchain. */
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
  const coinsFor = tonToArcadeCoins(amount, cfg.topup.coinsPerTon);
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
        const r = await checkArcadeTopupOrder({ data: { initData, memo: o.memo } });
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
      const o = order && order.ton === amount ? order : await createArcadeTopupOrder({ data: { initData, ton: amount } });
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
          1 TON = <b className="text-amber-300">{fmtCoins(cfg.topup.coinsPerTon)} coins</b>. Use them in 🎯 Challenge on any game.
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

/** One-at-a-time arcade payout reveal. */
type TickerItem = Home["proofs"]["ticker"][number];

function WithdrawTicker({ initial, minCoins, coinsPerTon, unit }: { initial: TickerItem[]; minCoins: number; coinsPerTon: number; unit: string }) {
  const u = unit ? ` ${unit}` : "";
  const [items, setItems] = useState<TickerItem[]>(initial);
  const [activeIndex, setActiveIndex] = useState(0);
  useEffect(() => setItems(initial), [initial]);
  useEffect(() => {
    const t = setInterval(() => {
      getArcadeTicker().then((list) => Array.isArray(list) && setItems(list)).catch(() => {});
    }, 60_000);
    return () => clearInterval(t);
  }, []);

  const minTon = coinsToTon(minCoins, coinsPerTon);
  const lines = items.length > 0 ? items.map((w) => ({
    key: String(w.id),
    text: <><span className="text-cyan-200">✦</span> <b className="text-cyan-200">{w.name}</b> {w.status === "paid" ? "withdrew" : "requested"} <b className="text-fuchsia-200">{fmtCoins(w.coins)}{u}</b>{w.ton > 0 && <span className="text-white/70"> ({w.ton} TON)</span>}</>,
  })) : [{ key: "min", text: <>💎 Withdraw from <b className="text-fuchsia-200">{fmtCoins(minCoins)}{u}</b>{minTon > 0 && <span className="text-white/70"> ({minTon} TON)</span>}</> }];

  useEffect(() => {
    if (lines.length < 2) return;
    const t = setInterval(() => setActiveIndex((i) => (i + 1) % lines.length), 4500);
    return () => clearInterval(t);
  }, [lines.length]);
  const active = lines[activeIndex % lines.length];

  return (
    <div className="-mx-4 mb-4 px-4 py-2" aria-label="Recent withdrawals" aria-live="polite">
      <div className="overflow-hidden rounded-xl border border-cyan-300/40 bg-gradient-to-r from-[#090b24] via-[#171044] to-[#090b24] shadow-[0_0_18px_rgba(34,211,238,.12)] px-3 py-3">
        <div className="mb-1 flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[.2em] text-cyan-200">
          ▣ Arcade payout alert
        </div>
        <div key={active.key} className="min-h-5 text-xs font-semibold text-white arcade-proof-slide">
          {active.text}
        </div>
      </div>
    </div>
  );
}function ProofBanner({ url, onOpen }: { url: string; onOpen?: () => void }) {
  return (
    <section className="rounded-[24px] border border-emerald-300/40 bg-gradient-to-r from-emerald-500/15 via-violet-950/60 to-emerald-500/10 p-4">
      <div className="flex items-center gap-3">
        <img src={ARCADE_LOGO} alt="" width={44} height={44} className="h-11 w-11 shrink-0 rounded-2xl ring-1 ring-white/15" />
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

const NET_LABEL: Record<ArcadeAdNetwork, string> = { adsgram: "Adsgram", monetag: "Monetag" };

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
  nets: ArcadeAdNetwork[];
  busy: boolean;
  disabled: boolean;
  label: string;
  onWatch: (n: ArcadeAdNetwork) => void;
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
  game: ArcadeGameId;
  plays: number;
  playsLeft: number | null;
  left: number | null;
  limit: number;
  nets: ArcadeAdNetwork[];
  busy: boolean;
  disabled: boolean;
  cooldownMs: number;
  onWatch: (n: ArcadeAdNetwork) => void;
}) {
  const out = left !== null && left <= 0;
  const empty = playsLeft !== null && playsLeft <= 0;
  return (
    <section
      className={`mt-4 rounded-[24px] border p-4 ${
        empty ? "border-amber-300/60 bg-gradient-to-r from-amber-500/25 via-violet-950/60 to-orange-500/20 shadow-[0_0_24px_rgba(217,174,82,0.25)]" : "border-amber-300/30 bg-gradient-to-r from-amber-500/10 via-violet-950/60 to-orange-500/10"
      }`}
    >
      <p className="font-display text-lg text-amber-200">🎁 Game bonus</p>
      <p className="text-[11px] text-violet-100/85">
        {empty ? "Out of plays? " : ""}Watch an ad and get <b className="text-amber-300">+{plays} plays</b> of {ARCADE_GAME_INFO[game].emoji} {ARCADE_GAME_INFO[game].name}.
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
  nets: ArcadeAdNetwork[];
  busy: boolean;
  disabled: boolean;
  cooldownMs: number;
  onWatch: (n: ArcadeAdNetwork) => void;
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
      <p className="mb-3 text-[11px] text-violet-200/70">Historical verified Ninja Turtle payouts and current arcade payouts. Ninja Turtle amounts remain in Mutagen; every receipt includes its TON transaction link.</p>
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
                  <ArcadeChip className="h-[22px] w-[22px]" />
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
  const shareText = `🕹️ Play ${cfg.name} with me and beat my score and win coins you can withdraw as TON!${r.friendBonus > 0 ? ` Join with my link and get ${fmtCoins(r.friendBonus)} bonus coins.` : ""}`;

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
      <section className="rounded-[28px] border border-amber-300/30 bg-gradient-to-b from-violet-900/60 to-[#07130f]/90 p-5 text-center shadow-[0_20px_60px_rgba(0,0,0,0.45)]">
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

const LOADER_ICONS = Object.values(GAME_ART);

/** Opening screen: the five games bouncing in, a joystick chip and the arcade's name. */
function ArcadeLoader() {
  const [name, setName] = useState("");
  useEffect(() => {
    try {
      setName(localStorage.getItem("lv-arcade-name") || "");
    } catch {}
  }, []);
  const words = (name || "Pixel Rush Arcade").toUpperCase().split(" ");
  const last = words.length > 1 ? words.pop()! : "";
  return (
    <div className="fixed inset-0 z-30 flex flex-col items-center justify-center px-8" role="status" aria-live="polite">
      <div className="relative flex h-40 w-40 items-center justify-center">
        <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle,rgba(34,211,238,0.35),transparent_65%)] blur-xl" />
        <div className="lv-wheel absolute inset-2 rounded-full border-2 border-dashed border-fuchsia-400/60" />
        <img src={ARCADE_LOGO} alt="" width={96} height={96} className="h-24 w-24 rounded-[28px] shadow-[0_10px_30px_rgba(139,92,246,0.55)] ring-1 ring-white/15" />
      </div>
      <div className="lv-fade mt-8 text-center">
        <p className="lv-gold-text font-display text-3xl leading-none tracking-[0.12em]">{words.join(" ")}</p>
        {last && <p className="mt-2 font-display text-sm tracking-[0.6em] text-cyan-200/80">{last}</p>}
      </div>
      <div className="mt-6 flex gap-3">
        {LOADER_ICONS.map((src, i) => (
          <img key={src} src={src} alt="" width={40} height={40} className="lv-hop h-10 w-10 rounded-xl object-cover ring-1 ring-white/15" style={{ animationDelay: `${i * 0.12}s` }} />
        ))}
      </div>
      <div className="mt-7 h-1 w-44 overflow-hidden rounded-full bg-white/10">
        <div className="lv-bar h-full w-1/3 rounded-full bg-gradient-to-r from-transparent via-cyan-300 to-transparent" />
      </div>
      <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.35em] text-violet-200/70">Loading the arcade</p>
    </div>
  );
}
