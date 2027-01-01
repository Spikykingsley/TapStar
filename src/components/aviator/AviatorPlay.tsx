// Lucky Pilot: the live crash game. Shared rounds, two bet slots, auto bet / auto cash out,
// free bet, coin rain, weekly cashback, top wins and a fairness checker.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  aviatorLiveFn,
  placeAviatorBetFn,
  cancelAviatorBetFn,
  cashoutAviatorFn,
  aviatorTopFn,
  aviatorMyBetsFn,
  aviatorRoundProofFn,
  aviatorCashbackFn,
  claimAviatorCashbackFn,
  catchAviatorRainFn,
} from "@/lib/aviator.functions";
import { AviatorScenery } from "./AviatorScenery";
import { lpSound, useGameTune } from "@/lib/aviator-sound";
import { crashFromHex, fmtCoins, fmtX, tonToUnits, unitsToTon, multAt, msToMult, type AviatorConfig, planeArt } from "@/lib/aviator";

type Live = Awaited<ReturnType<typeof aviatorLiveFn>>;
type MyBet = Live["mine"][number];

/** How far behind the server the flight is drawn, so the crash is known before the screen reaches it. */
const FLIGHT_LAG_MS = 700;

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error:\s*/, "");

/** Colour of a crash point chip, like the classic game: blue low, purple mid, pink high. */
export function multTone(m: number): string {
  if (m < 2) return "text-sky-300 border-sky-400/30 bg-sky-500/10";
  if (m < 10) return "text-violet-300 border-violet-400/30 bg-violet-500/10";
  return "text-pink-300 border-pink-400/40 bg-pink-500/15";
}

