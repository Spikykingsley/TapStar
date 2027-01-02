// PvP Battle and Ice vs Fire screens. The server decides every result; this only shows it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { battleJoinFn, battleLeaveFn, battleLiveFn, battleMyRoundsFn } from "@/lib/battle.functions";
import { chanceOf, fmtCoins, sideMultiplier, tonToUnits, unitsToTon, type ArenaEntry, type ArenaGame, type ArenaLive, type BattleConfig } from "@/lib/battle";
import { BattleChip } from "./BattleChip";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error:\s*/, "");
const pct = (x: number) => `${(x * 100).toFixed(x > 0 && x < 0.1 ? 1 : x >= 0.995 ? 0 : 1)}%`;

/** Polls one game about once a second and keeps the phone's clock in line with the server's. */
function useArena(game: ArenaGame, initData: string, onCoins: (c: number) => void) {
  const [live, setLive] = useState<ArenaLive | null>(null);
  const [error, setError] = useState("");
  const offset = useRef(0);
  const busy = useRef(false);
  const [, force] = useState(0);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const sent = Date.now();
    try {
      const l = await battleLiveFn({ data: { initData, game } });
      const got = Date.now();
      offset.current = l.now - (sent + got) / 2;
      setLive(l);
      setError("");
      if (typeof l.coins === "number" || typeof l.coins === "string") onCoins(Number(l.coins));
    } catch (e) {
      setError(errText(e));
    } finally {
      busy.current = false;
    }
  }, [game, initData, onCoins]);

  useEffect(() => {
    void refresh();
    const poll = setInterval(() => {
      if (document.visibilityState !== "hidden") void refresh();
    }, 1000);
    const tick = setInterval(() => force((n) => n + 1), 250);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [refresh]);

  return { live, error, refresh, now: () => Date.now() + offset.current };
}

type Phase = "waiting" | "countdown" | "drawing" | "result";

function phaseOf(live: ArenaLive, now: number): Phase {
  const r = live.round;
  if (r.settled) return "result";
  if (r.spinAt == null) return "waiting";
  return now < r.spinAt ? "countdown" : "drawing";
}

function Stat({ label, name, win, chance }: { label: string; name?: string | null; win?: number; chance?: number | null }) {
  return (
    <div className="min-w-0 rounded-2xl border border-white/10 bg-[#0b1026]/80 p-3">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
      {name ? (
        <>
          <p className="mt-1 truncate text-sm font-bold text-white">{name}</p>
          <p className="flex items-center gap-1 font-display text-base text-amber-200 tabular-nums">
            <BattleChip className="h-3.5 w-3.5" />
            {fmtCoins(win ?? 0)}
            {chance != null && <span className="ml-1 text-[10px] font-semibold text-slate-400">({pct(chance)})</span>}
          </p>
        </>
      ) : (
        <p className="mt-1 text-sm text-slate-500">No one yet</p>
      )}
    </div>
  );
}

function StakeInput({
  settings,
  value,
  onChange,
  coins,
}: {
  settings: BattleConfig["arena"]["pvp"];
  value: string;
  onChange: (v: string) => void;
  coins: number;
}) {
  const min = unitsToTon(settings.minBet);
  const chips = [min, 0.5, 1, 5].filter((v, i, a) => v >= min && a.indexOf(v) === i && (settings.maxBet <= 0 || v <= unitsToTon(settings.maxBet)));
  const step = (dir: 1 | -1) => {
    const n = Math.max(min, Math.round(((Number(value.replace(",", ".")) || 0) + dir * min) * 100) / 100);
    onChange(String(n));
  };
  return (
    <div>
      <div className="flex items-center gap-2">
        <button onClick={() => step(-1)} className="h-11 w-11 rounded-xl bg-white/10 text-xl font-bold" aria-label="Less">
          −
        </button>
        <label className="flex h-11 flex-1 items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3">
          <BattleChip className="h-5 w-5 shrink-0" />
          <input
            inputMode="decimal"
            value={value}
            onChange={(e) => onChange(e.target.value.replace(/[^0-9.,]/g, ""))}
            className="w-full bg-transparent font-display text-lg text-white outline-none tabular-nums"
            aria-label="Amount in TON"
          />
          <span className="text-xs font-bold text-slate-400">TON</span>
        </label>
        <button onClick={() => step(1)} className="h-11 w-11 rounded-xl bg-white/10 text-xl font-bold" aria-label="More">
          +
        </button>
      </div>
      <div className="mt-2 flex gap-1.5">
        {chips.map((c) => (
          <button key={c} onClick={() => onChange(String(c))} className="flex-1 rounded-lg bg-white/[0.06] py-1.5 text-xs font-bold text-slate-200">
            {c}
          </button>
        ))}
        <button onClick={() => onChange(String(unitsToTon(Math.min(coins, settings.maxBet > 0 ? settings.maxBet : coins))))} className="flex-1 rounded-lg bg-white/[0.06] py-1.5 text-xs font-bold text-slate-200">
          Max
        </button>
      </div>
    </div>
  );
}

