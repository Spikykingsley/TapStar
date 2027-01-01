import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  checkAviatorTopupOrder,
  createAviatorTopupOrder,
  getAviatorHome,
  getAviatorTicker,
  playAviatorGame,
  playAviatorTopPrize,
  requestAviatorWithdraw,
  watchAviatorBonusAd,
  watchAviatorPlayBonus,
} from "@/lib/aviator.functions";
import { AviatorTasks } from "@/components/aviator/AviatorTasks";
import { AviatorGames } from "@/components/aviator/AviatorGames";
import { AppTasks, useAppTaskCount } from "@/components/tasklink/AppTasks";
import { AviatorChip } from "@/components/aviator/AviatorChip";
import { useSoundMode, type SoundMode } from "@/lib/aviator-sound";
import {
  AVIATOR_GAME_IDS,
  AVIATOR_GAME_INFO,
  adCooldownMs,
  adsLeft,
  adsNeeded,
  fmtCountdown,
  coinsToTon,
  fmtCoins,
  fmtMult,
  tonToUnits,
  unitsToTon,
  setAviatorUnits,
  tonToAviatorCoins,
  topMaxMultiplier,
  topMultiplier,
  topPlaysToday,
  looksLikeTonAddress,
  shortWallet,
  type AviatorChoice,
  type AviatorGameId,
  type AviatorResult,
  planeArt,
} from "@/lib/aviator";
import { readWebSession } from "@/hooks/useTelegram";
import { showAviatorAd, aviatorAdMessage, notConfirmedText, aviatorNetworks, type AviatorAdNetwork } from "@/components/aviator/aviatorAd";
import { AviatorPlay } from "@/components/aviator/AviatorPlay";
import { PlayerWithdrawalOffers } from "@/components/ManualWithdrawalOffers";

// Aviator: opened by its own Telegram bot (Mini App URL: https://<your-app>/aviator).
export const Route = createFileRoute("/aviator")({
  head: () => ({
    meta: [
      { title: "Lucky Pilot" },
      { property: "og:title", content: "Lucky Pilot" },
      { name: "twitter:title", content: "Lucky Pilot" },
      { property: "og:description", content: "Bet, watch the plane climb and cash out before it flies away. Provably fair rounds, daily free bet and TON withdrawals." },
      { property: "og:image", content: "/aviator/og.jpg" },
      { name: "twitter:image", content: "/aviator/og.jpg" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "theme-color", content: "#070b1a" },
      { name: "description", content: "Bet, watch the plane climb and cash out before it flies away. Provably fair rounds, daily free bet and TON withdrawals." },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Rubik:wght@600;700;800;900&family=Inter:wght@400;500;600;700;800&display=swap" },
    ],
  }),
  component: AviatorPage,
});

type Home = Awaited<ReturnType<typeof getAviatorHome>>;

