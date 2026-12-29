import { useState } from "react";
import { SCRATCH_SYMBOLS, WHEEL_SLICES, diceTierIndex, fmtCoins, type CasinoChoice, type CasinoConfig, type CasinoResult } from "@/lib/casino";

export type PlayFn = (choice?: CasinoChoice) => Promise<CasinoResult | null>;

interface GameProps {
  config: CasinoConfig;
  play: PlayFn;
  busy: boolean;
  onDone: (r: CasinoResult) => void;
  left: number | null;
  /** Ads this play needs (0 when the admin turned "Ad before every play" off). */
  adsNeeded: number;
  /** Top Prize stake, or null in free mode. */
  stake?: number | null;
  /** How a prize shows: coins in free mode, a multiplier in Top Prize. */
  fmt?: (coins: number) => string;
}

const GOLD_BTN =
  "relative w-full overflow-hidden rounded-2xl bg-gradient-to-b from-yellow-300 via-amber-400 to-orange-500 px-6 py-4 font-display text-xl tracking-wide text-[#3b1600] shadow-[0_6px_0_#9a3412,0_0_30px_rgba(217,174,82,0.55)] transition active:translate-y-1 active:shadow-[0_2px_0_#9a3412] disabled:opacity-60 disabled:active:translate-y-0";

export function PlayButton({
  label,
  busy,
  disabled,
  onClick,
  left,
  ads,
  stake = null,
}: {
  label: string;
  busy: boolean;
  disabled?: boolean;
  onClick: () => void;
  left: number | null;
  ads: number;
  stake?: number | null;
}) {
  const out = left !== null && left <= 0;
  // "Watch ad" only shows when the admin asks for an ad before each play.
  const text =
    stake !== null
      ? `🏆 ${label} · ${fmtCoins(stake)}`
      : ads > 1
        ? `📺 Watch ${ads} ads & ${label}`
        : ads === 1
          ? `📺 Watch ad & ${label}`
          : `▶️ ${label}`;
  if (stake !== null) ads = 0;
  return (
    <div className="space-y-2">
      <button className={GOLD_BTN} disabled={busy || disabled || out} onClick={onClick}>
        <span className="casino-shine pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 skew-x-[-20deg] bg-white/40" />
        <span className="relative flex items-center justify-center gap-2">
          {busy ? (ads > 0 ? "Loading ad…" : "Playing…") : out ? "No plays left today" : text}
        </span>
      </button>
      {left !== null && <p className="text-center text-xs font-bold text-violet-200/80">{left} plays left today</p>}
    </div>
  );
}

/* ---------- Roulette ---------- */

function slicePath(i: number, r: number) {
  const a0 = ((i * 360) / WHEEL_SLICES) * (Math.PI / 180);
  const a1 = (((i + 1) * 360) / WHEEL_SLICES) * (Math.PI / 180);
  const p = (a: number) => `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`;
  return `M0 0 L${p(a0)} A${r} ${r} 0 0 1 ${p(a1)} Z`;
}