function FairInfo({ live }: { live: ArenaLive }) {
  const r = live.round;
  return (
    <details className="mt-3 rounded-2xl border border-white/10 bg-[#0b1026]/70 p-3 text-[11px] text-slate-400">
      <summary className="cursor-pointer font-bold text-slate-300">🛡️ Provably fair · Round #{r.id}</summary>
      <p className="mt-2 break-all">Hash (shown before anyone joins): {r.hash}</p>
      {r.seed ? (
        <>
          <p className="mt-1 break-all">Seed: {r.seed}</p>
          <p className="mt-1">Ticket: {r.ticket?.toFixed(8)}</p>
        </>
      ) : (
        <p className="mt-1">The seed is shown when the round ends.</p>
      )}
      <p className="mt-2">
        Check it: SHA-256(seed) must equal the hash. Ticket = first 13 hex digits of HMAC-SHA256(key = seed, message "tapstar-battle") ÷ 16¹³.
        {r.game === "pvp" ? " Players are lined up in the order they joined; the one covering ticket × pool wins." : " Ice wins when the ticket is below Ice's share of the pool, otherwise Fire."}
      </p>
    </details>
  );
}

/* ---------------- PvP Battle ---------------- */

const CARD_W = 84;
const CARD_GAP = 8;
const STRIP = 60;
const WIN_AT = 52;

function colorOf(i: number) {
  return ["#ff2d55", "#5b7cff", "#22c55e", "#f59e0b", "#a855f7", "#06b6d4", "#ef4444", "#84cc16"][i % 8]!;
}

/** A strip of cards where each player appears about as often as their share; the winner sits under the pointer. */
function buildStrip(entries: ArenaEntry[], pool: number, winner: number | null, seed: number): ArenaEntry[] {
  if (!entries.length) return [];
  let x = seed || 1;
  const rnd = () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
  const pick = () => {
    let t = rnd() * pool;
    for (const e of entries) {
      t -= e.stake;
      if (t < 0) return e;
    }
    return entries[entries.length - 1]!;
  };
  const out = Array.from({ length: STRIP }, pick);
  const w = entries.find((e) => e.id === winner);
  if (w) out[WIN_AT] = w;
  return out;
}