function login(): string {
  if (typeof window === "undefined") return "";
  return (window as any).Telegram?.WebApp?.initData || readWebSession() || "";
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error:\s*/, "");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const STYLES = `
@keyframes aviator-bulb { 0%,100% { opacity: 1 } 50% { opacity: .25 } }
.aviator-bulb { animation: aviator-bulb 1s infinite; filter: drop-shadow(0 0 4px #fde68a); }
.aviator-bulb-alt { animation-delay: .5s; }
@keyframes aviator-shine { 0% { left: -50% } 60%,100% { left: 130% } }
.aviator-shine { animation: aviator-shine 2.6s infinite; }
@keyframes aviator-shake { 0%,100% { transform: rotate(0) } 20% { transform: rotate(-8deg) scale(1.05) } 40% { transform: rotate(8deg) scale(1.05) } 60% { transform: rotate(-6deg) } 80% { transform: rotate(6deg) } }
.aviator-shake { animation: aviator-shake .45s infinite; }
@keyframes aviator-dice { 0% { transform: rotate(0) translateY(0) } 25% { transform: rotate(90deg) translateY(-14px) } 50% { transform: rotate(180deg) } 75% { transform: rotate(270deg) translateY(-10px) } 100% { transform: rotate(360deg) } }
.aviator-dice-roll { animation: aviator-dice .35s linear infinite; }
@keyframes aviator-pop { 0% { transform: scale(.4); opacity: 0 } 70% { transform: scale(1.15) } 100% { transform: scale(1); opacity: 1 } }
.aviator-pop { animation: aviator-pop .45s ease-out both; }
@keyframes aviator-twinkle { 0%,100% { opacity: .15; transform: scale(.8) } 50% { opacity: .9; transform: scale(1.2) } }
.aviator-star { animation: aviator-twinkle 3s infinite; }
@keyframes aviator-rain { 0% { transform: translateY(-20vh) rotate(0) } 100% { transform: translateY(110vh) rotate(540deg) } }
.aviator-coin-rain { animation: aviator-rain 1.8s ease-in forwards; }
@keyframes aviator-proof-flip { 0% { opacity: 0; transform: perspective(500px) rotateX(-75deg) translateY(8px) } 100% { opacity: 1; transform: perspective(500px) rotateX(0) translateY(0) } }
.aviator-proof-flip { transform-origin: top center; animation: aviator-proof-flip .65s cubic-bezier(.2,.75,.25,1) both; }
@media (prefers-reduced-motion: reduce) { .aviator-proof-flip { animation: none; } }

/* ---- Lucky Pilot look: night sky navy, signal red and runway gold ---- */
.lv-aviator {
  --color-violet-50: #eef2ff; --color-violet-100: #dde3f7; --color-violet-200: #b9c2e3; --color-violet-300: #8f9bc9;
  --color-violet-400: #5f6ca6; --color-violet-500: #44508a; --color-violet-600: #333e72; --color-violet-700: #262f5c;
  --color-violet-800: #1c2550; --color-violet-900: #131a3d; --color-violet-950: #0b1026;
  --color-purple-900: #131a3d; --color-purple-950: #0b1026; --color-indigo-950: #0b1026;
  --color-fuchsia-400: #ff6b85; --color-fuchsia-500: #ff2d55; --color-fuchsia-600: #d61c42; --color-fuchsia-900: #4a0d1c; --color-fuchsia-950: #2a0610;
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background:
    radial-gradient(120% 55% at 50% -10%, rgba(64, 84, 190, 0.35), transparent 60%),
    radial-gradient(80% 50% at 100% 100%, rgba(255, 45, 85, 0.10), transparent 70%),
    #070b1a;
}
.lv-aviator .font-display { font-family: "Rubik", "Inter", sans-serif; font-weight: 800; letter-spacing: -.01em; }
.lv-goldline { height: 1px; background: linear-gradient(90deg, transparent, rgba(255,45,85,.6), transparent); }
.lv-gold-text { background: linear-gradient(180deg, #fff 0%, #ffd9a0 60%, #ff8a4c 100%); -webkit-background-clip: text; background-clip: text; color: transparent; }
.lp-stars {
  background-image:
    radial-gradient(1px 1px at 12% 18%, rgba(255,255,255,.7), transparent 60%),
    radial-gradient(1px 1px at 72% 12%, rgba(255,255,255,.6), transparent 60%),
    radial-gradient(1.5px 1.5px at 38% 42%, rgba(255,255,255,.5), transparent 60%),
    radial-gradient(1px 1px at 86% 56%, rgba(255,255,255,.55), transparent 60%),
    radial-gradient(1px 1px at 24% 74%, rgba(255,255,255,.4), transparent 60%),
    radial-gradient(1.5px 1.5px at 58% 84%, rgba(255,255,255,.45), transparent 60%),
    radial-gradient(1px 1px at 92% 30%, rgba(255,255,255,.5), transparent 60%);
  background-size: 260px 260px;
}
.lp-sky {
  background:
    radial-gradient(90% 80% at 50% 120%, rgba(255,45,85,.18), transparent 60%),
    radial-gradient(70% 60% at 0% 0%, rgba(80,110,255,.25), transparent 60%),
    linear-gradient(180deg, #0e1640 0%, #0a0f2c 60%, #090c22 100%);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.06), 0 18px 50px rgba(0,0,0,.5);
}
@keyframes lp-scroll { from { transform: translateX(0) } to { transform: translateX(-50%) } }
.lp-scroll { animation: lp-scroll linear infinite; will-change: transform; }
.lp-glow { filter: drop-shadow(0 0 1.6px #ff2d55); }
.lp-mult { text-shadow: 0 0 24px rgba(255,255,255,.35), 0 4px 0 rgba(0,0,0,.25); }
@keyframes lp-bob { 0%,100% { transform: translate(-30%,-70%) rotate(-4deg) } 50% { transform: translate(-30%,-76%) rotate(-7deg) } }
.lp-sky .lp-bob { animation: lp-bob 1.2s ease-in-out infinite; }
@keyframes lp-bob2 { 0%,100% { transform: translateY(0) rotate(-6deg) } 50% { transform: translateY(-6px) rotate(-9deg) } }
.lp-bob { animation: lp-bob2 1.4s ease-in-out infinite; }
.lp-sky .flex .lp-bob { animation: lp-bob2 1.4s ease-in-out infinite; }
@keyframes lp-flyaway { 0% { transform: translate(0,0) rotate(-10deg); opacity: 1 } 100% { transform: translate(160%,-160%) rotate(-24deg); opacity: 0 } }
.lp-flyaway { animation: lp-flyaway .9s ease-in forwards; }
@keyframes lp-pulse { 0%,100% { box-shadow: 0 8px 24px rgba(255,150,40,.45) } 50% { box-shadow: 0 8px 34px rgba(255,150,40,.85) } }
.lp-pulse { animation: lp-pulse 1s ease-in-out infinite; }
@keyframes lp-pop { 0% { transform: scale(.5); opacity: 0 } 70% { transform: scale(1.06) } 100% { transform: scale(1); opacity: 1 } }
.lp-pop { animation: lp-pop .4s ease-out both; }
@keyframes lp-draw { from { stroke-dasharray: 400; stroke-dashoffset: 400 } to { stroke-dasharray: 400; stroke-dashoffset: 0 } }
.lp-draw { animation: lp-draw 1.6s ease-out infinite; }
.lv-aviator section, .lv-aviator nav > div { box-shadow: inset 0 1px 0 rgba(255,255,255,.05), 0 18px 50px rgba(0,0,0,.4); }
@media (prefers-reduced-motion: reduce) { .lp-scroll, .lp-bob, .lp-pulse, .lp-draw, .lp-flyaway { animation: none !important; } }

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
@media (prefers-reduced-motion: reduce) { .lv-wheel, .lv-wheel-rev, .lv-reel, .lv-bar { animation: none; } }
`;


