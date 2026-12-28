import { useEffect, useRef, useState } from "react";
import { SCRATCH_SYMBOLS, WHEEL_SLICES, diceTierIndex, fmtCoins, type SpinChoice, type SpinConfig, type SpinResult } from "@/lib/spin";

export type PlayFn = (choice?: SpinChoice) => Promise<SpinResult | null>;

interface GameProps {
  config: SpinConfig;
  play: PlayFn;
  busy: boolean;
  onDone: (r: SpinResult) => void;
  left: number | null;
  /** Ads this play needs (0 when the admin turned "Ad before every play" off). */
  adsNeeded: number;
  /** Top Prize stake, or null in free mode. */
  stake?: number | null;
  /** How a prize shows: coins in free mode, a multiplier in Top Prize. */
  fmt?: (coins: number) => string;
}

const GOLD_BTN =
  "relative w-full overflow-hidden rounded-2xl bg-gradient-to-b from-yellow-300 via-amber-400 to-orange-500 px-6 py-4 font-display text-xl tracking-wide text-[#3b1600] shadow-[0_6px_0_#9a3412,0_0_30px_rgba(251,191,36,0.55)] transition active:translate-y-1 active:shadow-[0_2px_0_#9a3412] disabled:opacity-60 disabled:active:translate-y-0";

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
        <span className="spin-shine pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 skew-x-[-20deg] bg-white/40" />
        <span className="relative flex items-center justify-center gap-2">
          {busy ? (ads > 0 ? "Loading ad…" : "Playing…") : out ? "No plays left today" : text}
        </span>
      </button>
      {left !== null && <p className="text-center text-xs font-bold text-violet-200/80">{left} plays left today</p>}
    </div>
  );
}

/* ---------- Lucky Wheel ---------- */

const SLICE_COLORS = ["#7c3aed", "#db2777", "#2563eb", "#0d9488", "#9333ea", "#e11d48", "#4f46e5", "#f59e0b"];

function slicePath(i: number, r: number) {
  const a0 = ((i * 360) / WHEEL_SLICES) * (Math.PI / 180);
  const a1 = (((i + 1) * 360) / WHEEL_SLICES) * (Math.PI / 180);
  const p = (a: number) => `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`;
  return `M0 0 L${p(a0)} A${r} ${r} 0 0 1 ${p(a1)} Z`;
}

export function LuckyWheel({ config, play, busy, onDone, left, adsNeeded, stake = null, fmt = fmtCoins }: GameProps) {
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
        <div className="absolute inset-0 rounded-full bg-amber-400/30 blur-2xl" />
        <svg viewBox="-160 -160 320 320" className="relative h-full w-full drop-shadow-[0_10px_30px_rgba(0,0,0,0.6)]">
          <defs>
            <radialGradient id="rim" cx="50%" cy="50%" r="50%">
              <stop offset="85%" stopColor="#fde68a" />
              <stop offset="100%" stopColor="#b45309" />
            </radialGradient>
            <radialGradient id="hub" cx="40%" cy="35%" r="70%">
              <stop offset="0%" stopColor="#fff7d6" />
              <stop offset="60%" stopColor="#f59e0b" />
              <stop offset="100%" stopColor="#92400e" />
            </radialGradient>
          </defs>
          <circle r="156" fill="url(#rim)" />
          <circle r="142" fill="#1e0b45" />
          {Array.from({ length: 16 }).map((_, i) => {
            const a = (i * 22.5 * Math.PI) / 180;
            return (
              <circle
                key={i}
                cx={149 * Math.sin(a)}
                cy={-149 * Math.cos(a)}
                r="4.5"
                className={i % 2 ? "spin-bulb" : "spin-bulb spin-bulb-alt"}
                fill="#fffbe6"
              />
            );
          })}
          <g style={{ transform: `rotate(${rot}deg)`, transition: spinning ? "transform 5s cubic-bezier(0.15, 0.7, 0.1, 1)" : "none" }}>
            {config.wheel.map((p, i) => {
              const mid = (i + 0.5) * (360 / WHEEL_SLICES);
              const jackpot = p.coins === max;
              return (
                <g key={i}>
                  <path d={slicePath(i, 138)} fill={jackpot ? "#f59e0b" : SLICE_COLORS[i % SLICE_COLORS.length]} stroke="#fde68a" strokeWidth="2" />
                  <g transform={`rotate(${mid})`}>
                    <text y="-98" textAnchor="middle" fill={jackpot ? "#3b1600" : "#fff"} fontFamily="Lilita One, system-ui" fontSize={fmt(p.coins).length > 5 ? 17 : 21}>
                      {fmt(p.coins)}
                    </text>
                    <text y="-76" textAnchor="middle" fontSize="16">
                      {jackpot ? "👑" : "🪙"}
                    </text>
                  </g>
                </g>
              );
            })}
          </g>
          <circle r="30" fill="url(#hub)" stroke="#fde68a" strokeWidth="3" />
          <text y="7" textAnchor="middle" fontFamily="Lilita One, system-ui" fontSize="18" fill="#3b1600">
            SPIN
          </text>
          <path d="M-16 -168 L16 -168 L0 -128 Z" fill="#fde047" stroke="#7c2d12" strokeWidth="3" strokeLinejoin="round" />
        </svg>
      </div>
      <PlayButton label="Spin" ads={adsNeeded} stake={stake} busy={busy || spinning} onClick={go} left={left} />
    </div>
  );
}