/** A roulette wheel: red and black pockets, the jackpot pocket in green. The server picks the pocket. */
export function Roulette({ config, play, busy, onDone, left, adsNeeded, stake = null, fmt = fmtCoins }: GameProps) {
  const [rot, setRot] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const max = Math.max(...config.wheel.map((p) => p.coins));
  const go = async () => {
    const r = await play();
    if (!r || r.game !== "wheel") return;
    const per = 360 / WHEEL_SLICES;
    const target = (360 - (r.slice * per + per / 2)) % 360;
    const jitter = (Math.random() - 0.5) * per * 0.6;
    setSpinning(true);
    setRot((cur) => cur + 360 * 6 + ((target - (cur % 360) + 360) % 360) + jitter);
    setTimeout(() => {
      setSpinning(false);
      onDone(r);
    }, 5200);
  };
  return (
    <div className="space-y-5">
      <div className="relative mx-auto aspect-square w-full max-w-[320px]">
        <div className="absolute inset-0 rounded-full bg-emerald-400/25 blur-2xl" />
        <svg viewBox="-160 -160 320 320" className="relative h-full w-full drop-shadow-[0_10px_30px_rgba(0,0,0,0.6)]">
          <defs>
            <radialGradient id="casino-rim" cx="50%" cy="50%" r="50%">
              <stop offset="85%" stopColor="#a16207" />
              <stop offset="100%" stopColor="#3f2a06" />
            </radialGradient>
            <radialGradient id="casino-hub" cx="40%" cy="35%" r="70%">
              <stop offset="0%" stopColor="#fff7d6" />
              <stop offset="60%" stopColor="#d4a017" />
              <stop offset="100%" stopColor="#5b3a05" />
            </radialGradient>
          </defs>
          <circle r="156" fill="url(#casino-rim)" />
          <circle r="142" fill="#0b2e1d" />
          {Array.from({ length: 16 }).map((_, i) => {
            const a = (i * 22.5 * Math.PI) / 180;
            return <circle key={i} cx={149 * Math.sin(a)} cy={-149 * Math.cos(a)} r="4" className={i % 2 ? "casino-bulb" : "casino-bulb casino-bulb-alt"} fill="#fffbe6" />;
          })}
          <g style={{ transform: `rotate(${rot}deg)`, transition: spinning ? "transform 5s cubic-bezier(0.15, 0.7, 0.1, 1)" : "none" }}>
            {config.wheel.map((p, i) => {
              const mid = (i + 0.5) * (360 / WHEEL_SLICES);
              const jackpot = p.coins === max;
              return (
                <g key={i}>
                  <path d={slicePath(i, 138)} fill={jackpot ? "#15803d" : i % 2 ? "#111111" : "#b91c1c"} stroke="#d4a017" strokeWidth="2" />
                  <g transform={`rotate(${mid})`}>
                    <text y="-98" textAnchor="middle" fill="#fff" fontFamily="Lilita One, system-ui" fontSize={fmt(p.coins).length > 5 ? 17 : 21}>
                      {fmt(p.coins)}
                    </text>
                    <text y="-76" textAnchor="middle" fontSize="16">
                      {jackpot ? "💰" : "🪙"}
                    </text>
                  </g>
                </g>
              );
            })}
            <circle r="62" fill="none" stroke="#d4a017" strokeWidth="2" />
          </g>
          <circle r="30" fill="url(#casino-hub)" stroke="#fde68a" strokeWidth="3" />
          <text y="6" textAnchor="middle" fontFamily="Lilita One, system-ui" fontSize="10" fill="#3b1600">
            ROULETTE
          </text>
          <circle cx="0" cy="-132" r="7" fill="#f8fafc" stroke="#94a3b8" strokeWidth="2" />
          <path d="M-14 -168 L14 -168 L0 -140 Z" fill="#fde047" stroke="#7c2d12" strokeWidth="3" strokeLinejoin="round" />
        </svg>
      </div>
      <PlayButton label="Spin roulette" ads={adsNeeded} stake={stake} busy={busy || spinning} onClick={go} left={left} />
    </div>
  );
}

/* ---------- Casino Dice (green felt table) ---------- */

const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

function Die({ n, rolling }: { n: number; rolling: boolean }) {
  return (
    <div
      className={`grid h-24 w-24 grid-cols-3 grid-rows-3 gap-1 rounded-2xl border-2 border-white/70 bg-gradient-to-br from-white to-violet-100 p-3 shadow-[0_8px_0_#0f4d3a,0_0_25px_rgba(217,174,82,0.45)] ${rolling ? "casino-dice-roll" : ""}`}
    >
      {Array.from({ length: 9 }).map((_, i) => (
        <span key={i} className={`m-auto h-4 w-4 rounded-full ${PIPS[n]?.includes(i) ? (n === 1 ? "bg-rose-600" : "bg-violet-900") : ""}`} />
      ))}
    </div>
  );
}

export function CasinoDice({ config, play, busy, onDone, left, adsNeeded, stake = null, fmt = fmtCoins }: GameProps) {
  const [faces, setFaces] = useState<[number, number]>([5, 6]);
  const [rolling, setRolling] = useState(false);
  const [last, setLast] = useState<[number, number] | null>(null);
  const go = async () => {
    const r = await play();
    if (!r || r.game !== "dice") return;
    setRolling(true);
    const t = setInterval(() => setFaces([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)]), 90);
    setTimeout(() => {
      clearInterval(t);
      setFaces(r.dice);
      setLast(r.dice);
      setRolling(false);
      onDone(r);
    }, 1500);
  };
  return (
    <div className="space-y-5">
      <div className="relative flex h-56 items-center justify-center gap-6 rounded-3xl border border-emerald-300/30 bg-[radial-gradient(circle_at_50%_40%,#0f6b3a,#052e1a)] shadow-inner">
        <div className="absolute inset-3 rounded-2xl border-2 border-dashed border-amber-300/20" />
        <Die n={faces[0]} rolling={rolling} />
        <Die n={faces[1]} rolling={rolling} />
      </div>
      <DiceBoard config={config} last={rolling ? null : last} fmt={fmt} />
      <PlayButton label="Roll" ads={adsNeeded} stake={stake} busy={busy || rolling} onClick={go} left={left} />
    </div>
  );
}