function AviatorPage() {
  const [initData, setInitData] = useState("");
  const [home, setHome] = useState<Home | null>(null);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState<"play" | "games" | "tasks" | "friends" | "wallet">("play");
  const [plane, setPlane] = useState(1);
  const [proofTab, setProofTab] = useState<"public" | "history">("public");

  const load = useCallback(async (auth: string) => {
    try {
      const h = await getAviatorHome({ data: { initData: auth } });
      setHome(h);
      setLoadError("");
    } catch (e) {
      setLoadError(errText(e));
    }
  }, []);

  useEffect(() => {
    const wa = (window as any).Telegram?.WebApp;
    try {
      wa?.ready?.();
      wa?.expand?.();
      wa?.setHeaderColor?.("#070b1a");
      wa?.setBackgroundColor?.("#070b1a");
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
      localStorage.setItem("lp-name", cfg.name);
    } catch {}
  }, [cfg?.name]);

  const setCoins = useCallback((c: number) => {
    setHome((h) => (h && h.player && h.player.coins !== c ? { ...h, player: { ...h.player, coins: c } } : h));
  }, []);

  const openProofs = (t: "public" | "history") => {
    setProofTab(t);
    setTab("wallet");
    setTimeout(() => document.getElementById("aviator-proofs")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };

  // Show every amount in TON at the saved unit size before anything renders.
  if (cfg) setAviatorUnits(cfg.coinsPerTon);
  const coins = home?.player?.coins ?? 0;
  const ton = cfg ? coinsToTon(coins, cfg.coinsPerTon) : 0;
  const appTaskCount = useAppTaskCount("aviator", initData);
  const showTasks = appTaskCount > 0 || (!!cfg && (cfg.tasks.some((t) => t.enabled && t.url) || (cfg.sponsor.enabled && !!cfg.sponsor.blockId && home?.ads.enabled !== false)));

  return (
    <div className="lv-aviator relative min-h-screen overflow-hidden text-white">
      <style>{STYLES}</style>
      <div className="lp-stars pointer-events-none fixed inset-0 opacity-60" />

      <div className="relative mx-auto flex min-h-screen max-w-md flex-col px-4 pb-28 pt-4">
        {!home && !loadError && <AviatorLoader />}

        {home && (
          <header className="lv-fade mb-3 flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <img src="/aviator/logo.webp" alt="" className="h-11 w-11 shrink-0 rounded-2xl border border-white/10 shadow-[0_6px_18px_rgba(255,45,85,0.35)]" />
              <div className="min-w-0">
                <h1 className="font-display truncate text-[21px] leading-none text-white">{cfg?.name}</h1>
                <p className="mt-1 text-[9px] font-bold uppercase tracking-[0.28em] text-slate-400">Bet · Fly · Cash out</p>
              </div>
            </div>
            {home?.player && (
              <div className="flex shrink-0 items-center gap-2">
              <SoundToggle />
              <button
                onClick={() => setTab("wallet")}
                className="shrink-0 rounded-2xl border border-white/10 bg-[#0b1026]/90 px-3 py-1.5 text-right shadow-[0_6px_20px_rgba(0,0,0,0.5)]"
              >
                <p className="flex items-center justify-end gap-1.5 font-display text-lg leading-tight text-amber-200 tabular-nums">
                  <AviatorChip className="h-5 w-5" />
                  {fmtCoins(coins)}
                </p>
                <p className="text-[10px] font-semibold tracking-wide text-slate-400">TON balance</p>
              </button>
              </div>
            )}
          </header>
        )}

        {home && cfg && cfg.proofs.enabled && cfg.proofs.showTicker && (
          <WithdrawTicker initial={home.proofs.ticker ?? []} serverNow={home.serverNow} minCoins={cfg.minWithdrawCoins} coinsPerTon={cfg.coinsPerTon} unit={cfg.proofs.tickerUnitOn ? cfg.proofs.tickerUnit : ""} />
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
          <div className="mt-2 space-y-4">
            <section className="relative overflow-hidden rounded-[28px] border border-white/10">
              <img src="/aviator/sky.webp" alt="" className="h-52 w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#070b1a] via-[#070b1a]/30 to-transparent" />
              <div className="relative -mt-16 p-5 text-center">
                <p className="font-display text-3xl text-white">{cfg.name}</p>
                <p className="mt-2 text-sm text-slate-300">Bet, watch the plane climb and cash out before it flies away. Every round is provably fair.</p>
                {cfg.botUsername ? (
                  <a href={`https://t.me/${cfg.botUsername}`} className="mt-4 block rounded-2xl bg-gradient-to-b from-[#ff4d6a] to-[#c3132f] py-3 font-display text-lg text-white shadow-[0_10px_30px_rgba(255,45,85,0.35)]">
                    Open @{cfg.botUsername} in Telegram
                  </a>
                ) : (
                  <p className="mt-4 text-xs text-slate-500">Open this game from its Telegram bot to play.</p>
                )}
              </div>
            </section>
            <section className="grid grid-cols-2 gap-2 rounded-[24px] border border-white/10 bg-[#0b1026]/80 p-3 text-xs">
              {[
                ["✈️", "Shared rounds", "Everyone flies the same plane"],
                ["🎯", "Two bets", "Play safe and go big at once"],
                ["🤖", "Auto cash out", "Set your target and relax"],
                ["🛡️", "Provably fair", "Check any round yourself"],
                ["🎁", "Daily free bet", "A free flight every day"],
                ["💸", "Weekly cashback", "Part of your losses back"],
              ].map(([i, t, d]) => (
                <div key={t} className="rounded-2xl bg-white/[0.03] p-3">
                  <p className="text-xl">{i}</p>
                  <p className="mt-1 font-bold text-white">{t}</p>
                  <p className="text-[10px] text-slate-400">{d}</p>
                </div>
              ))}
            </section>
          </div>
        )}

        {home && cfg && home.player && !cfg.enabled && (
          <div className="mt-6 rounded-3xl border border-white/10 bg-[#0b1026]/80 p-6 text-center">
            <p className="text-5xl">🛠️</p>
            <p className="mt-2 font-display text-xl text-white">Back in a moment</p>
            <p className="text-sm text-slate-400">{cfg.name} is closed for maintenance. Your balance is safe.</p>
          </div>
        )}

        {home && cfg && home.player && cfg.enabled && tab === "play" && (
          <>
            <PlanePicker planes={cfg.flight.planes} value={plane} onChange={setPlane} />
            <AviatorPlay
              key={`plane-${(cfg.flight.planes.find((p) => p.id === plane && p.enabled) ?? cfg.flight.planes[0]!).id}`}
              track={(cfg.flight.planes.find((p) => p.id === plane && p.enabled) ?? cfg.flight.planes[0]!).id}
              config={cfg}
              initData={initData}
              onCoins={setCoins}
              onBuy={() => setTab("wallet")}
            />
            {showTasks && (
              <button
                onClick={() => setTab("tasks")}
                className="mt-3 flex w-full items-center justify-between rounded-[24px] border border-emerald-300/25 bg-gradient-to-r from-emerald-500/15 to-[#0b1026] p-4 text-left"
              >
                <span>
                  <span className="block font-display text-base text-emerald-200">✅ Tasks</span>
                  <span className="block text-[11px] text-slate-400">Complete simple tasks and earn extra TON.</span>
                </span>
                <span className="rounded-2xl bg-emerald-400/20 px-3 py-2 text-sm font-bold text-emerald-100">Open ›</span>
              </button>
            )}
            {home.proofs.showBanner && (
              <div className="mt-3">
                <ProofBanner url={home.proofs.channelUrl} onOpen={() => openProofs(home.proofs.showPublic ? "public" : "history")} />
              </div>
            )}
          </>
        )}

        {home && cfg && home.player && cfg.enabled && tab === "games" && (
          <AviatorGames
            config={cfg}
            initData={initData}
            coins={coins}
            live={home.player.state.live}
            onPlayer={(player) => setHome((h) => (h ? { ...h, player: { ...h.player!, ...player } } : h))}
            onBuy={() => setTab("wallet")}
          />
        )}

        {home && cfg && home.player && tab === "tasks" && (
          <>
            <AviatorTasks
              config={cfg}
              state={home.player.state}
              sponsorOn={home.ads.enabled !== false}
              sponsorLeft={home.sponsorLeft}
              initData={initData}
              onPlayer={(player, change) => setHome((h) => (h ? { ...h, player, ...(change ?? {}) } : h))}
            />
            <div className="mt-4">
              <AppTasks space="aviator" initData={initData} onPaid={() => load(initData)} />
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
              <section className="rounded-[28px] border border-white/10 bg-[#0b1026]/80 p-5">
                <PublicPayouts list={home.proofs.payouts} url={home.proofs.channelUrl} coinsPerTon={cfg.coinsPerTon} />
              </section>
            )}
          </div>
        )}
      </div>

      {home?.player && (
        <nav className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-md px-4 pb-[max(env(safe-area-inset-bottom),12px)]">
          <div className={`grid ${["grid-cols-2", "grid-cols-3", "grid-cols-4", "grid-cols-5"][1 + Number(home.config.referral.enabled) + Number(showTasks)]} gap-1.5 rounded-3xl border border-white/10 bg-[#0b1026]/95 p-2 shadow-[0_-10px_40px_rgba(0,0,0,0.5)] backdrop-blur`}>
            {(
              [
                ["play", "✈️", "Fly"],
                ["games", "🎮", "Games"],
                ["tasks", "✅", "Tasks"],
                ["friends", "👥", "Friends"],
                ["wallet", "💎", "Wallet"],
              ] as const
            )
              .filter(([k]) => (k !== "friends" || home.config.referral.enabled) && (k !== "tasks" || showTasks))
              .map(([k, icon, label]) => (
                <button
                  key={k}
                  onClick={() => setTab(k)}
                  className={`flex flex-col items-center rounded-2xl py-2 text-xs font-extrabold leading-tight tracking-wide transition ${
                    tab === k ? "bg-gradient-to-b from-[#ff4d6a] to-[#c3132f] text-white shadow-[0_6px_18px_rgba(255,45,85,0.35)]" : "text-slate-400"
                  }`}
                >
                  <span className="text-lg leading-none">{icon}</span>
                  {label}
                </button>
              ))}
          </div>
        </nav>
      )}
    </div>
  );
}