export function PvpBattle({ config, initData, coins, onCoins, onBuy }: { config: BattleConfig; initData: string; coins: number; onCoins: (c: number) => void; onBuy: () => void }) {
  const s = config.arena.pvp;
  const { live, error, refresh, now } = useArena("pvp", initData, onCoins);
  const [amount, setAmount] = useState(() => String(unitsToTon(s.minBet)));
  const [sending, setSending] = useState(false);
  const stripRef = useRef<HTMLDivElement>(null);
  const spun = useRef<number>(0);
  const [wide, setWide] = useState(320);

  useEffect(() => {
    const el = stripRef.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(() => setWide(el.clientWidth));
    ro.observe(el);
    setWide(el.clientWidth);
    return () => ro.disconnect();
  }, [live?.round.id]);

  const t = now();
  const phase = live ? phaseOf(live, t) : "waiting";
  const r = live?.round;
  const entries = live?.entries ?? [];
  const pool = Number(r?.pool ?? 0);
  const mine = entries.find((e) => e.mine);
  const strip = useMemo(
    () => (r && r.settled && !r.void ? buildStrip(entries, pool, r.winnerEntry, r.id) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [r?.id, r?.settled],
  );
  const animMs = s.animSeconds * 1000;
  const spinStart = r?.spinAt ?? 0;
  const animating = phase === "result" && !r?.void && t < spinStart + animMs + 400;
  const target = WIN_AT * (CARD_W + CARD_GAP) + CARD_W / 2 - wide / 2;

  // Start the spin once the server settles the round; a phone that opens later sees where it stopped.
  useEffect(() => {
    if (!r || !r.settled || r.void || !stripRef.current) return;
    if (spun.current === r.id) return;
    spun.current = r.id;
    const el = stripRef.current;
    const left = Math.max(0, spinStart + animMs - now());
    const jitter = ((r.id * 37) % 50) - 25;
    el.style.transition = "none";
    el.style.transform = left > 300 ? "translateX(0px)" : `translateX(${-(target + jitter)}px)`;
    if (left > 300) {
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          el.style.transition = `transform ${left}ms cubic-bezier(0.12, 0.8, 0.18, 1)`;
          el.style.transform = `translateX(${-(target + jitter)}px)`;
        }),
      );
    }
    if (left > 0 && mine) {
      const won = (entries.find((e) => e.mine)?.win ?? 0) > 0;
      setTimeout(() => {
        if (won) toast.success(`You won ${fmtCoins(entries.find((e) => e.mine)!.win)} TON! 🎉`);
      }, left);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r?.id, r?.settled, strip.length]);

  const join = async () => {
    if (!r) return;
    const stake = tonToUnits(amount);
    if (stake < s.minBet) return toast.error(`The smallest amount is ${fmtCoins(s.minBet)} TON.`);
    if (stake > coins) {
      toast.error("Not enough TON. Top up in the Wallet.");
      return onBuy();
    }
    setSending(true);
    try {
      const out = await battleJoinFn({ data: { initData, game: "pvp", round: r.id, side: "pvp", stake } });
      onCoins(out.coins);
      toast.success(out.first ? "You joined the battle!" : "Added to your stake.");
      await refresh();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setSending(false);
    }
  };

  const leave = async () => {
    if (!r) return;
    setSending(true);
    try {
      const out = await battleLeaveFn({ data: { initData, round: r.id } });
      onCoins(out.coins);
      toast.success("You left. Your stake is back in your balance.");
      await refresh();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setSending(false);
    }
  };

  if (!s.enabled) return <Closed name="PvP Battle" />;
  if (!live) return <Loading error={error} onRetry={refresh} />;

  const secs = r?.spinAt ? Math.max(0, Math.ceil((r.spinAt - t) / 1000)) : 0;
  const open = phase === "waiting" || (phase === "countdown" && secs > 1);
  const winner = entries.find((e) => e.id === r?.winnerEntry);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Last winner" name={live.last?.name} win={live.last?.win} chance={live.last?.chance} />
        <Stat label="Top of the day" name={live.topToday?.name} win={live.topToday?.win} chance={live.topToday?.chance} />
      </div>

      <section className="lp-sky relative overflow-hidden rounded-[28px] border border-white/10 p-4">
        <div className="flex items-center justify-between">
          <span
            className={`rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider ${
              phase === "waiting" ? "bg-white/10 text-slate-300" : phase === "countdown" ? "bg-amber-400/20 text-amber-200" : "bg-rose-500/25 text-rose-200"
            }`}
          >
            {phase === "waiting" ? "Waiting" : phase === "countdown" ? `Starts in ${secs}s` : animating || phase === "drawing" ? "● Live" : r?.void ? "Refunded" : "Winner"}
          </span>
          <span className="text-[11px] font-bold text-slate-400">Round #{r?.id}</span>
        </div>
        <p className="mt-3 text-center text-[11px] font-bold uppercase tracking-[0.25em] text-slate-400">Total pool</p>
        <p className="flex items-center justify-center gap-2 font-display text-4xl text-white tabular-nums">
          <BattleChip className="h-8 w-8" />
          {fmtCoins(pool)}
        </p>

        <div className="relative mt-4 h-[104px] overflow-hidden rounded-2xl bg-black/30">
          <div className="absolute left-1/2 top-0 z-10 h-full w-0.5 -translate-x-1/2 bg-amber-300 shadow-[0_0_12px_#fcd34d]" />
          <div className="absolute left-1/2 top-0 z-10 -translate-x-1/2 border-x-8 border-t-8 border-x-transparent border-t-amber-300" />
          {strip.length > 0 ? (
            <div ref={stripRef} className="absolute left-0 top-2 flex" style={{ gap: CARD_GAP }}>
              {strip.map((e, i) => (
                <PlayerCard key={i} e={e} index={entries.findIndex((x) => x.id === e.id)} win={!animating && i === WIN_AT} />
              ))}
            </div>
          ) : (
            <div ref={stripRef} className="flex h-full items-center justify-center gap-2 px-3">
              {phase === "drawing" ? (
                <p className="font-display text-lg text-rose-200">Drawing the winner…</p>
              ) : entries.length ? (
                entries.slice(0, 4).map((e, i) => <PlayerCard key={e.id} e={e} index={i} />)
              ) : (
                <p className="text-sm text-slate-400">Be the first to join this round.</p>
              )}
            </div>
          )}
        </div>

        {phase === "result" && !animating && (
          <p className="mt-3 text-center font-display text-lg text-amber-200">
            {r?.void ? "Not enough players. Stakes were returned." : `🏆 ${winner?.name ?? r?.winnerName} won ${fmtCoins(r?.payout ?? 0)} TON`}
          </p>
        )}
        {phase === "waiting" && entries.length === 1 && <p className="mt-3 text-center text-xs text-slate-400">The countdown starts when a second player joins.</p>}
      </section>

      <section className="rounded-[24px] border border-white/10 bg-[#0b1026]/80 p-4">
        <StakeInput settings={s} value={amount} onChange={setAmount} coins={coins} />
        <button
          disabled={sending || !open}
          onClick={join}
          className="mt-3 w-full rounded-2xl bg-gradient-to-b from-[#ff4d6a] to-[#c3132f] py-3.5 font-display text-lg text-white shadow-[0_10px_30px_rgba(255,45,85,0.35)] disabled:opacity-50"
        >
          {sending ? "…" : !open ? "Next round soon" : mine ? "⚔️ Add to my stake" : "⚔️ Join the Battle"}
        </button>
        {mine && phase === "waiting" && (
          <button disabled={sending} onClick={leave} className="mt-2 w-full rounded-xl bg-white/5 py-2 text-xs font-bold text-slate-300">
            Leave and get {fmtCoins(mine.stake)} TON back
          </button>
        )}
        <p className="mt-2 text-center text-[11px] text-slate-400">
          Your chance = your share of the pool. The winner takes the pool{s.feePct > 0 ? `, minus a ${s.feePct}% fee on the winnings` : ""}.
        </p>
      </section>

      <section className="rounded-[24px] border border-white/10 bg-[#0b1026]/80 p-4">
        <p className="mb-2 font-display text-base text-white">Players · {entries.length}</p>
        {entries.length === 0 && <p className="text-sm text-slate-500">Nobody has joined yet.</p>}
        <div className="space-y-1.5">
          {[...entries]
            .sort((a, b) => b.stake - a.stake)
            .map((e) => (
              <div key={e.id} className={`flex items-center gap-2 rounded-xl px-2.5 py-2 ${e.mine ? "bg-rose-500/15 ring-1 ring-rose-400/40" : "bg-white/[0.03]"}`}>
                <span className="h-7 w-7 shrink-0 rounded-full text-center text-sm font-bold leading-7" style={{ background: colorOf(entries.indexOf(e)) }}>
                  {e.bot ? "🤖" : e.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                  {e.mine ? "You" : e.name}
                  {e.bot && <span className="ml-1.5 rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-extrabold text-slate-300">BOT</span>}
                </span>
                <span className="text-xs font-bold text-slate-300 tabular-nums">{pct(chanceOf(e.stake, pool))}</span>
                <span className="w-20 text-right font-display text-sm text-amber-200 tabular-nums">{fmtCoins(r?.settled && e.win > 0 ? e.win : e.stake)}</span>
              </div>
            ))}
        </div>
      </section>

      <History live={live} />
      <FairInfo live={live} />
      <MyRounds initData={initData} game="pvp" roundId={r?.id ?? 0} />
    </div>
  );
}