/** Prize board: what each dice total pays, so players know what they can win before rolling. */
function DiceBoard({ config, last, fmt }: { config: CasinoConfig; last: [number, number] | null; fmt: (coins: number) => string }) {
  const total = last ? last[0] + last[1] : 0;
  const hit = last ? diceTierIndex(config.dice.tiers, total) : -1;
  const doubles = !!last && last[0] === last[1];
  const mult = config.dice.doublesMultiplier;
  return (
    <div className="rounded-2xl border border-amber-300/30 bg-black/25 p-3">
      <p className="mb-2 text-center font-display text-sm tracking-wide text-amber-300">🏆 PRIZE BOARD · add both dice</p>
      <div className="grid grid-cols-2 gap-2">
        {config.dice.tiers.map((t, i) => (
          <div
            key={i}
            className={`flex items-center justify-between rounded-xl px-3 py-2 text-sm ${
              hit === i ? "casino-pop bg-gradient-to-r from-amber-300 to-orange-500 text-[#3b1600]" : "bg-white/5 text-violet-100"
            }`}
          >
            <span className="font-bold">{t.min === t.max ? `Total ${t.min}` : `${t.min} – ${t.max}`}</span>
            <span className={`font-display ${hit === i ? "" : "text-amber-300"}`}>🪙 {fmt(t.coins)}</span>
          </div>
        ))}
      </div>
      {mult > 1 && (
        <p className={`mt-2 rounded-xl px-3 py-1.5 text-center text-xs font-bold ${doubles ? "casino-pop bg-pink-500 text-white" : "bg-pink-500/15 text-pink-100"}`}>
          🎲🎲 Doubles (same number on both dice) pay ×{mult}
        </p>
      )}
      {last && (
        <p className="mt-2 text-center text-xs text-violet-100/80">
          You rolled {last[0]} + {last[1]} = <b className="text-amber-300">{total}</b>
          {doubles && mult > 1 ? ` · doubles ×${mult}` : ""}
        </p>
      )}
    </div>
  );
}

/* ---------- Slots ---------- */