const TOP_BLURB: Record<AviatorGameId, string> = {
  wheel: "Each pocket multiplies the amount you play",
  dice: "Your total multiplies the amount you play",
  scratch: "Match 3 to multiply the amount you play",
  coin: "Guess right to multiply the amount you play",
  box: "Every card hides a multiplier",
};

function ModeSwitch({ mode, busy, anyAds, onChange }: { mode: "free" | "top"; busy: boolean; anyAds: boolean; onChange: (m: "free" | "top") => void }) {
  return (
    <div className="mb-3 grid grid-cols-2 gap-1 rounded-2xl border border-violet-400/30 bg-black/30 p-1">
      {(
        [
          ["free", anyAds ? "📺 Free mode" : "🎁 Free mode", anyAds ? "Watch an ad, win TON" : "Play free, win TON"],
          ["top", "🏆 Top Prize", "Play with your TON, win more"],
        ] as const
      ).map(([k, label, sub]) => (
        <button
          key={k}
          disabled={busy}
          onClick={() => onChange(k)}
          className={`rounded-xl px-2 py-2 text-center transition ${
            mode === k ? "bg-gradient-to-b from-amber-300 to-orange-500 text-[#3b1600] shadow-[0_0_16px_rgba(217,174,82,0.45)]" : "text-violet-100"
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
          {fmtCoins(min)} – {fmtCoins(hardMax)} TON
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
          Win up to <b className="font-display text-base text-amber-300">{fmtCoins(Math.floor(n * maxMult))}</b> TON ({fmtMult(maxMult)})
        </p>
      )}
      {tooLow && (
        <button onClick={onBuy} className="mt-2 w-full rounded-xl bg-sky-500/20 py-2 text-xs font-bold text-sky-100">
          Not enough TON for Top Prize · 💎 Top up TON
        </button>
      )}
    </div>
  );
}

function WinPopup({ result, stake, onClose }: { result: AviatorResult; stake: number | null; onClose: () => void }) {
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
          <span key={i} className="aviator-coin-rain pointer-events-none absolute top-0 text-2xl" style={{ left: `${(i * 57) % 100}%`, animationDelay: `${(i % 6) * 0.12}s` }}>
            💎
          </span>
        ))}
      <div className="aviator-pop w-full max-w-xs rounded-[28px] bg-gradient-to-b from-amber-300 via-pink-500 to-violet-600 p-[3px] shadow-[0_0_60px_rgba(217,174,82,0.5)]" onClick={(e) => e.stopPropagation()}>
        <div className="rounded-[25px] bg-[#0a1f18] p-6 text-center">
          <p className="text-6xl">{lostFlip ? "💎" : big ? "🎉" : "🍀"}</p>
          <p className="mt-2 font-display text-3xl tracking-wide text-amber-300">{title}</p>
          {result.coins > 0 ? (
            <p className="mt-1 font-display text-4xl text-white">+{fmtCoins(result.coins)}</p>
          ) : (
            <p className="mt-1 text-sm text-violet-100/80">{top ? `Your ${fmtCoins(stake!)} TON didn't win this round.` : "Better luck on the next card!"}</p>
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
      return localStorage.getItem("aviator_wallet") ?? "";
    } catch {
      return "";
    }
  });
  const [sending, setSending] = useState(false);
  const hasWaiting = home.withdrawals.some((w) => w.status === "pending" || w.status === "paying");
  const waiting = hasWaiting && !home.player?.allowMultipleWithdrawals;
  const n = tonToUnits(amount);
  const progress = Math.min(100, (coins / cfg.minWithdrawCoins) * 100);
  const showPublic = home.proofs.showPublic;
  const tabNow = showPublic ? proofTab : "history";

  const submit = async () => {
    if (n < cfg.minWithdrawCoins) {
      toast.error(`The minimum is ${fmtCoins(cfg.minWithdrawCoins)} TON.`);
      return;
    }
    if (n > coins) {
      toast.error("You don't have that much TON.");
      return;
    }
    if (!looksLikeTonAddress(wallet)) {
      toast.error("Enter a valid TON wallet address.");
      return;
    }
    setSending(true);
    try {
      const r = await requestAviatorWithdraw({ data: { initData, coins: n, wallet: wallet.trim(), displayName: proofName.trim() } });
      try {
        localStorage.setItem("aviator_wallet", wallet.trim());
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
      <PlayerWithdrawalOffers initData={initData} app="aviator" />
      {home.proofs.showBanner && <ProofBanner url={home.proofs.channelUrl} onOpen={() => document.getElementById("aviator-proofs")?.scrollIntoView({ behavior: "smooth" })} />}
      <section className="rounded-[28px] bg-gradient-to-br from-amber-300 via-pink-500 to-violet-600 p-[3px]">
        <div className="rounded-[25px] bg-[#0a1f18] p-5 text-center">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-violet-200/70">Your balance</p>
          <div className="mt-1 flex items-center justify-center gap-2">
            <AviatorChip className="h-10 w-10" />
            <p className="font-display text-4xl text-amber-300">{fmtCoins(coins)} TON</p>
          </div>
          <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-gradient-to-r from-amber-300 to-orange-500" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-1.5 text-[11px] text-violet-200/80">
            {coins >= cfg.minWithdrawCoins
              ? "You can withdraw now!"
              : `${fmtCoins(cfg.minWithdrawCoins - coins)} more TON to reach the ${fmtCoins(cfg.minWithdrawCoins)} minimum`}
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
              <label className="text-xs font-bold text-violet-200">Amount (TON)</label>
              <div className="mt-1 flex gap-2">
                <input
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(",", ".").replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1"))}
                  placeholder={`Min ${fmtCoins(cfg.minWithdrawCoins)}`}
                  className="w-full rounded-xl border border-violet-400/30 bg-black/30 px-3 py-2.5 text-white placeholder:text-violet-300/50 focus:border-amber-300 focus:outline-none"
                />
                <button onClick={() => setAmount(String(unitsToTon(coins)))} className="rounded-xl bg-white/10 px-3 text-sm font-bold">
                  Max
                </button>
              </div>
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

      <section id="aviator-proofs" className="scroll-mt-4 rounded-[28px] border border-violet-400/25 bg-violet-950/50 p-5">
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
                    <AviatorChip className="h-[18px] w-[18px]" />
                    {fmtCoins(Number(w.coins))} TON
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

type TopupOrder = Awaited<ReturnType<typeof createAviatorTopupOrder>>;
const ORDER_KEY = "aviator_topup_order";

/** Buy Aviator coins with TON: pay from a TON wallet, the coins arrive once the payment is seen on the blockchain. */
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
  const coinsFor = tonToAviatorCoins(amount, cfg.topup.coinsPerTon);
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
        const r = await checkAviatorTopupOrder({ data: { initData, memo: o.memo } });
        if (r.status === "paid") {
          toast.success(`+${fmtCoins(r.coins)} TON added to your balance! 💎`);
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
      const o = order && order.ton === amount ? order : await createAviatorTopupOrder({ data: { initData, ton: amount } });
      setOrder(o);
      try {
        localStorage.setItem(ORDER_KEY, JSON.stringify(o));
      } catch {}
      const { payWithWallet } = await import("@/lib/wallet");
      const r = await payWithWallet(o.wallet, o.nano, o.memo);
      if (r.openedWallet) toast.message("Connect your TON wallet, then tap Pay again.");
      else toast.success("Payment sent. Your TON arrives in your balance as soon as the payment confirms.");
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
        <p className="font-display text-xl text-sky-200">💎 Top up TON</p>
        <p className="text-[11px] text-violet-100/80">
          Every TON you send is added to your balance, <b className="text-amber-300">1 TON = 1 TON</b>.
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
        {coinsFor > 0 && <p className="mt-1 text-xs text-violet-200/80">You'll get {fmtCoins(coinsFor)} TON</p>}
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
          <p>Paying from another wallet? Send exactly {order.ton} TON with this comment, or the payment can't be matched to you:</p>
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
              <span>✅ +{fmtCoins(Number(t.coins))} TON</span>
              <span>{t.paid_at ? new Date(t.paid_at).toLocaleDateString() : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** One-at-a-time aviator payout reveal. */
type TickerItem = Home["proofs"]["ticker"][number];

function WithdrawTicker({ initial, serverNow, minCoins, coinsPerTon, unit }: { initial: TickerItem[]; serverNow: number; minCoins: number; coinsPerTon: number; unit: string }) {
  const [items, setItems] = useState<TickerItem[]>(initial);
  // All devices use the server clock and the same Unix-time slot; reloads and late joins do not reset it.
  const [serverSkew, setServerSkew] = useState(() => serverNow - Date.now());
  const [sharedNow, setSharedNow] = useState(() => serverNow);
  useEffect(() => {
    const t = setInterval(() => setSharedNow(Date.now() + serverSkew), 100);
    return () => clearInterval(t);
  }, [serverSkew]);
  useEffect(() => setItems(initial), [initial]);
  useEffect(() => {
    const t = setInterval(() => {
      getAviatorTicker().then((result) => {
        if (result && Array.isArray(result.items)) {
          setItems(result.items);
          setServerSkew(result.serverNow - Date.now());
        }
      }).catch(() => {});
    }, 60_000);
    return () => clearInterval(t);
  }, []);

  const lines = items.length > 0 ? items.map((w) => ({
    key: String(w.id),
    text: <><span className="text-[#ff6b85]">✈</span> <b className="text-white">{w.name}</b> withdrew <b className="text-amber-200">{w.coins > 0 ? `${fmtCoins(w.coins)} TON` : `${w.ton} TON`}</b></>,
  })) : [{ key: "min", text: <>💎 Withdraw from <b className="text-amber-200">{fmtCoins(minCoins)} TON</b></> }];

  const tickerSlot = Math.floor(sharedNow / 5000);
  const active = lines[tickerSlot % lines.length];
  const animationElapsed = (sharedNow % 5000) / 1000;

  return (
    <div className="-mx-4 mb-3 px-4" aria-label="Recent withdrawals" aria-live="polite">
      <div className="overflow-hidden rounded-xl border border-white/10 bg-gradient-to-r from-[#0b1026] via-[#151d45] to-[#0b1026] px-3 py-2.5">
        <div className="mb-1 flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[.2em] text-[#ff6b85]">
          <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-[#ff2d55]" /> Live payouts
        </div>
        <div key={`${active.key}-${tickerSlot}`} style={{ animationDelay: `-${animationElapsed}s` }} className="min-h-5 text-xs font-semibold text-white aviator-proof-flip">
          {active.text}
        </div>
      </div>
    </div>
  );
}function ProofBanner({ url, onOpen }: { url: string; onOpen?: () => void }) {
  return (
    <section className="rounded-[24px] border border-white/10 bg-gradient-to-r from-[#151d45] to-[#0b1026] p-4">
      <div className="flex items-center gap-3">
        <AviatorChip className="h-11 w-11 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="font-display text-base text-white">🛡️ Official payout proofs</p>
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
          <a href={url} target="_blank" rel="noopener noreferrer" className="rounded-full bg-[#ff2d55]/20 px-3.5 py-1.5 text-[11px] font-bold text-[#ffb3c1]">
            View payout channel ↗
          </a>
        )}
      </div>
    </section>
  );
}

const NET_LABEL: Record<AviatorAdNetwork, string> = { adsgram: "Adsgram", monetag: "Monetag" };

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
  nets: AviatorAdNetwork[];
  busy: boolean;
  disabled: boolean;
  label: string;
  onWatch: (n: AviatorAdNetwork) => void;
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
  game: AviatorGameId;
  plays: number;
  playsLeft: number | null;
  left: number | null;
  limit: number;
  nets: AviatorAdNetwork[];
  busy: boolean;
  disabled: boolean;
  cooldownMs: number;
  onWatch: (n: AviatorAdNetwork) => void;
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
        {empty ? "Out of plays? " : ""}Watch an ad and get <b className="text-amber-300">+{plays} plays</b> of {AVIATOR_GAME_INFO[game].emoji} {AVIATOR_GAME_INFO[game].name}.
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
  nets: AviatorAdNetwork[];
  busy: boolean;
  disabled: boolean;
  cooldownMs: number;
  onWatch: (n: AviatorAdNetwork) => void;
}) {
  const out = left !== null && left <= 0;
  return (
    <section className="mt-4 rounded-[24px] border border-sky-300/40 bg-gradient-to-r from-sky-500/15 via-violet-950/60 to-fuchsia-500/15 p-4">
      <p className="font-display text-lg text-sky-200">📺 Watch ads for TON</p>
      <p className="text-[11px] text-violet-100/80">
        Earn <b className="text-amber-300">{fmtCoins(coinsEach)} TON</b> for each ad you choose to watch.
        {left !== null ? ` ${left} of ${limit} left today.` : ""}
      </p>
      {out ? (
        <p className="mt-3 rounded-2xl bg-white/5 py-2.5 text-center text-sm font-bold text-violet-200/80">Done for today. Come back tomorrow!</p>
      ) : (
        <NetButtons nets={nets} busy={busy} disabled={disabled} label={`Watch ad · +${fmtCoins(coinsEach)} TON`} onWatch={onWatch} tone="sky" cooldownMs={cooldownMs} />
      )}
    </section>
  );
}

/** Recent paid withdrawals everyone can check on Tonviewer. */
function PublicPayouts({ list, url, coinsPerTon }: { list: Home["proofs"]["payouts"]; url: string; coinsPerTon: number }) {
  return (
    <div>
      <p className="mb-3 text-[11px] text-violet-200/70">Every paid withdrawal, with its TON transaction link.</p>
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
                  <AviatorChip className="h-[22px] w-[22px]" />
                  {p.name}
                </span>
                <span className="font-display text-emerald-300">+{p.ton} TON</span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-violet-200/70">
                <span className="font-mono">{p.wallet}</span>
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-bold text-emerald-300">✅ Paid</span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-violet-200/70">
                <span>{fmtCoins(p.coins)} {p.currency_label || "TON"}{p.source_app ? ` · ${p.source_app}` : ""}</span>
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
  const shareText = `🎰 Play ${cfg.name} with me and win TON you can withdraw!${r.friendBonus > 0 ? ` Join with my link and get ${fmtCoins(r.friendBonus)} bonus TON.` : ""}`;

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
  if (r.friendBonus > 0) rules.push(`Your friend gets ${fmtCoins(r.friendBonus)} bonus TON for joining with your link.`);
  if (r.activeBonus > 0) rules.push(`You get ${fmtCoins(r.activeBonus)} TON when a friend plays ${r.activePlays} ${r.activePlays === 1 ? "time" : "times"}.`);
  if (r.topupPct > 0) rules.push(`You get ${r.topupPct}% of the TON your friends top up, every time.`);
  rules.push("Only new players count, and you can't invite yourself.");

  return (
    <div className="space-y-4">
      <section className="rounded-[28px] border border-amber-300/30 bg-gradient-to-b from-violet-900/60 to-[#07130f]/90 p-5 text-center shadow-[0_20px_60px_rgba(0,0,0,0.45)]">
        <p className="text-5xl">👥</p>
        <h2 className="mt-2 font-display text-2xl text-amber-300">Invite friends, earn TON</h2>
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
        <p className="text-center text-xs text-violet-200/80">Including {fmtCoins(ref!.topupEarned)} TON from friends' top-ups</p>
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

/** Opening screen: the plane climbing over a glowing runway line. */
function AviatorLoader() {
  const [name, setName] = useState("");
  useEffect(() => {
    try {
      setName(localStorage.getItem("lp-name") || "");
    } catch {}
  }, []);
  return (
    <div className="fixed inset-0 z-30 flex flex-col items-center justify-center px-8" role="status" aria-live="polite">
      <div className="relative h-40 w-64">
        <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle,rgba(255,45,85,0.28),transparent_65%)] blur-2xl" />
        <svg viewBox="0 0 256 160" className="absolute inset-0">
          <path d="M8 150 Q 150 145 240 20" fill="none" stroke="#ff2d55" strokeWidth="3" strokeLinecap="round" className="lp-draw lp-glow" />
        </svg>
        <img src="/aviator/plane.webp" alt="" className="lp-bob absolute right-0 top-0 w-32" />
      </div>
      <p className="lv-fade mt-6 font-display text-3xl text-white">{name || "Lucky Pilot"}</p>
      <div className="mt-6 h-1 w-44 overflow-hidden rounded-full bg-white/10">
        <div className="lv-bar h-full w-1/3 rounded-full bg-gradient-to-r from-transparent via-[#ff2d55] to-transparent" />
      </div>
      <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.35em] text-slate-400">Preparing for take-off</p>
    </div>
  );
}

/** Plane tabs above the game, shown when the admin has more than one plane on. */
function PlanePicker({ planes, value, onChange }: { planes: import("@/lib/aviator").AviatorPlane[]; value: number; onChange: (id: number) => void }) {
  const on = planes.filter((p) => p.enabled);
  if (on.length < 2) return null;
  const current = on.some((p) => p.id === value) ? value : on[0]!.id;
  return (
    <div className="mb-3 grid gap-1.5 rounded-2xl border border-white/10 bg-black/30 p-1" style={{ gridTemplateColumns: `repeat(${on.length}, minmax(0, 1fr))` }}>
      {on.map((p) => {
        const art = planeArt(p.id);
        const active = current === p.id;
        return (
          <button
            key={p.id}
            onClick={() => onChange(p.id)}
            className={`flex min-w-0 flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] font-extrabold leading-tight transition ${active ? "text-white" : "text-slate-400"}`}
            style={active ? { background: `linear-gradient(to bottom, ${art.color}cc, ${art.color}55)`, boxShadow: `0 6px 18px ${art.glow}` } : undefined}
          >
            <img src={art.img} alt="" className={`h-6 w-auto object-contain ${active ? "" : "opacity-70"}`} />
            <span className="w-full truncate text-center">{p.name}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Music and sound switch: All sound → Sounds only → Off. Saved on this phone. */
function SoundToggle() {
  const [mode, setMode] = useSoundMode();
  const next: Record<SoundMode, SoundMode> = { all: "sfx", sfx: "off", off: "all" };
  const label: Record<SoundMode, string> = { all: "Music and sounds on", sfx: "Music off, sounds on", off: "All sound off" };
  const icon: Record<SoundMode, string> = { all: "🔊", sfx: "🔉", off: "🔇" };
  return (
    <button
      onClick={() => {
        const m = next[mode];
        setMode(m);
        toast(label[m], { duration: 1500 });
      }}
      aria-label={label[mode]}
      title={label[mode]}
      className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 bg-[#0b1026]/90 text-lg shadow-[0_6px_20px_rgba(0,0,0,0.5)]"
    >
      {icon[mode]}
    </button>
  );
}
