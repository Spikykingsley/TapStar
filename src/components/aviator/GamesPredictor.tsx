// Predictor for Lucky Pilot's Games tab: what the next games of each game will bring.
// "Next" is the next game anyone plays, in the order the server will hand the results out.
import { useCallback, useEffect, useRef, useState } from "react";
import { getGamesPredictor } from "@/lib/aviator.functions";
import { CHICKEN_LEVELS, CHICKEN_LANES, KENO_NUMBERS, MINES_TILES, PLINKO_ROWS, TOWER_LEVELS, type ChickenLevel, type TowerLevel } from "@/lib/aviator";

type View = Awaited<ReturnType<typeof getGamesPredictor>>;
type Pred = View["next"][number];

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error:\s*/, "");
const fmtX = (m: number) => `${(Math.floor(m * 100) / 100).toFixed(2)}x`;
const tone = (m: number) =>
  m >= 10 ? "from-amber-300 to-orange-500 text-black" : m >= 2 ? "from-violet-500 to-fuchsia-600 text-white" : "from-sky-600 to-blue-800 text-white";
const label = (i: number) => (i === 0 ? "Next" : `+${i + 1}`);

export function GamesPredictor({ initData }: { initData: string }) {
  const [game, setGame] = useState("keno");
  const [count, setCount] = useState(5);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [mines, setMines] = useState(3);
  const [tower, setTower] = useState<TowerLevel>("medium");
  const gameRef = useRef(game);
  gameRef.current = game;
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (!initData || busy.current) return;
    busy.current = true;
    try {
      const v = await getGamesPredictor({ data: { initData, game, count } });
      if (v.game !== gameRef.current) return;
      setView(v);
      setError("");
    } catch (e) {
      setError(errText(e));
    } finally {
      busy.current = false;
    }
  }, [initData, game, count]);

  useEffect(() => {
    load();
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [load]);

  const info = view?.games.find((g) => g.id === view.game);

  return (
    <div className="space-y-4">
      <div className="flex gap-1.5 overflow-x-auto rounded-2xl border border-white/10 bg-white/5 p-1">
        {(view?.games ?? []).map((g) => (
          <button
            key={g.id}
            onClick={() => {
              if (g.id === game) return;
              setGame(g.id);
              setView((v) => (v ? { ...v, game: g.id, next: [] } : v));
            }}
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-bold ${
              game === g.id ? "bg-amber-300 text-black" : "text-white/70"
            } ${g.enabled ? "" : "opacity-50"}`}
          >
            <span>{g.emoji}</span>
            <span>{g.name}</span>
          </button>
        ))}
      </div>

      {!view && !error && <p className="text-center text-sm text-white/60">Loading…</p>}
      {error && <div className="rounded-2xl border border-red-400/40 bg-red-500/10 p-4 text-center text-sm">{error}</div>}

      {view && info && (
        <>
          <p className="text-center text-xs text-white/60">
            {info.emoji} {info.name} · Payback: <b className="text-white">{info.payoutPct}%</b>
            {!info.enabled && <span className="text-amber-300"> · turned off in Admin</span>}
          </p>
          {!view.ready && (
            <div className="rounded-2xl border border-amber-300/40 bg-amber-300/10 p-4 text-center text-sm">
              The games queue isn't set up yet. Run the Games Predictor SQL in Supabase, then this fills in.
            </div>
          )}

          {view.game === "mines" && (
            <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-sm">
              <span className="text-white/70">Mines on the board</span>
              <div className="flex items-center gap-2">
                <button className="h-8 w-8 rounded-full bg-white/10 font-bold" onClick={() => setMines((m) => Math.max(1, m - 1))}>−</button>
                <b className="w-6 text-center">{mines}</b>
                <button className="h-8 w-8 rounded-full bg-white/10 font-bold" onClick={() => setMines((m) => Math.min(24, m + 1))}>+</button>
              </div>
            </div>
          )}
          {view.game === "tower" && (
            <div className="flex gap-1 rounded-2xl border border-white/10 bg-white/5 p-1">
              {(Object.keys(TOWER_LEVELS) as TowerLevel[]).map((l) => (
                <button
                  key={l}
                  onClick={() => setTower(l)}
                  className={`flex-1 rounded-xl py-2 text-xs font-bold ${tower === l ? "bg-amber-300 text-black" : "text-white/70"}`}
                >
                  {TOWER_LEVELS[l].label}
                </button>
              ))}
            </div>
          )}

          <section className="rounded-3xl border border-white/10 bg-white/5 p-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-semibold text-white/70">Next {count} games</p>
              <div className="flex gap-1">
                {[5, 10].map((n) => (
                  <button
                    key={n}
                    onClick={() => setCount(n)}
                    className={`rounded-full px-3 py-1 text-xs font-bold ${count === n ? "bg-amber-300 text-black" : "bg-white/10"}`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <ol className="space-y-2">
              {view.next.map((p, i) => (
                <li key={`${view.game}-${i}`} className="rounded-2xl bg-white/5 p-3">
                  <Row p={p} i={i} mines={mines} tower={tower} />
                </li>
              ))}
              {view.ready && !view.next.length && <li className="text-center text-sm text-white/60">No games queued yet.</li>}
            </ol>
          </section>
          <p className="text-center text-[11px] text-white/50">
            "Next" is the next game anyone plays. Results follow the Payback % set for each game in Admin.
          </p>
        </>
      )}
    </div>
  );
}

function Row({ p, i, mines, tower }: { p: Pred; i: number; mines: number; tower: TowerLevel }) {
  const head = <span className="text-sm font-semibold text-white/60">{label(i)}</span>;
  if (p.keno) {
    return (
      <div className="space-y-2">
        {head}
        <div className="grid grid-cols-5 gap-1.5">
          {p.keno.map((n) => (
            <span key={n} className="rounded-lg bg-gradient-to-br from-emerald-400 to-teal-600 py-1.5 text-center text-sm font-black">
              {n + 1}
            </span>
          ))}
        </div>
        <p className="text-[11px] text-white/50">Drawn from 1–{KENO_NUMBERS}</p>
      </div>
    );
  }
  if (p.limbo !== undefined) {
    return (
      <div className={`-m-3 flex items-center justify-between rounded-2xl bg-gradient-to-r px-4 py-3 ${tone(p.limbo)}`}>
        <span className="text-sm font-semibold opacity-80">{label(i)}</span>
        <span className="font-display text-2xl font-black">{fmtX(p.limbo)}</span>
      </div>
    );
  }
  if (p.plinko) {
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          {head}
          <span className="text-sm font-bold">Slot {p.plinko.slot + 1} of {PLINKO_ROWS + 1}</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5 text-center text-xs">
          {(["low", "medium", "high"] as const).map((r) => (
            <span key={r} className={`rounded-lg bg-gradient-to-r py-1.5 font-bold ${tone(p.plinko!.mult[r])}`}>
              {r === "low" ? "Low" : r === "medium" ? "Medium" : "High"} {fmtX(p.plinko!.mult[r])}
            </span>
          ))}
        </div>
      </div>
    );
  }
  if (p.balloon) {
    return (
      <div className="flex items-center justify-between">
        {head}
        <div className="text-right">
          <p className="font-display text-xl font-black text-amber-300">Pops at {fmtX(p.balloon.pop)}</p>
          <p className="text-[11px] text-white/60">
            {p.balloon.safePumps > 0 ? `Safe for ${p.balloon.safePumps} pump${p.balloon.safePumps === 1 ? "" : "s"}` : "Pops on the first pump"}
          </p>
        </div>
      </div>
    );
  }
  if (p.mines) {
    const bombs = new Set(p.mines.slice(0, mines));
    return (
      <div className="flex items-center justify-between gap-3">
        {head}
        <div className="grid grid-cols-5 gap-1">
          {Array.from({ length: MINES_TILES }, (_, t) => (
            <span key={t} className={`flex h-7 w-7 items-center justify-center rounded-md text-sm ${bombs.has(t) ? "bg-red-500/80" : "bg-emerald-500/30"}`}>
              {bombs.has(t) ? "💣" : "💎"}
            </span>
          ))}
        </div>
      </div>
    );
  }
  if (p.tower) {
    const floors = p.tower[tower];
    const tiles = TOWER_LEVELS[tower].tiles;
    return (
      <div className="flex items-start justify-between gap-3">
        {head}
        <div className="space-y-1">
          {floors
            .map((b, f) => ({ b, f }))
            .reverse()
            .map(({ b, f }) => (
              <div key={f} className="flex items-center gap-1">
                <span className="w-5 text-right text-[10px] text-white/40">{f + 1}</span>
                {Array.from({ length: tiles }, (_, t) => (
                  <span key={t} className={`flex h-6 w-9 items-center justify-center rounded-md text-xs ${b.includes(t) ? "bg-red-500/80" : "bg-emerald-500/30"}`}>
                    {b.includes(t) ? "💣" : "✓"}
                  </span>
                ))}
              </div>
            ))}
        </div>
      </div>
    );
  }
  if (p.chicken) {
    return (
      <div className="space-y-2">
        {head}
        <div className="grid grid-cols-2 gap-1.5 text-xs">
          {(Object.keys(CHICKEN_LEVELS) as ChickenLevel[]).map((l) => {
            const hit = p.chicken![l];
            return (
              <span key={l} className={`flex justify-between rounded-lg px-2.5 py-1.5 ${hit ? "bg-white/10" : "bg-emerald-500/30"}`}>
                <span className="text-white/70">{CHICKEN_LEVELS[l].label}</span>
                <b>{hit ? `Hit on lane ${hit}` : `Crosses all ${CHICKEN_LANES}`}</b>
              </span>
            );
          })}
        </div>
      </div>
    );
  }
  return head;
}