/** Three reels. A win stops on three of the prize's symbol; a loss never lands three of a kind. */
export function Slots({ config, play, busy, onDone, left, adsNeeded, stake = null, fmt = fmtCoins }: GameProps) {
  const [reels, setReels] = useState<string[]>(["🍒", "🔔", "💎"]);
  const [rolling, setRolling] = useState<boolean[]>([false, false, false]);
  const [win, setWin] = useState<string | null>(null);
  const spinningAny = rolling.some(Boolean);
  const rnd = () => SCRATCH_SYMBOLS[Math.floor(Math.random() * SCRATCH_SYMBOLS.length)]!;
  const go = async () => {
    const r = await play();
    if (!r || r.game !== "scratch") return;
    setWin(null);
    const final = r.symbol ? [r.symbol, r.symbol, r.symbol] : r.grid.slice(0, 3);
    const stopped = [false, false, false];
    setRolling([true, true, true]);
    const t = setInterval(() => setReels((cur) => cur.map((s, i) => (stopped[i] ? s : rnd()))), 80);
    [900, 1500, 2100].forEach((ms, i) =>
      setTimeout(() => {
        stopped[i] = true;
        setReels((cur) => cur.map((s, j) => (j === i ? final[i]! : s)));
        setRolling((cur) => cur.map((v, j) => (j === i ? false : v)));
        if (i === 2) {
          clearInterval(t);
          setWin(r.symbol);
          onDone(r);
        }
      }, ms),
    );
  };
  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-gradient-to-b from-amber-300 via-yellow-500 to-amber-700 p-[4px] shadow-[0_0_30px_rgba(217,174,82,0.45)]">
        <div className="rounded-[22px] bg-[#2a0a0a] p-4">
          <p className="mb-3 text-center font-display text-lg tracking-wide text-amber-300">🎰 3 IN A ROW WINS</p>
          <div className="grid grid-cols-3 gap-2">
            {reels.map((s, i) => (
              <div
                key={i}
                className={`flex h-28 items-center justify-center rounded-xl border-2 border-amber-200/40 bg-gradient-to-b from-white via-slate-100 to-slate-300 text-5xl shadow-inner ${
                  rolling[i] ? "blur-[1px]" : ""
                } ${win && !spinningAny ? "casino-pop ring-4 ring-amber-300" : ""}`}
              >
                {s}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center text-xs text-violet-100/80">
        {config.scratch.map((p, i) =>
          p.coins > 0 ? (
            <div key={i} className="rounded-lg bg-white/5 py-1.5">
              {SCRATCH_SYMBOLS[i]}×3 = <b className="text-amber-300">{fmt(p.coins)}</b>
            </div>
          ) : null,
        )}
      </div>
      <PlayButton label="Spin reels" ads={adsNeeded} stake={stake} busy={busy || spinningAny} onClick={go} left={left} />
    </div>
  );
}

/* ---------- Hi-Lo ---------- */

const RANKS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const SUITS = ["♠", "♥", "♦", "♣"];

function PlayingCard({ rank, suit, hidden = false, glow = false }: { rank: number; suit: number; hidden?: boolean; glow?: boolean }) {
  const red = suit === 1 || suit === 2;
  if (hidden)
    return (
      <div className="flex h-36 w-24 items-center justify-center rounded-xl border-2 border-white/70 bg-[repeating-linear-gradient(45deg,#7f1d1d_0_8px,#991b1b_8px_16px)] text-4xl shadow-lg">
        ❔
      </div>
    );
  return (
    <div
      className={`casino-pop relative flex h-36 w-24 flex-col items-center justify-center rounded-xl border-2 bg-white shadow-lg ${glow ? "border-amber-300 shadow-[0_0_25px_rgba(217,174,82,0.7)]" : "border-white"} ${red ? "text-red-600" : "text-slate-900"}`}
    >
      <span className="absolute left-2 top-1 text-sm font-black">{RANKS[rank]}</span>
      <span className="text-5xl">{SUITS[suit]}</span>
      <span className="absolute bottom-1 right-2 rotate-180 text-sm font-black">{RANKS[rank]}</span>
    </div>
  );
}

const draw = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));

/** Guess if the next card is higher or lower. The server decides the win; the next card is drawn to match it. */
export function HiLo({ config, play, busy, onDone, left, adsNeeded, stake = null, fmt = fmtCoins }: GameProps) {
  const [card, setCard] = useState({ rank: 7, suit: 1 });
  const [next, setNext] = useState<{ rank: number; suit: number } | null>(null);
  const [pick, setPick] = useState<"heads" | "tails">("heads");
  const [dealing, setDealing] = useState(false);
  const [won, setWon] = useState<boolean | null>(null);
  const go = async () => {
    // The last drawn card becomes the new one to beat, unless it's an Ace or King (no room to guess).
    const from = next && next.rank >= 2 && next.rank <= 12 ? next : next ? { rank: draw(4, 10), suit: draw(0, 3) } : card;
    setCard(from);
    setNext(null);
    setWon(null);
    const r = await play({ side: pick });
    if (!r || r.game !== "coin") return;
    setDealing(true);
    const higher = r.won === (r.picked === "heads");
    const rank = higher ? (from.rank >= 13 ? 13 : draw(from.rank + 1, 13)) : from.rank <= 1 ? 1 : draw(1, from.rank - 1);
    setTimeout(() => {
      setNext({ rank, suit: draw(0, 3) });
      setWon(r.won);
      setDealing(false);
      onDone(r);
    }, 1200);
  };
  return (
    <div className="space-y-5">
      <div className="flex h-56 items-center justify-center gap-5 rounded-3xl border border-emerald-300/30 bg-[radial-gradient(circle_at_50%_40%,#0f6b3a,#052e1a)]">
        <PlayingCard rank={card.rank} suit={card.suit} />
        <span className="font-display text-2xl text-amber-300">→</span>
        {next ? <PlayingCard rank={next.rank} suit={next.suit} glow={!!won} /> : <PlayingCard rank={1} suit={0} hidden />}
      </div>
      {won !== null && (
        <p className={`casino-pop text-center font-display text-lg ${won ? "text-amber-300" : "text-violet-200/80"}`}>{won ? "🎉 Right guess!" : "Not this time"}</p>
      )}
      <div className="grid grid-cols-2 gap-3">
        {(["heads", "tails"] as const).map((s) => (
          <button
            key={s}
            disabled={busy || dealing}
            onClick={() => setPick(s)}
            className={`rounded-2xl border-2 py-3 font-display text-lg tracking-wide transition ${
              pick === s ? "border-amber-300 bg-amber-400/20 text-amber-200 shadow-[0_0_20px_rgba(217,174,82,0.35)]" : "border-white/10 bg-white/5 text-violet-100"
            }`}
          >
            {s === "heads" ? "🔼 Higher" : "🔽 Lower"}
          </button>
        ))}
      </div>
      <p className="text-center text-sm text-violet-100/80">
        Right guess: <b className="text-amber-300">{fmt(config.coin.winCoins)}{stake === null ? " coins" : ""}</b>
        {config.coin.loseCoins > 0 && <> · Wrong guess: {fmt(config.coin.loseCoins)}{stake === null ? " coins" : ""}</>}
      </p>
      <PlayButton label={pick === "heads" ? "Higher" : "Lower"} ads={adsNeeded} stake={stake} busy={busy || dealing} onClick={go} left={left} />
    </div>
  );
}