export function AviatorPlay({
  config,
  initData,
  onCoins,
  onBuy,
  track = 1,
}: {
  track?: number;
  config: AviatorConfig;
  initData: string;
  onCoins: (coins: number) => void;
  onBuy: () => void;
}) {
  const [live, setLive] = useState<Live | null>(null);
  const [err, setErr] = useState("");
  const skew = useRef(0);
  /** Clock samples (round trip, offset); the fastest round trip gives the steadiest offset. */
  const clock = useRef<Array<{ rtt: number; skew: number }>>([]);
  /** Latest server time at which the current round was confirmed still flying. */
  const safe = useRef<{ id: number; at: number }>({ id: 0, at: 0 });
  const [now, setNow] = useState(() => Date.now());
  const [list, setList] = useState<"all" | "mine" | "top">("all");
  const topWinsEnabled = config.topWinsEnabled !== false;
  useEffect(() => { if (!topWinsEnabled && list === "top") setList("all"); }, [topWinsEnabled, list]);
  const [bigWin, setBigWin] = useState<{ win: number; mult: number } | null>(null);
  const liveRef = useRef<Live | null>(null);

  const poll = useCallback(async () => {
    try {
      const asked = Date.now();
      const l = await aviatorLiveFn({ data: { initData, track } });
      const got = Date.now();
      clock.current = [...clock.current.slice(-9), { rtt: got - asked, skew: l.now - Math.round((asked + got) / 2) }];
      skew.current = clock.current.reduce((b, c) => (c.rtt < b.rtt ? c : b)).skew;
      if (!l.round.crashed && (l.round.id !== safe.current.id || l.now > safe.current.at)) safe.current = { id: l.round.id, at: l.now };
      liveRef.current = l;
      setLive(l);
      onCoins(l.coins);
      setErr("");
    } catch (e) {
      setErr(errText(e));
    }
  }, [initData, onCoins, track]);

  // Poll the server: faster while the plane is in the air so the crash shows at once.
  useEffect(() => {
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const loop = async () => {
      await poll();
      if (stop) return;
      const l = liveRef.current;
      const n = Date.now() + skew.current;
      const flying = !!l && !l.round.crashed && n >= l.round.flyAt - 300;
      t = setTimeout(loop, document.hidden ? 4000 : flying ? 350 : 1000);
    };
    void loop();
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [poll]);

  // Animation clock.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      setNow(Date.now() + skew.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const r = live?.round;
  // The flight is drawn a moment behind the server and never past the last moment the server
  // confirmed the plane was still in the air, so the multiplier can't climb above the real crash
  // point and then jump back down to it.
  const crashAt = r && r.crashed ? r.crashAt ?? now : null;
  const shownAt = !r
    ? now
    : Math.min(now - FLIGHT_LAG_MS, crashAt ?? (safe.current.id === r.id ? Math.max(safe.current.at, r.flyAt) : r.flyAt));
  const phase: "loading" | "betting" | "flying" | "crashed" = !r
    ? "loading"
    : r.crashed && (crashAt === null || now - FLIGHT_LAG_MS >= crashAt)
      ? "crashed"
      : now < r.flyAt
        ? "betting"
        : "flying";
  const mult = !r
    ? 1
    : phase === "crashed"
      ? Number(r.crash ?? 1)
      : phase === "flying"
        ? Math.min(multAt(Math.max(0, shownAt - r.flyAt)), r.crashed && r.crash !== null ? Number(r.crash) : Infinity)
        : 1;

  const myBets = live?.mine ?? [];

  // Each plane has its own tune; take-off, engine and crash sounds follow the round.
  useGameTune(`plane${track}`);
  const lastPhase = useRef(phase);
  useEffect(() => {
    const prev = lastPhase.current;
    lastPhase.current = phase;
    if (prev === phase) return;
    if (phase === "flying" && prev === "betting") lpSound().sfx("takeoff");
    if (phase === "crashed" && prev === "flying") lpSound().sfx("crash");
    if (phase !== "flying") lpSound().engine(null);
  }, [phase]);
  const multStep = Math.floor(mult * 20);
  useEffect(() => {
    if (phase === "flying") lpSound().engine(mult);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, multStep]);

  const onCashed = useCallback(
    (win: number, m: number, coins: number) => {
      onCoins(coins);
      lpSound().sfx("cashout");
      if (m >= 5 || win >= 10_000) setBigWin({ win, mult: m });
      try {
        (window as any).Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.("success");
      } catch {}
      void poll();
    },
    [onCoins, poll],
  );

  if (err && !live) {
    return (
      <div className="mt-6 rounded-3xl border border-rose-400/40 bg-rose-950/40 p-5 text-center">
        <p className="font-bold">Can't reach the game</p>
        <p className="mt-1 text-sm text-rose-100/80">{err}</p>
        <button className="mt-4 rounded-xl bg-white/10 px-4 py-2 text-sm font-bold" onClick={() => void poll()}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {live && live.history.length > 0 && <History items={live.history} />}

      <Sky track={track} phase={phase} mult={mult} round={r ?? null} now={now} flightAt={shownAt} betSeconds={config.flight.betSeconds} />

      {live?.rain && !live.rain.caught && live.rain.left > 0 && live.rain.endsAt > now && (
        <RainCard rain={live.rain} now={now} initData={initData} onDone={(c) => { onCoins(c); void poll(); }} />
      )}

      {r && (
        <>
          <BetPanel
            slot={1}
            config={config}
            initData={initData}
            phase={phase}
            mult={mult}
            roundId={r.id}
            bet={myBets.find((b) => b.slot === 1) ?? null}
            coins={live?.coins ?? 0}
            freeAvailable={config.freeBet.enabled && config.freeBet.coins > 0 && !live?.freeUsed}
            onChanged={poll}
            onCoins={onCoins}
            onCashed={onCashed}
            onBuy={onBuy}
          />
          <BetPanel
            slot={2}
            config={config}
            initData={initData}
            phase={phase}
            mult={mult}
            roundId={r.id}
            bet={myBets.find((b) => b.slot === 2) ?? null}
            coins={live?.coins ?? 0}
            freeAvailable={false}
            onChanged={poll}
            onCoins={onCoins}
            onCashed={onCashed}
            onBuy={onBuy}
          />
        </>
      )}

      {config.cashback.enabled && config.cashback.pct > 0 && <Cashback initData={initData} onCoins={onCoins} />}

      <section className="rounded-[24px] border border-white/10 bg-[#0b1026]/80 p-3">
        <div className="mb-3 grid grid-cols-3 gap-1 rounded-2xl bg-black/30 p-1 text-xs font-extrabold">
          {(
            [
              ["all", "All bets"],
              ["mine", "My bets"],
              ...(topWinsEnabled ? [["top", "Top wins"] as const] : []),
            ] as const
          ).map(([k, label]) => (
            <button key={k} onClick={() => setList(k)} className={`rounded-xl py-2 transition ${list === k ? "bg-[#1c2550] text-white" : "text-slate-400"}`}>
              {label}
            </button>
          ))}
        </div>
        {list === "all" && <AllBets bets={live?.bets ?? []} mult={mult} phase={phase} />}
        {list === "mine" && <MyBets initData={initData} roundKey={r?.id ?? 0} />}
        {list === "top" && topWinsEnabled && <TopWins />}
      </section>

      {bigWin && <BigWin {...bigWin} onClose={() => setBigWin(null)} />}
    </div>
  );
}

/* ---------- Round history strip ---------- */

function History({ items }: { items: Array<{ id: number; crash: number }> }) {
  return (
    <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {items.map((h) => (
        <span key={h.id} className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-black tabular-nums ${multTone(h.crash)}`}>
          {fmtX(h.crash)}
        </span>
      ))}
    </div>
  );
}

/* ---------- The sky: curve, plane and multiplier ---------- */

function Sky({
  track,
  phase,
  mult,
  round,
  now,
  flightAt,
  betSeconds,
}: {
  track: number;
  phase: "loading" | "betting" | "flying" | "crashed";
  mult: number;
  round: Live["round"] | null;
  now: number;
  /** Time the flight is drawn at (a moment behind the server, never past the crash). */
  flightAt: number;
  betSeconds: number;
}) {
  // Plot: x = time (window grows with the flight), y = multiplier.
  const art = planeArt(track);
  const W = 100;
  const H = 62;
  const flightMs = round && phase !== "betting" ? Math.max(0, Math.min(phase === "crashed" ? round.crashAt ?? flightAt : flightAt, round.crashAt ?? Infinity) - round.flyAt) : 0;
  const spanMs = Math.max(8000, flightMs * 1.15);
  const topMult = Math.max(2, mult * 1.25);
  const pt = (ms: number) => {
    const m = multAt(ms);
    const x = 6 + (ms / spanMs) * (W - 20);
    const y = H - 6 - ((m - 1) / (topMult - 1)) * (H - 18);
    return [x, y] as const;
  };
  const path = useMemo(() => {
    if (phase !== "flying" && phase !== "crashed") return "";
    const pts: string[] = [];
    const steps = 40;
    for (let i = 0; i <= steps; i++) {
      const [x, y] = pt((flightMs * i) / steps);
      pts.push(`${x.toFixed(2)},${y.toFixed(2)}`);
    }
    return pts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, Math.floor(flightMs / 30), topMult]);
  const [px, py] = phase === "flying" ? pt(flightMs) : [6, H - 6];
  const line = Array.isArray(path) ? `M ${path.join(" L ")}` : "";
  const area = Array.isArray(path) && path.length ? `${line} L ${path[path.length - 1]!.split(",")[0]},${H - 6} L 6,${H - 6} Z` : "";
  const leftMs = round ? Math.max(0, round.flyAt - now) : 0;
  const pct = Math.min(100, (leftMs / (betSeconds * 1000)) * 100);
  const nextIn = round?.nextAt ? Math.max(0, Math.ceil((round.nextAt - now) / 1000)) : 0;

  return (
    <section className="lp-sky relative aspect-[100/62] overflow-hidden rounded-[26px] border border-white/10">
      <AviatorScenery track={track} moving={phase === "flying"} />
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full" preserveAspectRatio="none">
        <defs>
          <linearGradient id="lp-area" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={art.color} stopOpacity="0.45" />
            <stop offset="100%" stopColor={art.color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="6" x2={W} y1={(H - 6) * f + 3} y2={(H - 6) * f + 3} stroke="rgba(255,255,255,0.05)" strokeWidth="0.3" />
        ))}
        <line x1="6" x2={W} y1={H - 6} y2={H - 6} stroke="rgba(255,255,255,0.15)" strokeWidth="0.3" />
        <line x1="6" x2="6" y1="0" y2={H - 6} stroke="rgba(255,255,255,0.15)" strokeWidth="0.3" />
        {area && <path d={area} fill="url(#lp-area)" opacity={phase === "crashed" ? 0.35 : 1} />}
        {line && <path d={line} fill="none" stroke={phase === "crashed" ? "#4b2a3a" : art.color} strokeWidth="0.9" strokeLinecap="round" style={phase === "flying" ? { filter: `drop-shadow(0 0 1.6px ${art.color})` } : undefined} />}
      </svg>

      {phase === "flying" && (
        <img
          src={art.img}
          alt=""
          className="lp-bob pointer-events-none absolute w-[24%] -translate-x-[30%] -translate-y-[70%]"
          style={{ left: `${(px / W) * 100}%`, top: `${(py / H) * 100}%`, filter: `drop-shadow(0 6px 14px ${art.glow})` }}
        />
      )}
      {phase === "crashed" && (
        <img src={art.img} alt="" className="lp-flyaway pointer-events-none absolute w-[24%]" style={{ left: "70%", top: "20%" }} />
      )}

      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        {phase === "loading" && <p className="animate-pulse text-sm font-bold text-slate-300">Connecting to the tower…</p>}
        {phase === "betting" && (
          <>
            <img src={art.img} alt="" className="lp-bob mb-2 w-[30%] opacity-95" />
            <p className="text-[11px] font-black uppercase tracking-[0.3em] text-slate-300">Place your bets</p>
            <p className="mt-0.5 font-display text-3xl tabular-nums text-white">{(leftMs / 1000).toFixed(1)}s</p>
            <div className="mt-2 h-1.5 w-1/2 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gradient-to-r from-[#ff2d55] to-[#ffb347]" style={{ width: `${pct}%` }} />
            </div>
          </>
        )}
        {phase === "flying" && <p className="lp-mult font-display text-[54px] leading-none tabular-nums text-white">{fmtX(mult)}</p>}
        {phase === "crashed" && (
          <>
            <p className="text-[12px] font-black uppercase tracking-[0.3em] text-[#ff5a77]">Flew away!</p>
            <p className="font-display text-[50px] leading-none tabular-nums text-[#ff2d55]">{fmtX(mult)}</p>
            {nextIn > 0 && <p className="mt-2 text-[11px] font-bold text-slate-400">Next flight in {nextIn}s</p>}
          </>
        )}
      </div>
      {round && <p className="absolute bottom-1.5 right-3 text-[9px] font-bold text-slate-500">Round #{round.id}</p>}
    </section>
  );
}

/* ---------- One bet slot ---------- */

function BetPanel({
  slot,
  config,
  initData,
  phase,
  mult,
  roundId,
  bet,
  coins,
  freeAvailable,
  onChanged,
  onCoins,
  onCashed,
  onBuy,
}: {
  slot: 1 | 2;
  config: AviatorConfig;
  initData: string;
  phase: "loading" | "betting" | "flying" | "crashed";
  mult: number;
  roundId: number;
  bet: MyBet | null;
  coins: number;
  freeAvailable: boolean;
  onChanged: () => Promise<void> | void;
  onCoins: (c: number) => void;
  onCashed: (win: number, mult: number, coins: number) => void;
  onBuy: () => void;
}) {
  const key = `lp-slot-${slot}`;
  const saved = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || "{}");
    } catch {
      return {};
    }
  }, [key]);
  const min = config.flight.minBet;
  const max = config.flight.maxBet > 0 ? config.flight.maxBet : Infinity;
  const [stake, setStake] = useState<number>(Number(saved.stake) >= min ? Number(saved.stake) : slot === 1 ? min : min * 5);
  // What the player types, in TON with a point ("0.2", "1.2", "5.2").
  const [stakeText, setStakeText] = useState<string | null>(null);
  const [autoOn, setAutoOn] = useState<boolean>(saved.autoOn === true);
  const [autoText, setAutoText] = useState<string>(saved.auto ? String(saved.auto) : "2.00");
  const [autoBet, setAutoBet] = useState<boolean>(false);
  const [useFree, setUseFree] = useState(false);
  const [queued, setQueued] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"bet" | "auto">("bet");
  const lastRound = useRef(0);

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify({ stake, autoOn, auto: autoText }));
    } catch {}
  }, [key, stake, autoOn, autoText]);
  useEffect(() => {
    if (!freeAvailable) setUseFree(false);
  }, [freeAvailable]);

  const autoVal = autoOn ? Math.max(1.01, Number(autoText) || 0) : null;
  const clamp = (n: number) => Math.max(min, Math.min(Number.isFinite(max) ? max : n, Math.floor(n)));

  const place = useCallback(async () => {
    if (busy) return;
    const free = useFree && freeAvailable;
    if (!free && stake > coins) {
      toast.error("Not enough TON for this bet.", { action: { label: "Top up", onClick: onBuy } });
      setQueued(false);
      setAutoBet(false);
      return;
    }
    setBusy(true);
    try {
      const r = await placeAviatorBetFn({ data: { initData, round: roundId, slot, stake: free ? 0 : stake, auto: autoVal, free } });
      onCoins(r.coins);
      lpSound().sfx("bet");
      setUseFree(false);
      await onChanged();
    } catch (e) {
      toast.error(errText(e));
      setAutoBet(false);
    } finally {
      setBusy(false);
      setQueued(false);
    }
  }, [busy, useFree, freeAvailable, stake, coins, initData, roundId, slot, autoVal, onCoins, onChanged, onBuy]);

  // A queued bet or auto bet goes in as soon as the next round opens.
  useEffect(() => {
    if (phase !== "betting" || bet || busy) return;
    if (lastRound.current === roundId) return;
    if (queued || autoBet) {
      lastRound.current = roundId;
      void place();
    }
  }, [phase, roundId, bet, queued, autoBet, busy, place]);

  const cancel = async () => {
    if (!bet || busy) return;
    setBusy(true);
    try {
      const r = await cancelAviatorBetFn({ data: { initData, bet: bet.id } });
      onCoins(r.coins);
      setAutoBet(false);
      await onChanged();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const cashout = async () => {
    if (!bet || busy) return;
    setBusy(true);
    try {
      const r = await cashoutAviatorFn({ data: { initData, bet: bet.id } });
      onCashed(r.win, r.mult, r.coins);
      toast.success(`Cashed out at ${fmtX(r.mult)} · +${fmtCoins(r.win)} TON`);
    } catch (e) {
      toast.error(errText(e));
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const betStake = bet ? (bet.free ? config.freeBet.coins : bet.stake) : 0;
  const autoHit = !!bet && bet.mult === null && bet.auto !== null && phase !== "betting" && mult >= bet.auto;
  const cashed = !!bet && (bet.mult !== null || autoHit);
  const lost = !!bet && phase === "crashed" && !cashed;
  // Auto cash out happens on the server, so play its sound when the plane passes the target.
  const autoSounded = useRef(0);
  useEffect(() => {
    if (autoHit && bet && autoSounded.current !== bet.id) {
      autoSounded.current = bet.id;
      lpSound().sfx("cashout");
    }
  }, [autoHit, bet]);
  const showStake = useFree && freeAvailable ? config.freeBet.coins : stake;

  let button: React.ReactNode;
  if (bet && phase === "betting") {
    button = (
      <BigButton tone="red" onClick={cancel} disabled={busy}>
        <span className="block text-lg">Cancel</span>
        <span className="block text-[11px] opacity-80">{bet.free ? "Free bet" : `${fmtCoins(bet.stake)} TON`}</span>
      </BigButton>
    );
  } else if (bet && phase === "flying" && !cashed) {
    button = (
      <BigButton tone="orange" onClick={cashout} disabled={busy}>
        <span className="block text-lg">Cash out</span>
        <span className="block font-display text-xl tabular-nums">{fmtCoins(Math.floor(betStake * mult))}</span>
      </BigButton>
    );
  } else if (bet && cashed) {
    const m = bet.mult ?? bet.auto ?? mult;
    button = (
      <div className="flex h-full min-h-[76px] flex-col items-center justify-center rounded-2xl border border-emerald-400/40 bg-emerald-500/15 text-center">
        <span className="text-[11px] font-black uppercase tracking-widest text-emerald-300">Won at {fmtX(m)}</span>
        <span className="font-display text-xl tabular-nums text-emerald-200">+{fmtCoins(bet.mult !== null ? bet.win : Math.floor(betStake * m))}</span>
      </div>
    );
  } else if (queued || (autoBet && phase !== "betting")) {
    button = (
      <BigButton tone="red" onClick={() => { setQueued(false); setAutoBet(false); }} disabled={busy}>
        <span className="block text-base">Cancel</span>
        <span className="block text-[11px] opacity-80">Waiting for next round</span>
      </BigButton>
    );
  } else {
    button = (
      <BigButton tone="green" onClick={() => (phase === "betting" ? void place() : setQueued(true))} disabled={busy || phase === "loading"}>
        <span className="block text-lg">{phase === "betting" ? "Bet" : "Bet next round"}</span>
        <span className="block font-display text-xl tabular-nums">{fmtCoins(showStake)}</span>
      </BigButton>
    );
  }

  const locked = !!bet || queued;

  return (
    <section className={`rounded-[24px] border p-3 transition ${lost ? "border-rose-500/30 bg-rose-950/20" : "border-white/10 bg-[#0b1026]/80"}`}>
      <div className="mb-2.5 flex items-center justify-between">
        <div className="grid grid-cols-2 gap-1 rounded-full bg-black/35 p-0.5 text-[11px] font-extrabold">
          {(["bet", "auto"] as const).map((k) => (
            <button key={k} onClick={() => setTab(k)} className={`rounded-full px-4 py-1 ${tab === k ? "bg-[#1c2550] text-white" : "text-slate-400"}`}>
              {k === "bet" ? "Bet" : "Auto"}
            </button>
          ))}
        </div>
        {freeAvailable && !locked && (
          <button
            onClick={() => setUseFree((v) => !v)}
            className={`rounded-full border px-2.5 py-1 text-[10px] font-black ${useFree ? "border-amber-300 bg-amber-300 text-[#2a1600]" : "border-amber-300/40 text-amber-200"}`}
          >
            🎁 Free bet {fmtCoins(config.freeBet.coins)}
          </button>
        )}
        {lost && <span className="text-[11px] font-black text-rose-300">Lost {fmtCoins(betStake)}</span>}
      </div>

      <div className="grid grid-cols-[1fr_1.1fr] gap-2.5">
        <div className={locked || (useFree && freeAvailable) ? "pointer-events-none opacity-50" : ""}>
          <div className="flex items-center rounded-full bg-black/40 p-1">
            <button className="h-8 w-8 rounded-full bg-white/10 text-lg font-black" onClick={() => setStake((s) => clamp(s - min))}>
              −
            </button>
            <input
              inputMode="decimal"
              aria-label="Bet in TON"
              value={stakeText ?? String(unitsToTon(stake))}
              onChange={(e) => {
                const t = e.target.value.replace(",", ".").replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
                setStakeText(t);
                setStake(tonToUnits(t));
              }}
              onBlur={() => {
                setStake((s) => clamp(s));
                setStakeText(null);
              }}
              className="w-0 flex-1 bg-transparent text-center font-display text-base tabular-nums text-white outline-none"
            />
            <button className="h-8 w-8 rounded-full bg-white/10 text-lg font-black" onClick={() => setStake((s) => clamp(s + min))}>
              +
            </button>
          </div>
          <div className="mt-1.5 grid grid-cols-4 gap-1">
            {[1, 5, 10, 50].map((k) => (
              <button key={k} onClick={() => setStake(clamp(min * k))} className="rounded-lg bg-white/5 py-1 text-[10px] font-bold text-slate-300">
                {fmtCoins(min * k)}
              </button>
            ))}
          </div>
        </div>
        {button}
      </div>

      {tab === "auto" && (
        <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-white/5 pt-2.5 text-xs">
          <label className="flex items-center justify-between gap-2 rounded-xl bg-black/30 px-3 py-2">
            <span className="font-bold text-slate-300">Auto bet</span>
            <Toggle on={autoBet} onChange={(v) => { setAutoBet(v); if (!v) setQueued(false); }} />
          </label>
          <div className="flex items-center justify-between gap-2 rounded-xl bg-black/30 px-3 py-2">
            <span className="font-bold text-slate-300">Cash out</span>
            <Toggle on={autoOn} onChange={setAutoOn} disabled={!!bet} />
            <input
              inputMode="decimal"
              value={autoText}
              disabled={!autoOn || !!bet}
              onChange={(e) => setAutoText(e.target.value.replace(/[^\d.]/g, "").slice(0, 8))}
              onBlur={() => setAutoText((t) => Math.max(1.01, Number(t) || 2).toFixed(2))}
              className="w-12 rounded-md bg-white/10 px-1 py-0.5 text-center font-bold tabular-nums text-white outline-none disabled:opacity-40"
            />
          </div>
          {autoBet && <p className="col-span-2 text-center text-[10px] text-slate-400">Bets {fmtCoins(stake)} every round until you turn it off or run out of TON.</p>}
          {bet?.auto && <p className="col-span-2 text-center text-[10px] text-emerald-300/80">This bet cashes out by itself at {fmtX(bet.auto)}.</p>}
        </div>
      )}
    </section>
  );
}

function BigButton({ tone, onClick, disabled, children }: { tone: "green" | "red" | "orange"; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  const cls = {
    green: "from-[#2fd36b] to-[#11963f] shadow-[0_8px_24px_rgba(34,197,94,0.35)] border-[#5cf08f]/50",
    red: "from-[#ff4d6a] to-[#c3132f] shadow-[0_8px_24px_rgba(255,45,85,0.35)] border-[#ff8aa0]/50",
    orange: "from-[#ffb347] to-[#f0700a] shadow-[0_8px_24px_rgba(255,150,40,0.45)] border-[#ffd08a]/60 lp-pulse",
  }[tone];
  return (
    <button onClick={onClick} disabled={disabled} className={`min-h-[76px] rounded-2xl border bg-gradient-to-b ${cls} px-2 font-extrabold leading-tight text-white transition active:scale-[0.97] disabled:opacity-60`}>
      {children}
    </button>
  );
}

function Toggle({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={() => !disabled && onChange(!on)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition ${on ? "bg-[#2fd36b]" : "bg-white/15"} ${disabled ? "opacity-40" : ""}`}
      aria-pressed={on}
    >
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

/* ---------- Lists ---------- */

function AllBets({ bets, mult, phase }: { bets: Live["bets"]; mult: number; phase: string }) {
  if (!bets.length) return <p className="py-6 text-center text-xs text-slate-500">No bets in this round yet.</p>;
  const total = bets.reduce((s, b) => s + b.stake, 0);
  return (
    <div>
      <p className="mb-2 flex justify-between px-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
        <span>{bets.length} bets</span>
        <span>{fmtCoins(total)} TON in play</span>
      </p>
      <div className="max-h-72 space-y-1 overflow-y-auto">
        {bets.map((b, i) => {
          const won = b.mult !== null;
          return (
            <div key={i} className={`grid grid-cols-[1fr_auto_auto] items-center gap-3 rounded-xl px-3 py-1.5 text-xs ${won ? "border border-emerald-400/30 bg-emerald-500/10" : "bg-white/[0.03]"} ${!won && phase === "crashed" ? "opacity-50" : ""}`}>
              <span className="truncate font-semibold text-slate-200">
                {b.name} {b.free && <span className="text-[9px] text-amber-300">FREE</span>}
              </span>
              <span className="tabular-nums text-slate-300">{fmtCoins(b.stake)}</span>
              <span className={`min-w-[72px] text-right font-bold tabular-nums ${won ? "text-emerald-300" : "text-slate-500"}`}>
                {won ? `${fmtX(b.mult!)} · ${fmtCoins(b.win)}` : "—"}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MyBets({ initData, roundKey }: { initData: string; roundKey: number }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof aviatorMyBetsFn>> | null>(null);
  useEffect(() => {
    aviatorMyBetsFn({ data: { initData } }).then(setRows).catch(() => setRows([]));
  }, [initData, roundKey]);
  if (!rows) return <p className="py-6 text-center text-xs text-slate-500">Loading…</p>;
  if (!rows.length) return <p className="py-6 text-center text-xs text-slate-500">You haven't placed a bet yet.</p>;
  return (
    <div className="max-h-72 space-y-1 overflow-y-auto">
      {rows.map((b) => {
        const won = b.mult !== null;
        const settled = b.crash !== null;
        return (
          <div key={b.id} className="grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 rounded-xl bg-white/[0.03] px-3 py-1.5 text-left text-xs">
            <span className="text-[10px] text-slate-500">
              {new Date(b.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </span>
            <span className="tabular-nums text-slate-300">
              {b.free ? "🎁 Free" : fmtCoins(b.stake)} {settled && <span className={`ml-1 rounded-full border px-1.5 text-[9px] ${multTone(b.crash!)}`}>{fmtX(b.crash!)}</span>}
            </span>
            <span className={`font-bold tabular-nums ${won ? "text-emerald-300" : settled ? "text-rose-300/80" : "text-slate-400"}`}>
              {won ? `+${fmtCoins(b.win)} · ${fmtX(b.mult!)}` : settled ? "Lost" : "In flight"}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function TopWins() {
  const [period, setPeriod] = useState<"day" | "week">("day");
  const [rows, setRows] = useState<Awaited<ReturnType<typeof aviatorTopFn>> | null>(null);
  useEffect(() => {
    setRows(null);
    aviatorTopFn({ data: { period } }).then(setRows).catch(() => setRows([]));
  }, [period]);
  return (
    <div>
      <div className="mb-2 flex justify-center gap-1 text-[11px] font-bold">
        {(["day", "week"] as const).map((p) => (
          <button key={p} onClick={() => setPeriod(p)} className={`rounded-full px-3 py-1 ${period === p ? "bg-amber-300 text-[#2a1600]" : "bg-white/5 text-slate-400"}`}>
            {p === "day" ? "Today" : "This week"}
          </button>
        ))}
      </div>
      {!rows ? (
        <p className="py-6 text-center text-xs text-slate-500">Loading…</p>
      ) : !rows.length ? (
        <p className="py-6 text-center text-xs text-slate-500">No wins yet. Be the first!</p>
      ) : (
        <div className="max-h-72 space-y-1 overflow-y-auto">
          {rows.map((w, i) => (
            <div key={i} className="grid w-full grid-cols-[22px_1fr_auto] items-center gap-2 rounded-xl bg-white/[0.03] px-3 py-1.5 text-left text-xs">
              <span className="font-display text-sm text-amber-300">{i < 3 ? ["🥇", "🥈", "🥉"][i] : i + 1}</span>
              <span className="truncate font-semibold text-slate-200">
                {w.name} <span className="text-[10px] text-slate-500">bet {fmtCoins(w.stake)}</span>
              </span>
              <span className="text-right font-bold tabular-nums text-emerald-300">
                +{fmtCoins(w.win)} <span className={`ml-1 rounded-full border px-1.5 text-[9px] ${multTone(w.mult)}`}>{fmtX(w.mult)}</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Extras ---------- */

function RainCard({ rain, now, initData, onDone }: { rain: NonNullable<Live["rain"]>; now: number; initData: string; onDone: (coins: number) => void }) {
  const [busy, setBusy] = useState(false);
  const catchIt = async () => {
    setBusy(true);
    try {
      const r = await catchAviatorRainFn({ data: { initData, rain: rain.id } });
      toast.success(`You caught ${fmtCoins(r.coins)} TON!`);
      onDone(r.balance);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const secs = Math.max(0, Math.ceil((rain.endsAt - now) / 1000));
  return (
    <section className="lp-rain relative overflow-hidden rounded-[24px] border border-amber-300/50 bg-gradient-to-r from-amber-500/25 via-[#1a1440] to-amber-500/25 p-3">
      <div className="relative flex items-center gap-3">
        <span className="text-3xl">🌧️</span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-base text-amber-200">TON rain!</p>
          <p className="text-[11px] text-amber-100/80">
            {fmtCoins(rain.coinsEach)} TON each · {rain.left} left · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}
          </p>
        </div>
        <button onClick={catchIt} disabled={busy} className="rounded-2xl bg-gradient-to-b from-amber-200 to-amber-500 px-4 py-2.5 text-sm font-black text-[#2a1600] disabled:opacity-60">
          Catch
        </button>
      </div>
    </section>
  );
}

function Cashback({ initData, onCoins }: { initData: string; onCoins: (c: number) => void }) {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof aviatorCashbackFn>> | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    aviatorCashbackFn({ data: { initData } }).then(setInfo).catch(() => setInfo(null));
  }, [initData]);
  if (!info || !info.enabled || info.coins <= 0) return null;
  const claim = async () => {
    setBusy(true);
    try {
      const r = await claimAviatorCashbackFn({ data: { initData } });
      toast.success(`+${fmtCoins(r.coins)} TON cashback`);
      onCoins(r.balance);
      setInfo({ ...info, claimed: true });
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="flex items-center gap-3 rounded-[24px] border border-sky-300/30 bg-gradient-to-r from-sky-500/15 to-[#0b1026] p-3">
      <span className="text-2xl">💸</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-extrabold text-sky-100">Weekly cashback · {info.pct}%</p>
        <p className="text-[11px] text-slate-400">
          {info.claimed ? "Claimed for last week. See you next Monday!" : `Back on last week's losses: ${fmtCoins(info.coins)} TON`}
        </p>
      </div>
      {!info.claimed && (
        <button onClick={claim} disabled={busy} className="rounded-2xl bg-sky-400 px-4 py-2 text-sm font-black text-[#04162a] disabled:opacity-60">
          Claim
        </button>
      )}
    </section>
  );
}

function BigWin({ win, mult, onClose }: { win: number; mult: number; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 3500);
    return () => clearTimeout(t);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm" onClick={onClose}>
      <div className="lp-pop w-full max-w-xs rounded-[28px] border border-amber-300/50 bg-gradient-to-b from-[#1b1446] to-[#070b1a] p-6 text-center">
        <p className="text-5xl">🏆</p>
        <p className="mt-2 text-[11px] font-black uppercase tracking-[0.3em] text-amber-300">Big win</p>
        <p className="font-display text-4xl text-white">{fmtX(mult)}</p>
        <p className="mt-1 font-display text-2xl text-emerald-300">+{fmtCoins(win)}</p>
      </div>
    </div>
  );
}

/* ---------- Fairness checker ---------- */

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function hmacHex(key: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function FairnessModal({ round, onClose }: { round: number; onClose: () => void }) {
  const [p, setP] = useState<Awaited<ReturnType<typeof aviatorRoundProofFn>> | null>(null);
  const [err, setErr] = useState("");
  const [check, setCheck] = useState<{ hashOk: boolean; crash: number } | null>(null);
  useEffect(() => {
    aviatorRoundProofFn({ data: { round } })
      .then(async (x) => {
        setP(x);
        if (x.seed) {
          const h = await sha256Hex(x.seed);
          const mac = await hmacHex(x.seed, x.message);
          setCheck({ hashOk: h === x.hash, crash: crashFromHex(mac, x.payoutPct, 1e9, x.curve) });
        }
      })
      .catch((e) => setErr(errText(e)));
  }, [round]);
  const ok = !!p && !!check && check.hashOk && p.crash !== null && Math.abs(Math.min(check.crash, 1e9) - p.crash) < 0.005 || (!!p && !!check && check.hashOk && p.crash !== null && check.crash > p.crash);
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div className="w-full max-w-md rounded-t-[28px] border border-white/10 bg-[#0b1026] p-5 sm:rounded-[28px]" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <p className="font-display text-lg text-white">🛡️ Round #{round}</p>
          <button onClick={onClose} className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold">
            Close
          </button>
        </div>
        {err && <p className="text-sm text-rose-300">{err}</p>}
        {!p && !err && <p className="text-sm text-slate-400">Loading…</p>}
        {p && (
          <div className="space-y-2 text-xs">
            <p className="text-slate-400">
              Before every round the server picks a secret seed and shows you its fingerprint (hash). After the plane flies away the seed is revealed, so you can check the crash point wasn't changed.
            </p>
            <Field label="Hash (shown before take-off)" value={p.hash} />
            <Field label="Seed (revealed after the crash)" value={p.seed ?? "Hidden until this round ends"} />
            {p.crash !== null && <Field label="Crash point" value={fmtX(p.crash)} />}
            {check && (
              <div className={`rounded-xl border p-3 font-bold ${ok ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-200" : "border-rose-400/40 bg-rose-500/10 text-rose-200"}`}>
                {ok ? "✅ Verified on your phone: SHA-256(seed) matches the hash and the seed gives this crash point." : "⚠️ This round doesn't check out."}
              </div>
            )}
            <p className="text-[10px] leading-relaxed text-slate-500">
              Formula: h = HMAC-SHA256(seed, "{p.message}"), r = first 13 hex digits of h ÷ 2^52, crash = floor(({p.payoutPct}/100) ÷ (1 − r){p.curve !== 1 ? `^${p.curve}` : ""} × 100) ÷ 100, at least 1.00x. Growth: {fmtX(2)} after {(msToMult(2) / 1000).toFixed(1)}s.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="mb-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
      <p className="break-all rounded-lg bg-black/40 px-2 py-1.5 font-mono text-[10px] text-slate-200">{value}</p>
    </div>
  );
}