/* ---------- Dice ---------- */

const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

function Die({ n, rolling }: { n: number; rolling: boolean }) {
  return (
    <div
      className={`grid h-24 w-24 grid-cols-3 grid-rows-3 gap-1 rounded-2xl border-2 border-white/70 bg-gradient-to-br from-white to-violet-100 p-3 shadow-[0_8px_0_#6d28d9,0_0_25px_rgba(167,139,250,0.6)] ${rolling ? "spin-dice-roll" : ""}`}
    >
      {Array.from({ length: 9 }).map((_, i) => (
        <span key={i} className={`m-auto h-4 w-4 rounded-full ${PIPS[n]?.includes(i) ? (n === 1 ? "bg-rose-600" : "bg-violet-900") : ""}`} />
      ))}
    </div>
  );
}

export function DiceRoll({ config, play, busy, onDone, left, adsNeeded, stake = null, fmt = fmtCoins }: GameProps) {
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
      <div className="relative flex h-56 items-center justify-center gap-6 rounded-3xl border border-violet-400/30 bg-[radial-gradient(circle_at_50%_40%,#3b1d7a,#160a35)] shadow-inner">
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
function DiceBoard({ config, last, fmt }: { config: SpinConfig; last: [number, number] | null; fmt: (coins: number) => string }) {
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
              hit === i ? "spin-pop bg-gradient-to-r from-amber-300 to-orange-500 text-[#3b1600]" : "bg-white/5 text-violet-100"
            }`}
          >
            <span className="font-bold">{t.min === t.max ? `Total ${t.min}` : `${t.min} – ${t.max}`}</span>
            <span className={`font-display ${hit === i ? "" : "text-amber-300"}`}>🪙 {fmt(t.coins)}</span>
          </div>
        ))}
      </div>
      {mult > 1 && (
        <p className={`mt-2 rounded-xl px-3 py-1.5 text-center text-xs font-bold ${doubles ? "spin-pop bg-pink-500 text-white" : "bg-pink-500/15 text-pink-100"}`}>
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

/* ---------- Scratch card ---------- */

function ScratchLayer({ onRevealed }: { onRevealed: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [gone, setGone] = useState(false);
  const done = useRef(false);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = c.clientHeight;
    c.width = w * dpr;
    c.height = h * dpr;
    const ctx = c.getContext("2d")!;
    ctx.scale(dpr, dpr);
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, "#d1d5db");
    g.addColorStop(0.5, "#f9fafb");
    g.addColorStop(1, "#9ca3af");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgba(107,114,128,0.35)";
    for (let i = 0; i < 70; i++) ctx.fillText("✦", Math.random() * w, Math.random() * h);
    ctx.fillStyle = "#4b5563";
    ctx.font = "22px 'Lilita One', system-ui";
    ctx.textAlign = "center";
    ctx.fillText("SCRATCH HERE", w / 2, h / 2 + 8);
  }, []);
  const reveal = () => {
    if (done.current) return;
    done.current = true;
    setGone(true);
    setTimeout(onRevealed, 450);
  };
  let moves = 0;
  const scratch = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.buttons !== 1 && e.pointerType === "mouse") return;
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    const rect = c.getBoundingClientRect();
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.arc(e.clientX - rect.left, e.clientY - rect.top, 24, 0, Math.PI * 2);
    ctx.fill();
    if (++moves % 12 === 0) {
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      let clear = 0;
      let total = 0;
      for (let i = 3; i < data.length; i += 64) {
        total++;
        if (data[i] === 0) clear++;
      }
      if (clear / total > 0.5) reveal();
    }
  };
  return (
    <>
      <canvas
        ref={ref}
        className={`absolute inset-0 h-full w-full touch-none rounded-2xl transition-opacity duration-500 ${gone ? "pointer-events-none opacity-0" : ""}`}
        onPointerDown={scratch}
        onPointerMove={scratch}
      />
      {!gone && (
        <button onClick={reveal} className="absolute -bottom-10 left-1/2 -translate-x-1/2 text-xs font-bold text-violet-200 underline">
          Reveal all
        </button>
      )}
    </>
  );
}

export function ScratchCard({ config, play, busy, onDone, left, adsNeeded, stake = null, fmt = fmtCoins }: GameProps) {
  const [card, setCard] = useState<Extract<SpinResult, { game: "scratch" }> | null>(null);
  const [revealed, setRevealed] = useState(false);
  const go = async () => {
    const r = await play();
    if (!r || r.game !== "scratch") return;
    setRevealed(false);
    setCard(r);
  };
  const grid = card?.grid ?? Array.from({ length: 9 }, (_, i) => SCRATCH_SYMBOLS[i % SCRATCH_SYMBOLS.length]!);
  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-gradient-to-br from-amber-300 via-pink-500 to-violet-600 p-[3px] shadow-[0_0_30px_rgba(236,72,153,0.4)]">
        <div className="rounded-[22px] bg-[#1b0c3f] p-4 pb-12">
          <p className="mb-3 text-center font-display text-lg tracking-wide text-amber-300">MATCH 3 TO WIN</p>
          <div className="relative mx-auto aspect-square w-full max-w-[260px]">
            <div className="grid h-full grid-cols-3 gap-2">
              {grid.map((s, i) => (
                <div
                  key={i}
                  className={`flex items-center justify-center rounded-xl bg-violet-950/80 text-4xl ${revealed && card?.symbol === s ? "spin-pop ring-2 ring-amber-300" : ""}`}
                >
                  {card ? s : "❔"}
                </div>
              ))}
            </div>
            {card && !revealed && (
              <ScratchLayer
                key={card.grid.join("")}
                onRevealed={() => {
                  setRevealed(true);
                  onDone(card);
                }}
              />
            )}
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
      {(!card || revealed) && <PlayButton label={card ? "New card" : "Get card"} ads={adsNeeded} stake={stake} busy={busy} onClick={go} left={left} />}
    </div>
  );
}

/* ---------- Coin flip ---------- */

export function CoinFlip({ config, play, busy, onDone, left, adsNeeded, stake = null, fmt = fmtCoins }: GameProps) {
  const [pick, setPick] = useState<"heads" | "tails">("heads");
  const [rot, setRot] = useState(0);
  const [flipping, setFlipping] = useState(false);
  const go = async () => {
    const r = await play({ side: pick });
    if (!r || r.game !== "coin") return;
    setFlipping(true);
    setRot((cur) => {
      const base = cur - (cur % 360) + 360 * 6;
      return base + (r.side === "tails" ? 180 : 0);
    });
    setTimeout(() => {
      setFlipping(false);
      onDone(r);
    }, 2300);
  };
  const face = "absolute inset-0 flex flex-col items-center justify-center rounded-full border-[6px] border-amber-200 [backface-visibility:hidden]";
  return (
    <div className="space-y-5">
      <div className="flex h-56 items-center justify-center [perspective:800px]">
        <div
          className="relative h-40 w-40"
          style={{ transformStyle: "preserve-3d", transform: `rotateY(${rot}deg)`, transition: flipping ? "transform 2.2s cubic-bezier(0.2, 0.8, 0.2, 1)" : "none" }}
        >
          <div className={`${face} bg-gradient-to-br from-yellow-200 via-amber-400 to-orange-600 shadow-[0_0_40px_rgba(251,191,36,0.6)]`}>
            <span className="text-5xl">👑</span>
            <span className="font-display text-lg text-[#3b1600]">HEADS</span>
          </div>
          <div className={`${face} bg-gradient-to-br from-amber-200 via-yellow-500 to-amber-700 [transform:rotateY(180deg)]`}>
            <span className="text-5xl">⭐</span>
            <span className="font-display text-lg text-[#3b1600]">TAILS</span>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {(["heads", "tails"] as const).map((s) => (
          <button
            key={s}
            disabled={busy || flipping}
            onClick={() => setPick(s)}
            className={`rounded-2xl border-2 py-3 font-display text-lg tracking-wide transition ${
              pick === s ? "border-amber-300 bg-amber-400/20 text-amber-200 shadow-[0_0_20px_rgba(251,191,36,0.35)]" : "border-white/10 bg-white/5 text-violet-100"
            }`}
          >
            {s === "heads" ? "👑 Heads" : "⭐ Tails"}
          </button>
        ))}
      </div>
      <p className="text-center text-sm text-violet-100/80">
        Right guess: <b className="text-amber-300">{fmt(config.coin.winCoins)}{stake === null ? " coins" : ""}</b>
        {config.coin.loseCoins > 0 && <> · Wrong guess: {fmt(config.coin.loseCoins)}{stake === null ? " coins" : ""}</>}
      </p>
      <PlayButton label={`Flip ${pick}`} ads={adsNeeded} stake={stake} busy={busy || flipping} onClick={go} left={left} />
    </div>
  );
}

/* ---------- Mystery box ---------- */

export function MysteryBox({ config, play, busy, onDone, left, adsNeeded, stake = null, fmt = fmtCoins }: GameProps) {
  const [res, setRes] = useState<Extract<SpinResult, { game: "box" }> | null>(null);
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
  const colors = ["from-pink-500 to-rose-700", "from-violet-500 to-indigo-700", "from-cyan-400 to-blue-700"];
  return (
    <div className="space-y-5">
      <p className="text-center font-display text-lg tracking-wide text-amber-300">{opened ? "Here's what was inside!" : "Tap a box to open it"}</p>
      <div className="grid grid-cols-3 gap-3">
        {[0, 1, 2].map((i) => {
          const mine = res?.picked === i;
          return (
            <button
              key={i}
              onClick={() => (opened ? null : choose(i))}
              disabled={busy || shaking !== null || opened}
              className={`relative flex aspect-[3/4] flex-col items-center justify-center rounded-2xl bg-gradient-to-b ${colors[i]} border-2 ${
                opened && mine ? "border-amber-300 shadow-[0_0_30px_rgba(251,191,36,0.7)]" : "border-white/20"
              } ${shaking === i ? "spin-shake" : ""} ${opened && !mine ? "opacity-50" : ""}`}
            >
              {opened && res ? (
                <span className="spin-pop flex flex-col items-center">
                  <span className="text-3xl">🪙</span>
                  <span className="font-display text-xl text-white">{fmtCoins(res.boxes[i]!)}</span>
                  {mine && <span className="mt-1 rounded-full bg-amber-300 px-2 text-[10px] font-black text-[#3b1600]">YOURS</span>}
                </span>
              ) : (
                <>
                  <span className="text-5xl drop-shadow-lg">🎁</span>
                  <span className="mt-2 font-display text-white/90">?</span>
                </>
              )}
            </button>
          );
        })}
      </div>
      {busy && shaking !== null && <p className="text-center text-xs font-bold text-violet-200">{adsNeeded > 0 && stake === null ? "Loading ad…" : "Opening…"}</p>}
      {opened ? (
        <button
          className={GOLD_BTN}
          disabled={left !== null && left <= 0}
          onClick={() => {
            setOpened(false);
            setRes(null);
          }}
        >
          {left !== null && left <= 0 ? "No plays left today" : "🎁 Pick another box"}
        </button>
      ) : (
        <p className="text-center text-xs text-violet-200/80">
          {stake !== null
            ? `Each box uses ${fmtCoins(stake)} coins.`
            : adsNeeded > 1
              ? `Each box needs ${adsNeeded} short ads.`
              : adsNeeded === 1
                ? "Each box needs one short ad."
                : "Pick any box to open it."}
          {left !== null ? ` ${left} plays left today.` : ""}
        </p>
      )}
    </div>
  );
}