/* ---------- Card Pick ---------- */

/** Three face-down cards: pick one and see what all three were worth. */
export function CardPick({ config: _config, play, busy, onDone, left, adsNeeded, stake = null }: GameProps) {
  const [res, setRes] = useState<Extract<CasinoResult, { game: "box" }> | null>(null);
  const [shaking, setShaking] = useState<number | null>(null);
  const [opened, setOpened] = useState(false);
  const choose = async (i: number) => {
    if (busy || shaking !== null) return;
    if (left !== null && left <= 0) return;
    setRes(null);
    setOpened(false);
    setShaking(i);
    const r = await play({ box: i });
    if (!r || r.game !== "box") {
      setShaking(null);
      return;
    }
    setRes(r);
    setTimeout(() => {
      setShaking(null);
      setOpened(true);
      onDone(r);
    }, 1100);
  };
  const suits = ["♠️", "♥️", "♦️"];
  return (
    <div className="space-y-5">
      <p className="text-center font-display text-lg tracking-wide text-amber-300">{opened ? "Here's what each card was worth!" : "Tap a card to turn it over"}</p>
      <div className="grid grid-cols-3 gap-3 rounded-3xl border border-emerald-300/30 bg-[radial-gradient(circle_at_50%_40%,#0f6b3a,#052e1a)] p-4">
        {[0, 1, 2].map((i) => {
          const mine = res?.picked === i;
          return (
            <button
              key={i}
              onClick={() => (opened ? null : choose(i))}
              disabled={busy || shaking !== null || opened}
              className={`relative flex aspect-[2/3] flex-col items-center justify-center rounded-xl border-2 ${
                opened ? "bg-white" : "bg-[repeating-linear-gradient(45deg,#7f1d1d_0_8px,#991b1b_8px_16px)]"
              } ${opened && mine ? "border-amber-300 shadow-[0_0_30px_rgba(217,174,82,0.7)]" : "border-white/70"} ${shaking === i ? "casino-shake" : ""} ${opened && !mine ? "opacity-60" : ""}`}
            >
              {opened && res ? (
                <span className="casino-pop flex flex-col items-center">
                  <span className="text-3xl">{suits[i]}</span>
                  <span className="font-display text-lg text-slate-900">{fmtCoins(res.boxes[i]!)}</span>
                  {mine && <span className="mt-1 rounded-full bg-amber-300 px-2 text-[10px] font-black text-[#3b1600]">YOURS</span>}
                </span>
              ) : (
                <span className="font-display text-3xl text-white/90">?</span>
              )}
            </button>
          );
        })}
      </div>
      {busy && shaking !== null && <p className="text-center text-xs font-bold text-violet-200">{adsNeeded > 0 && stake === null ? "Loading ad…" : "Dealing…"}</p>}
      {opened ? (
        <button
          className={GOLD_BTN}
          disabled={left !== null && left <= 0}
          onClick={() => {
            setOpened(false);
            setRes(null);
          }}
        >
          {left !== null && left <= 0 ? "No plays left today" : "🃏 Deal again"}
        </button>
      ) : (
        <p className="text-center text-xs text-violet-200/80">
          {stake !== null
            ? `Each card uses ${fmtCoins(stake)} coins.`
            : adsNeeded > 1
              ? `Each card needs ${adsNeeded} short ads.`
              : adsNeeded === 1
                ? "Each card needs one short ad."
                : "Pick any card to turn it over."}
          {left !== null ? ` ${left} plays left today.` : ""}
        </p>
      )}
    </div>
  );
}