function PlayerCard({ e, index, win }: { e: ArenaEntry; index: number; win?: boolean }) {
  return (
    <div
      className={`flex shrink-0 flex-col items-center justify-center rounded-xl border px-1 text-center ${win ? "border-amber-300 bg-amber-400/20" : "border-white/10 bg-[#131a3d]"}`}
      style={{ width: CARD_W, height: 88 }}
    >
      <span className="h-9 w-9 rounded-full text-center text-base font-bold leading-9" style={{ background: colorOf(Math.max(0, index)) }}>
        {e.bot ? "🤖" : e.name.slice(0, 1).toUpperCase()}
      </span>
      <span className="mt-1 w-full truncate text-[11px] font-semibold">{e.mine ? "You" : e.name}</span>
      <span className="text-[10px] text-amber-200 tabular-nums">{fmtCoins(e.stake)}</span>
    </div>
  );
}

/* ---------------- Ice vs Fire ---------------- */

export function IceFire({ config, initData, coins, onCoins, onBuy }: { config: BattleConfig; initData: string; coins: number; onCoins: (c: number) => void; onBuy: () => void }) {
  const s = config.arena.icefire;
  const { live, error, refresh, now } = useArena("icefire", initData, onCoins);
  const [amount, setAmount] = useState(() => String(unitsToTon(s.minBet)));
  const [sending, setSending] = useState<"" | "ice" | "fire">("");
  const ball = useRef<HTMLDivElement>(null);
  const shown = useRef(0);

  const t = now();
  const phase = live ? phaseOf(live, t) : "waiting";
  const r = live?.round;
  const entries = live?.entries ?? [];
  const ice = Number(r?.ice ?? 0);
  const fire = Number(r?.fire ?? 0);
  const pool = ice + fire;
  const iceShare = pool > 0 ? ice / pool : 0.5;
  const mine = entries.find((e) => e.mine);
  const animMs = s.animSeconds * 1000;
  const animating = phase === "result" && !r?.void && t < (r?.spinAt ?? 0) + animMs + 300;

  // The ball bounces over the border and stops where the ticket says.
  useEffect(() => {
    if (!r || !r.settled || r.void || r.ticket == null || !ball.current || shown.current === r.id) return;
    shown.current = r.id;
    const el = ball.current;
    const end = Math.min(0.97, Math.max(0.03, r.ticket));
    const start = r.spinAt ?? now();
    let raf = 0;
    const frame = () => {
      const p = Math.min(1, (now() - start) / animMs);
      const damp = 1 - p;
      const x = end + Math.sin(p * Math.PI * 7) * 0.42 * damp * damp;
      const y = Math.abs(Math.sin(p * Math.PI * 9)) * 48 * damp;
      el.style.left = `${Math.min(97, Math.max(3, x * 100))}%`;
      el.style.bottom = `${10 + y}px`;
      if (p < 1) raf = requestAnimationFrame(frame);
      else {
        const my = entries.find((e) => e.mine);
        if (my && my.win > 0 && now() - start < animMs + 1500) toast.success(`${r.winnerSide === "ice" ? "Ice" : "Fire"} wins! You got ${fmtCoins(my.win)} TON 🎉`);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r?.id, r?.settled]);

  const join = async (side: "ice" | "fire") => {
    if (!r) return;
    const stake = tonToUnits(amount);
    if (stake < s.minBet) return toast.error(`The smallest amount is ${fmtCoins(s.minBet)} TON.`);
    if (stake > coins) {
      toast.error("Not enough TON. Top up in the Wallet.");
      return onBuy();
    }
    setSending(side);
    try {
      const out = await battleJoinFn({ data: { initData, game: "icefire", round: r.id, side, stake } });
      onCoins(out.coins);
      toast.success(`You joined ${side === "ice" ? "Ice ❄️" : "Fire 🔥"}`);
      await refresh();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setSending("");
    }
  };

  if (!s.enabled) return <Closed name="Ice vs Fire" />;
  if (!live) return <Loading error={error} onRetry={refresh} />;

  const secs = r?.spinAt ? Math.max(0, Math.ceil((r.spinAt - t) / 1000)) : 0;
  const open = phase === "waiting" || (phase === "countdown" && secs > 1);
  const iceX = sideMultiplier(ice, fire, s.feePct);
  const fireX = sideMultiplier(fire, ice, s.feePct);
  const winners = entries.filter((e) => r?.settled && e.side === r.winnerSide).sort((a, b) => b.win - a.win);

  return (
    <div className="space-y-3">
      <section className="relative overflow-hidden rounded-[28px] border border-white/10 bg-[#0b1026] p-4">
        <div className="flex items-center justify-between">
          <span className={`rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider ${phase === "countdown" ? "bg-amber-400/20 text-amber-200" : phase === "waiting" ? "bg-white/10 text-slate-300" : "bg-rose-500/25 text-rose-200"}`}>
            {phase === "waiting" ? "Waiting" : phase === "countdown" ? `Starts in ${secs}s` : animating || phase === "drawing" ? "● Live" : r?.void ? "Refunded" : `${r?.winnerSide === "ice" ? "Ice" : "Fire"} wins!`}
          </span>
          <span className="text-[11px] font-bold text-slate-400">Round #{r?.id}</span>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <SideCard side="ice" total={ice} share={pool ? ice / pool : 0} mult={iceX} mine={mine?.side === "ice" ? mine.stake : 0} />
          <SideCard side="fire" total={fire} share={pool ? fire / pool : 0} mult={fireX} mine={mine?.side === "fire" ? mine.stake : 0} />
        </div>

        <div className="relative mt-3 h-28 overflow-hidden rounded-2xl">
          <div className="absolute inset-y-0 left-0 bg-gradient-to-br from-sky-300/70 to-sky-700/80 transition-all duration-700" style={{ width: `${iceShare * 100}%` }} />
          <div className="absolute inset-y-0 right-0 bg-gradient-to-bl from-orange-400/80 to-red-700/80 transition-all duration-700" style={{ width: `${(1 - iceShare) * 100}%` }} />
          <div className="absolute inset-y-0 w-1 -translate-x-1/2 bg-white/80 shadow-[0_0_14px_white] transition-all duration-700" style={{ left: `${iceShare * 100}%` }} />
          <span className="absolute left-3 top-2 text-2xl">❄️</span>
          <span className="absolute right-3 top-2 text-2xl">🔥</span>
          <div
            ref={ball}
            className="absolute h-7 w-7 -translate-x-1/2 rounded-full bg-white shadow-[0_0_18px_rgba(255,255,255,0.9)]"
            style={{ left: r?.settled && r.ticket != null && !animating ? `${Math.min(97, Math.max(3, r.ticket * 100))}%` : "50%", bottom: 10, opacity: phase === "waiting" && !pool ? 0.4 : 1 }}
          />
          {phase === "countdown" && <p className="absolute inset-0 flex items-center justify-center font-display text-5xl text-white drop-shadow-lg">{secs}</p>}
        </div>
        <p className="mt-2 text-center text-[11px] text-slate-400">
          Win chance = each side's share of the pool. The winning side shares the losing side's pool{s.feePct > 0 ? ` (minus a ${s.feePct}% fee)` : ""}.
        </p>
      </section>

      <section className="rounded-[24px] border border-white/10 bg-[#0b1026]/80 p-4">
        <StakeInput settings={s} value={amount} onChange={setAmount} coins={coins} />
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            disabled={!!sending || !open || mine?.side === "fire"}
            onClick={() => join("ice")}
            className="rounded-2xl bg-gradient-to-b from-sky-400 to-sky-700 py-3.5 font-display text-base text-white shadow-[0_10px_24px_rgba(56,189,248,0.3)] disabled:opacity-40"
          >
            {sending === "ice" ? "…" : "❄️ Join Ice"}
          </button>
          <button
            disabled={!!sending || !open || mine?.side === "ice"}
            onClick={() => join("fire")}
            className="rounded-2xl bg-gradient-to-b from-orange-400 to-red-600 py-3.5 font-display text-base text-white shadow-[0_10px_24px_rgba(249,115,22,0.3)] disabled:opacity-40"
          >
            {sending === "fire" ? "…" : "🔥 Join Fire"}
          </button>
        </div>
        {!open && <p className="mt-2 text-center text-xs text-slate-400">This round is closed. The next one starts in a moment.</p>}
        {mine && open && <p className="mt-2 text-center text-xs text-slate-400">You're on {mine.side === "ice" ? "Ice" : "Fire"} with {fmtCoins(mine.stake)} TON. You can add more to the same side.</p>}
      </section>

      {r?.settled && !animating && !r.void && winners.length > 0 && (
        <section className="rounded-[24px] border border-amber-300/30 bg-amber-400/10 p-4">
          <p className="mb-2 font-display text-base text-amber-100">{r.winnerSide === "ice" ? "❄️ Ice wins!" : "🔥 Fire wins!"}</p>
          <div className="space-y-1">
            {winners.map((e) => (
              <div key={e.id} className="flex justify-between text-sm">
                <span className="truncate">
                  {e.mine ? "You" : e.name}
                  {e.bot && <span className="ml-1.5 rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-extrabold">BOT</span>}
                </span>
                <span className="font-display text-amber-200 tabular-nums">+{fmtCoins(e.win)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="grid grid-cols-2 gap-2">
        {(["ice", "fire"] as const).map((side) => (
          <div key={side} className="rounded-[20px] border border-white/10 bg-[#0b1026]/80 p-3">
            <p className={`mb-1.5 text-xs font-extrabold uppercase ${side === "ice" ? "text-sky-300" : "text-orange-300"}`}>{side === "ice" ? "❄️ Ice" : "🔥 Fire"} players</p>
            {entries.filter((e) => e.side === side).length === 0 && <p className="text-xs text-slate-500">No one yet</p>}
            {entries
              .filter((e) => e.side === side)
              .sort((a, b) => b.stake - a.stake)
              .map((e) => (
                <div key={e.id} className={`flex justify-between gap-1 rounded-lg px-1.5 py-1 text-xs ${e.mine ? "bg-white/10" : ""}`}>
                  <span className="truncate">
                    {e.mine ? "You" : e.name}
                    {e.bot && <span className="ml-1 rounded bg-white/10 px-1 text-[8px] font-extrabold">BOT</span>}
                  </span>
                  <span className="tabular-nums text-slate-200">{fmtCoins(e.stake)}</span>
                </div>
              ))}
          </div>
        ))}
      </section>

      <History live={live} />
      <FairInfo live={live} />
      <MyRounds initData={initData} game="icefire" roundId={r?.id ?? 0} />
    </div>
  );
}

function SideCard({ side, total, share, mult, mine }: { side: "ice" | "fire"; total: number; share: number; mult: number; mine: number }) {
  const ice = side === "ice";
  return (
    <div className={`rounded-2xl border p-3 ${ice ? "border-sky-300/40 bg-sky-500/10" : "border-orange-300/40 bg-orange-500/10"}`}>
      <p className={`text-xs font-extrabold uppercase ${ice ? "text-sky-200" : "text-orange-200"}`}>{ice ? "❄️ Ice" : "🔥 Fire"}</p>
      <p className="mt-1 flex items-center gap-1 font-display text-xl text-white tabular-nums">
        <BattleChip className="h-4 w-4" />
        {fmtCoins(total)}
      </p>
      <div className="mt-1 flex justify-between text-[11px] font-bold">
        <span className="text-slate-300">{pct(share)}</span>
        <span className={ice ? "text-sky-200" : "text-orange-200"}>{mult > 0 ? `x${mult.toFixed(2)}` : "x—"}</span>
      </div>
      {mine > 0 && <p className="mt-1 text-[10px] text-slate-300">You: {fmtCoins(mine)}</p>}
    </div>
  );
}

/* ---------------- Shared bits ---------------- */

function History({ live }: { live: ArenaLive }) {
  if (!live.history.length) return null;
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-1">
      {live.history.map((h) => (
        <span
          key={h.id}
          className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
            h.side === "ice" ? "bg-sky-500/20 text-sky-200" : h.side === "fire" ? "bg-orange-500/20 text-orange-200" : "bg-white/10 text-slate-200"
          }`}
        >
          {h.side === "ice" ? "❄️" : h.side === "fire" ? "🔥" : `🏆 ${h.name ?? ""}`} {fmtCoins(h.pool)}
        </span>
      ))}
    </div>
  );
}

function MyRounds({ initData, game, roundId }: { initData: string; game: ArenaGame; roundId: number }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Awaited<ReturnType<typeof battleMyRoundsFn>> | null>(null);
  useEffect(() => {
    if (!open) return;
    battleMyRoundsFn({ data: { initData } })
      .then(setRows)
      .catch(() => setRows([]));
  }, [open, initData, roundId]);
  const list = (rows ?? []).filter((x) => x.game === game);
  return (
    <details className="rounded-2xl border border-white/10 bg-[#0b1026]/70 p-3 text-sm" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer text-xs font-bold text-slate-300">📜 My rounds</summary>
      {rows == null ? (
        <p className="mt-2 text-xs text-slate-500">Loading…</p>
      ) : list.length === 0 ? (
        <p className="mt-2 text-xs text-slate-500">You haven't played yet.</p>
      ) : (
        <div className="mt-2 space-y-1">
          {list.map((x) => (
            <div key={x.id} className="flex justify-between text-xs">
              <span className="text-slate-400">
                #{x.round} {x.side === "ice" ? "❄️" : x.side === "fire" ? "🔥" : "⚔️"} {fmtCoins(x.stake)}
              </span>
              <span className={!x.settled ? "text-slate-400" : x.void ? "text-slate-300" : (x.win ?? 0) > 0 ? "font-bold text-emerald-300" : "text-rose-300"}>
                {!x.settled ? "In play" : x.void ? "Refunded" : (x.win ?? 0) > 0 ? `+${fmtCoins(x.win ?? 0)}` : `−${fmtCoins(x.stake)}`}
              </span>
            </div>
          ))}
        </div>
      )}
    </details>
  );
}

function Closed({ name }: { name: string }) {
  return (
    <div className="mt-6 rounded-3xl border border-white/10 bg-[#0b1026]/80 p-6 text-center">
      <p className="text-5xl">⏸️</p>
      <p className="mt-2 font-display text-xl text-white">{name} is closed</p>
      <p className="text-sm text-slate-400">It will be back soon. Your balance is safe.</p>
    </div>
  );
}

function Loading({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="mt-6 rounded-3xl border border-white/10 bg-[#0b1026]/80 p-6 text-center">
      {error ? (
        <>
          <p className="font-bold">Couldn't load the game</p>
          <p className="mt-1 text-sm text-slate-400">{error}</p>
          <button className="mt-3 rounded-xl bg-white/10 px-4 py-2 text-sm font-bold" onClick={onRetry}>
            Try again
          </button>
        </>
      ) : (
        <p className="text-sm text-slate-400">Loading the arena…</p>
      )}
    </div>
  );
}
