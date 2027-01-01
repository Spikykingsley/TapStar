// Games tab: Balloon Bomb, Tower Rush, Mines, Plinko, Chicken Road, Limbo, Tic Tac Toe and Lucky Keno.
// Bets are typed in TON with a point (0.2, 1.2, 5.2). The server draws every outcome.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { lpSound, useGameTune } from "@/lib/aviator-sound";
import { aviatorBetGameMoveFn, startAviatorBetGameFn } from "@/lib/aviator.functions";
import {
  BALLOON_STEPS,
  BET_GAME_IDS,
  BET_GAME_INFO,
  CHICKEN_LANES,
  CHICKEN_LEVELS,
  KENO_DRAW,
  KENO_MAX_PICKS,
  KENO_NUMBERS,
  KENO_RISKS,
  kenoTable,
  LIMBO_MAX,
  LIMBO_MIN,
  MINES_TILES,
  PLINKO_RISKS,
  PLINKO_ROWS,
  TOWER_FLOORS,
  TOWER_LEVELS,
  TTT_LEVELS,
  TTT_LEVEL_NAMES,
  defaultTtt,
  balloonMult,
  chickenMult,
  fmtCoins,
  minesMult,
  plinkoTable,
  tonToUnits,
  towerMult,
  unitsToTon,
  type AviatorConfig,
  type BetGameId,
  type ChickenLevel,
  type KenoRisk,
  type LiveBetGame,
  type PlinkoRisk,
  type TowerLevel,
  type TttLevel,
} from "@/lib/aviator";

type Outcome = Awaited<ReturnType<typeof startAviatorBetGameFn>>;

const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");
const fmtX = (m: number) => `${m.toFixed(2)}×`;

export function AviatorGames({
  config,
  initData,
  coins,
  live: liveInit,
  onPlayer,
  onBuy,
}: {
  config: AviatorConfig;
  initData: string;
  coins: number;
  live?: LiveBetGame;
  onPlayer: (p: Outcome["player"]) => void;
  onBuy: () => void;
}) {
  const enabled = BET_GAME_IDS.filter((id) => config.betGames[id].enabled);
  const [game, setGame] = useState<BetGameId | null>(liveInit?.game ?? null);

  if (enabled.length === 0) {
    return <p className="rounded-[24px] border border-white/10 bg-[#0b1026]/80 p-5 text-center text-sm text-slate-400">No games are open right now. Check back soon.</p>;
  }
  if (!game || !config.betGames[game].enabled) {
    return (
      <div className="lv-fade grid grid-cols-2 gap-2.5">
        {enabled.map((id) => (
          <button
            key={id}
            onClick={() => setGame(id)}
            className="rounded-[22px] border border-white/10 bg-gradient-to-b from-[#1a1f45] to-[#0b1026] p-4 text-left shadow-[0_8px_24px_rgba(0,0,0,0.35)]"
          >
            <span className="text-3xl">{BET_GAME_INFO[id].emoji}</span>
            <span className="mt-2 block font-display text-base text-white">{BET_GAME_INFO[id].name}</span>
            <span className="mt-1 block text-[11px] leading-snug text-slate-400">{BET_GAME_INFO[id].blurb}</span>
            <span className="mt-2 block text-[10px] font-bold text-amber-200">From {fmtCoins(config.betGames[id].minBet)} TON</span>
          </button>
        ))}
      </div>
    );
  }
  return (
    <GameScreen
      key={game}
      id={game}
      config={config}
      initData={initData}
      coins={coins}
      live={liveInit && liveInit.game === game ? liveInit : undefined}
      onPlayer={onPlayer}
      onBuy={onBuy}
      onBack={() => setGame(null)}
    />
  );
}

function GameScreen({
  id,
  config,
  initData,
  coins,
  live: liveInit,
  onPlayer,
  onBuy,
  onBack,
}: {
  id: BetGameId;
  config: AviatorConfig;
  initData: string;
  coins: number;
  live?: LiveBetGame;
  onPlayer: (p: Outcome["player"]) => void;
  onBuy: () => void;
  onBack: () => void;
}) {
  const g = config.betGames[id];
  const info = BET_GAME_INFO[id];
  const [stakeText, setStakeText] = useState(() => {
    try {
      return localStorage.getItem(`lp-bet-${id}`) || String(unitsToTon(g.minBet));
    } catch {
      return String(unitsToTon(g.minBet));
    }
  });
  const [tower, setTower] = useState<TowerLevel>("medium");
  const [chicken, setChicken] = useState<ChickenLevel>("medium");
  const [mines, setMines] = useState(3);
  const [risk, setRisk] = useState<PlinkoRisk>("medium");
  const [target, setTarget] = useState("2.00");
  const [kenoRisk, setKenoRisk] = useState<KenoRisk>("medium");
  const [kenoPicks, setKenoPicks] = useState<number[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem("lp-keno-picks") || "[]");
      return Array.isArray(v) ? v.filter((n) => Number.isInteger(n) && n >= 0 && n < KENO_NUMBERS).slice(0, KENO_MAX_PICKS) : [];
    } catch {
      return [];
    }
  });
  const tttCfg = g.ttt ?? defaultTtt();
  const tttOn = TTT_LEVELS.filter((l) => tttCfg[l].enabled);
  const [tttPick, setTtt] = useState<TttLevel>("normal");
  const ttt: TttLevel = tttOn.includes(tttPick) ? tttPick : tttOn[0] ?? "normal";
  const [live, setLive] = useState<LiveBetGame | undefined>(liveInit);
  const [last, setLast] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState(false);
  const stake = tonToUnits(stakeText);
  useGameTune(id);

  useEffect(() => {
    if (id !== "keno") return;
    try {
      localStorage.setItem("lp-keno-picks", JSON.stringify(kenoPicks));
    } catch {}
  }, [id, kenoPicks]);

  useEffect(() => {
    try {
      localStorage.setItem(`lp-bet-${id}`, stakeText);
    } catch {}
  }, [id, stakeText]);

  const apply = (r: Outcome) => {
    onPlayer(r.player);
    setLast(r);
    setLive(r.over ? undefined : r.live);
    if (r.over && r.reveal?.ttt) {
      const res = r.reveal.ttt.result;
      lpSound().sfx(res === "win" ? "win" : "lose");
      if (res === "win") toast.success(`${info.emoji} You won ${fmtCoins(r.win)} TON (${fmtX(r.mult)})`);
      else if (res === "draw") toast(`🤝 Draw. ${r.win > 0 ? `You get back ${fmtCoins(r.win)} TON.` : "No win this time."}`);
      else toast.error(`${info.emoji} The computer won. You played ${fmtCoins(r.stake)} TON.`);
    } else if (r.over) {
      const tell = () => {
        lpSound().sfx(r.win > 0 ? "win" : "lose");
        if (r.win > 0) toast.success(`${info.emoji} You won ${fmtCoins(r.win)} TON (${fmtX(r.mult)})`);
        else toast.error(`${info.emoji} No win this time. You played ${fmtCoins(r.stake)} TON.`);
      };
      // Keno shows the numbers one by one first.
      if (r.keno) window.setTimeout(tell, KENO_DRAW * KENO_STEP_MS + 150);
      else tell();
    }
  };

  const play = async () => {
    if (busy) return;
    if (stake < g.minBet) return toast.error(`The smallest bet is ${fmtCoins(g.minBet)} TON.`);
    if (g.maxBet > 0 && stake > g.maxBet) return toast.error(`The biggest bet is ${fmtCoins(g.maxBet)} TON.`);
    if (stake > coins) return toast.error("Not enough TON for this bet.", { action: { label: "Top up", onClick: onBuy } });
    if (id === "tictactoe" && tttOn.length === 0) return toast.error("Tic Tac Toe is closed right now.");
    if (id === "keno" && kenoPicks.length === 0) return toast.error("Pick at least one number first.");
    setBusy(true);
    setLast(null);
    lpSound().sfx(id === "plinko" ? "drop" : "bet");
    try {
      const r = await startAviatorBetGameFn({
        data: {
          initData,
          game: id,
          stake,
          level: id === "tower" ? tower : id === "tictactoe" ? ttt : chicken,
          mines,
          risk: id === "keno" ? kenoRisk : risk,
          target: Number(target) || 2,
          picks: id === "keno" ? kenoPicks : undefined,
        },
      });
      apply(r);
      // Keep the button locked while the Keno numbers are drawn.
      if (r.keno) await new Promise((ok) => setTimeout(ok, KENO_DRAW * KENO_STEP_MS));
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const move = async (type: "pump" | "step" | "pick" | "cashout", index = 0) => {
    if (busy) return;
    setBusy(true);
    const level = live?.step ?? 0;
    if (type === "pump") lpSound().sfx("pump", level);
    else if (type === "step") lpSound().sfx("step", level);
    else if (type === "pick") lpSound().sfx("pick", index);
    // Show the player's ✕ at once while the computer answers.
    if (id === "tictactoe" && live && type === "pick") setLive({ ...live, picks: live.picks.map((c, i) => (i === index ? 1 : c)) });
    const before = live;
    try {
      apply(await aviatorBetGameMoveFn({ data: { initData, type, index } }));
    } catch (e) {
      toast.error(errText(e));
      if (/already ended/i.test(errText(e))) setLive(undefined);
      else if (id === "tictactoe") setLive(before);
    } finally {
      setBusy(false);
    }
  };

  const running = !!live;
  const ended = last?.over ? last : null;
  const shown: LiveBetGame | undefined = live ?? (ended?.live as LiveBetGame | undefined);
  const nextMult = (() => {
    if (!live) return null;
    if (live.game === "balloon") return balloonMult(live.step + 1);
    if (live.game === "tower") return towerMult(live.mode as TowerLevel, live.step + 1, g.payoutPct);
    if (live.game === "tictactoe") return null;
    if (live.game === "mines") return minesMult(Number(live.mode), live.step + 1, g.payoutPct);
    return chickenMult(live.mode as ChickenLevel, live.step + 1, g.payoutPct);
  })();

  return (
    <div className="lv-fade space-y-3">
      <div className="flex items-center justify-between">
        <button onClick={onBack} disabled={running} className="rounded-xl bg-white/10 px-3 py-1.5 text-xs font-bold disabled:opacity-40">
          ‹ All games
        </button>
        <p className="font-display text-lg text-white">
          {info.emoji} {info.name}
        </p>
      </div>

      <section className="rounded-[26px] border border-white/10 bg-gradient-to-b from-[#141a3d] to-[#0b1026] p-4">
        {id === "balloon" && <BalloonBoard live={shown} ended={ended} />}
        {id === "tower" && <TowerBoard live={shown} ended={ended} level={(shown?.mode as TowerLevel) || tower} payoutPct={g.payoutPct} busy={busy} onPick={(i) => move("pick", i)} />}
        {id === "mines" && <MinesBoard live={shown} ended={ended} busy={busy} onPick={(i) => move("pick", i)} />}
        {id === "chicken" && <ChickenBoard live={shown} ended={ended} level={(shown?.mode as ChickenLevel) || chicken} payoutPct={g.payoutPct} />}
        {id === "plinko" && <PlinkoBoard table={plinkoTable(risk, g.payoutPct)} last={last} />}
        {id === "tictactoe" && <TttBoard live={shown} ended={ended} busy={busy} onPick={(i) => move("pick", i)} />}
        {id === "keno" && (
          <KenoBoard
            picks={kenoPicks}
            table={kenoTable(kenoRisk, Math.max(1, kenoPicks.length), g.payoutPct)}
            last={last}
            locked={busy}
            onToggle={(n) => {
              setLast(null);
              setKenoPicks((p) => (p.includes(n) ? p.filter((x) => x !== n) : p.length >= KENO_MAX_PICKS ? p : [...p, n].sort((a, b) => a - b)));
              lpSound().sfx("pick", n % 8);
            }}
          />
        )}
        {id === "limbo" && <LimboBoard last={last} target={Number(target) || 2} payoutPct={g.payoutPct} />}

        {running && live && id !== "tictactoe" && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {(id === "balloon" || id === "chicken") && (
              <button disabled={busy} onClick={() => move(id === "balloon" ? "pump" : "step")} className="rounded-2xl bg-white/10 py-3 font-display text-base disabled:opacity-50">
                {id === "balloon" ? "🎈 Pump" : "🐔 Next lane"}
                {nextMult && <span className="block text-[11px] text-slate-300">{fmtX(nextMult)}</span>}
              </button>
            )}
            <button
              disabled={busy || live.step === 0}
              onClick={() => move("cashout")}
              className={`${id === "balloon" || id === "chicken" ? "" : "col-span-2"} rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-600 py-3 font-display text-base text-[#04210f] disabled:opacity-50`}
            >
              Cash out {fmtCoins(Math.floor(live.stake * live.mult))} TON
              <span className="block text-[11px] opacity-80">{fmtX(live.mult)}</span>
            </button>
          </div>
        )}
      </section>

      {!running && (
        <section className="space-y-3 rounded-[26px] border border-white/10 bg-[#0b1026]/90 p-4">
          {id === "tower" && <Choice label="Level" value={tower} options={Object.entries(TOWER_LEVELS).map(([k, v]) => [k, v.label])} onChange={(v) => setTower(v as TowerLevel)} />}
          {id === "chicken" && <Choice label="Level" value={chicken} options={Object.entries(CHICKEN_LEVELS).map(([k, v]) => [k, v.label])} onChange={(v) => setChicken(v as ChickenLevel)} />}
          {id === "tictactoe" && tttOn.length > 0 && (
            <div>
              <Choice label="Level" value={ttt} options={tttOn.map((l) => [l, TTT_LEVEL_NAMES[l]])} onChange={(v) => setTtt(v as TttLevel)} />
              <p className="mt-1.5 text-[11px] text-slate-400">
                Win pays {fmtX(tttCfg[ttt].win)} · Draw {tttCfg[ttt].draw > 0 ? `pays ${fmtX(tttCfg[ttt].draw)}` : "loses the bet"} · Lose and the bet is gone
              </p>
            </div>
          )}
          {id === "plinko" && <Choice label="Risk" value={risk} options={Object.entries(PLINKO_RISKS)} onChange={(v) => setRisk(v as PlinkoRisk)} />}
          {id === "keno" && (
            <div className="space-y-2">
              <Choice label="Risk" value={kenoRisk} options={Object.entries(KENO_RISKS)} onChange={(v) => setKenoRisk(v as KenoRisk)} />
              <div className="flex items-center gap-2">
                <p className="flex-1 text-xs font-bold text-slate-300">
                  Picked {kenoPicks.length}/{KENO_MAX_PICKS}
                </p>
                <button
                  onClick={() => {
                    setLast(null);
                    const n = kenoPicks.length || 5;
                    const all = Array.from({ length: KENO_NUMBERS }, (_, i) => i);
                    for (let i = all.length - 1; i > 0; i--) {
                      const j = Math.floor(Math.random() * (i + 1));
                      [all[i], all[j]] = [all[j]!, all[i]!];
                    }
                    setKenoPicks(all.slice(0, n).sort((a, b) => a - b));
                  }}
                  className="rounded-lg bg-white/10 px-3 py-1.5 text-[11px] font-bold"
                >
                  🎲 Random
                </button>
                <button onClick={() => (setLast(null), setKenoPicks([]))} disabled={kenoPicks.length === 0} className="rounded-lg bg-white/10 px-3 py-1.5 text-[11px] font-bold disabled:opacity-40">
                  Clear
                </button>
              </div>
            </div>
          )}
          {id === "mines" && <Choice label="Mines" value={String(mines)} options={[1, 3, 5, 10, 20].map((n) => [String(n), String(n)])} onChange={(v) => setMines(Number(v))} />}
          {id === "limbo" && (
            <label className="block">
              <span className="text-xs font-bold text-slate-300">Target multiplier ({LIMBO_MIN}× – {LIMBO_MAX}×)</span>
              <input
                inputMode="decimal"
                value={target}
                onChange={(e) => setTarget(e.target.value.replace(",", ".").replace(/[^0-9.]/g, ""))}
                onBlur={() => setTarget(Math.min(LIMBO_MAX, Math.max(LIMBO_MIN, Number(target) || 2)).toFixed(2))}
                className="mt-1 w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 font-display text-lg text-white outline-none focus:border-amber-300"
              />
              <span className="mt-1 block text-[11px] text-slate-400">
                Chance to win: {Math.min(99, (g.payoutPct / Math.max(LIMBO_MIN, Number(target) || 2))).toFixed(2)}%
              </span>
            </label>
          )}
          <label className="block">
            <span className="flex justify-between text-xs font-bold text-slate-300">
              <span>Bet (TON)</span>
              <span className="text-slate-400">
                {fmtCoins(g.minBet)}
                {g.maxBet > 0 ? ` – ${fmtCoins(g.maxBet)}` : "+"} TON
              </span>
            </span>
            <div className="mt-1 flex gap-2">
              <input
                inputMode="decimal"
                aria-label="Bet in TON"
                value={stakeText}
                onChange={(e) => setStakeText(e.target.value.replace(",", ".").replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1"))}
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 font-display text-lg text-white outline-none focus:border-amber-300"
              />
              <button onClick={() => setStakeText(String(unitsToTon(Math.max(g.minBet, Math.floor(stake / 2)))))} className="rounded-xl bg-white/10 px-3 text-sm font-bold">
                ½
              </button>
              <button onClick={() => setStakeText(String(unitsToTon(g.maxBet > 0 ? Math.min(g.maxBet, stake * 2) : stake * 2)))} className="rounded-xl bg-white/10 px-3 text-sm font-bold">
                ×2
              </button>
            </div>
            <div className="mt-1.5 grid grid-cols-4 gap-1">
              {[1, 5, 10, 25].map((k) => (
                <button key={k} onClick={() => setStakeText(String(unitsToTon(g.minBet * k)))} className="rounded-lg bg-white/5 py-1 text-[11px] font-bold text-slate-300">
                  {fmtCoins(g.minBet * k)}
                </button>
              ))}
            </div>
          </label>
          <button
            disabled={busy}
            onClick={play}
            className="w-full rounded-2xl bg-gradient-to-b from-[#ff4d6a] to-[#c3132f] py-3.5 font-display text-lg text-white shadow-[0_6px_18px_rgba(255,45,85,0.35)] disabled:opacity-50"
          >
            {busy ? "…" : id === "plinko" ? "Drop ball" : id === "limbo" ? "Launch" : id === "keno" ? "Draw" : "Start"} · {stake > 0 ? fmtCoins(stake) : "0.00"} TON
          </button>
          {g.maxWin > 0 && <p className="text-center text-[10px] text-slate-500">Most one bet can win: {fmtCoins(g.maxWin)} TON</p>}
        </section>
      )}
    </div>
  );
}

function Choice({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <div>
      <p className="text-xs font-bold text-slate-300">{label}</p>
      <div className="mt-1 grid gap-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map(([k, l]) => (
          <button key={k} onClick={() => onChange(k)} className={`rounded-xl py-2 text-xs font-bold ${value === k ? "bg-amber-300 text-[#3b1600]" : "bg-white/10 text-slate-200"}`}>
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}

function ResultLine({ ended }: { ended: Outcome | null }) {
  if (!ended) return null;
  return (
    <p className={`mt-3 text-center font-display text-lg ${ended.win > 0 ? "text-emerald-300" : "text-rose-300"}`}>
      {ended.win > 0 ? `+${fmtCoins(ended.win)} TON · ${fmtX(ended.mult)}` : `Lost ${fmtCoins(ended.stake)} TON`}
    </p>
  );
}

function BalloonBoard({ live, ended }: { live?: LiveBetGame; ended: Outcome | null }) {
  const popped = !!ended && ended.win === 0;
  const step = live?.step ?? 0;
  const size = 70 + Math.min(BALLOON_STEPS, step) * 3.2;
  return (
    <div className="flex flex-col items-center py-4">
      <div className="flex h-[260px] items-end justify-center">
        <div
          className="flex items-center justify-center rounded-full bg-gradient-to-b from-[#ff6b85] to-[#c3132f] shadow-[0_0_40px_rgba(255,77,106,0.45)] transition-all duration-300"
          style={{ width: popped ? 0 : Math.min(240, size), height: popped ? 0 : Math.min(250, size * 1.1) }}
        >
          {!popped && <span className="font-display text-2xl text-white">{fmtX(live?.mult ?? 1)}</span>}
        </div>
        {popped && <span className="text-7xl">💥</span>}
      </div>
      {ended?.reveal?.pop && <p className="mt-2 text-xs text-slate-400">It would have popped at {fmtX(ended.reveal.pop)}</p>}
      {!live && !ended && <p className="text-sm text-slate-400">Each pump raises the prize. Cash out before it pops.</p>}
      <ResultLine ended={ended} />
    </div>
  );
}

function TowerBoard({ live, ended, level, payoutPct, busy, onPick }: { live?: LiveBetGame; ended: Outcome | null; level: TowerLevel; payoutPct: number; busy: boolean; onPick: (i: number) => void }) {
  const L = TOWER_LEVELS[level] ?? TOWER_LEVELS.medium;
  const bombs = ended?.reveal?.bombs;
  const picks = live?.picks ?? [];
  const current = live && !ended ? live.step : -1;
  return (
    <div>
      <div className="space-y-1.5">
        {Array.from({ length: TOWER_FLOORS }, (_, f) => TOWER_FLOORS - 1 - f).map((floor) => (
          <div key={floor} className="flex items-center gap-1.5">
            <span className="w-14 text-right text-[10px] font-bold text-slate-400">{fmtX(towerMult(level, floor + 1, payoutPct))}</span>
            <div className="grid flex-1 gap-1.5" style={{ gridTemplateColumns: `repeat(${L.tiles}, minmax(0, 1fr))` }}>
              {Array.from({ length: L.tiles }, (_, t) => {
                const picked = picks[floor] === t;
                const bomb = bombs?.[floor]?.includes(t);
                const active = floor === current;
                return (
                  <button
                    key={t}
                    disabled={!active || busy}
                    onClick={() => onPick(t)}
                    className={`h-9 rounded-lg text-sm font-bold transition ${
                      picked && bomb ? "bg-rose-500" : picked ? "bg-emerald-500" : bomb ? "bg-rose-500/30" : active ? "bg-amber-300/80 text-[#3b1600]" : "bg-white/5"
                    }`}
                  >
                    {picked && bomb ? "💣" : picked ? "💎" : bomb ? "💣" : active ? "?" : ""}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {!live && !ended && <p className="mt-3 text-center text-sm text-slate-400">Pick one tile per floor. Avoid the bomb to climb higher.</p>}
      <ResultLine ended={ended} />
    </div>
  );
}

function MinesBoard({ live, ended, busy, onPick }: { live?: LiveBetGame; ended: Outcome | null; busy: boolean; onPick: (i: number) => void }) {
  const mines = ended?.reveal?.mines;
  const picks = live?.picks ?? [];
  const playing = !!live && !ended;
  return (
    <div>
      <div className="grid grid-cols-5 gap-1.5">
        {Array.from({ length: MINES_TILES }, (_, i) => {
          const open = picks.includes(i);
          const mine = mines?.includes(i);
          return (
            <button
              key={i}
              disabled={!playing || open || busy}
              onClick={() => onPick(i)}
              className={`aspect-square rounded-xl text-xl transition ${open && mine ? "bg-rose-500" : open ? "bg-emerald-500/80" : mine ? "bg-rose-500/30" : playing ? "bg-white/15 active:scale-95" : "bg-white/5"}`}
            >
              {open && mine ? "💥" : open ? "💎" : mine ? "💣" : ""}
            </button>
          );
        })}
      </div>
      {!live && !ended && <p className="mt-3 text-center text-sm text-slate-400">Open tiles to grow the prize. Hit a mine and the bet is lost.</p>}
      <ResultLine ended={ended} />
    </div>
  );
}

function ChickenBoard({ live, ended, level, payoutPct }: { live?: LiveBetGame; ended: Outcome | null; level: ChickenLevel; payoutPct: number }) {
  const step = live?.step ?? 0;
  const hit = ended?.reveal?.hitLane;
  const from = Math.max(0, Math.min(CHICKEN_LANES - 5, step - 1));
  return (
    <div>
      <div className="flex gap-1.5 overflow-hidden">
        <div className="flex w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-emerald-700/40 py-6 text-2xl">{step === 0 && !hit ? "🐔" : "🏁"}</div>
        {Array.from({ length: 5 }, (_, k) => from + k + 1).map((lane) => (
          <div key={lane} className={`flex flex-1 flex-col items-center justify-between rounded-xl py-3 ${lane <= step ? "bg-emerald-500/20" : "bg-white/5"}`}>
            <span className="text-[10px] font-bold text-slate-300">{fmtX(chickenMult(level, lane, payoutPct))}</span>
            <span className="text-2xl">{hit === lane ? "🚗" : lane === step ? "🐔" : lane < step ? "✓" : ""}</span>
            <span className="text-[9px] text-slate-500">Lane {lane}</span>
          </div>
        ))}
      </div>
      {!live && !ended && <p className="mt-3 text-center text-sm text-slate-400">Cross lane by lane. Each lane raises the prize, but a car can hit you.</p>}
      <ResultLine ended={ended} />
    </div>
  );
}

function PlinkoBoard({ table, last }: { table: number[]; last: Outcome | null }) {
  const slot = last?.plinko?.slot;
  return (
    <div>
      <div className="mx-auto flex flex-col items-center gap-1.5 py-2">
        {Array.from({ length: PLINKO_ROWS }, (_, r) => (
          <div key={r} className="flex gap-[14px]">
            {Array.from({ length: r + 3 }, (_, k) => (
              <span key={k} className="h-1.5 w-1.5 rounded-full bg-white/40" />
            ))}
          </div>
        ))}
      </div>
      <div className="mt-2 grid gap-0.5" style={{ gridTemplateColumns: `repeat(${table.length}, minmax(0, 1fr))` }}>
        {table.map((m, i) => (
          <span
            key={i}
            className={`rounded-md py-1 text-center text-[8px] font-black ${i === slot ? "bg-amber-300 text-[#3b1600]" : m >= 1 ? "bg-emerald-500/30 text-emerald-100" : "bg-rose-500/25 text-rose-100"}`}
          >
            {m >= 10 ? Math.round(m) : m}
          </span>
        ))}
      </div>
      <ResultLine ended={last?.plinko ? last : null} />
    </div>
  );
}

const KENO_STEP_MS = 120;

function KenoBoard({ picks, table, last, locked, onToggle }: { picks: number[]; table: number[]; last: Outcome | null; locked: boolean; onToggle: (n: number) => void }) {
  const r = last?.keno;
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!r) return setShown(0);
    setShown(0);
    let n = 0;
    const t = window.setInterval(() => {
      n++;
      setShown(n);
      lpSound().sfx("tick", n);
      if (n >= r.drawn.length) window.clearInterval(t);
    }, KENO_STEP_MS);
    return () => window.clearInterval(t);
  }, [r]);
  const mine = r ? r.picks : picks;
  const drawnNow = r ? r.drawn.slice(0, shown) : [];
  const hitsNow = mine.filter((n) => drawnNow.includes(n)).length;
  const done = !!r && shown >= r.drawn.length;
  const rows = r ? r.table : table;
  return (
    <div>
      <div className="grid grid-cols-8 gap-1.5">
        {Array.from({ length: KENO_NUMBERS }, (_, n) => {
          const picked = mine.includes(n);
          const drawn = drawnNow.includes(n);
          const cls =
            picked && drawn
              ? "lp-pop border-emerald-300 bg-gradient-to-b from-emerald-300 to-emerald-600 text-[#03210f] shadow-[0_0_12px_rgba(52,211,153,0.6)]"
              : drawn
                ? "lp-pop border-sky-300/60 bg-sky-500/25 text-sky-100"
                : picked
                  ? "border-amber-300 bg-gradient-to-b from-amber-200 to-amber-500 text-[#2a1600]"
                  : "border-white/10 bg-white/[0.04] text-slate-300";
          return (
            <button
              key={n}
              disabled={locked || (!!r && !done)}
              onClick={() => onToggle(n)}
              aria-pressed={picked}
              className={`aspect-square rounded-lg border text-[13px] font-black tabular-nums transition active:scale-95 ${cls}`}
            >
              {picked && drawn ? "💎" : n + 1}
            </button>
          );
        })}
      </div>
      {mine.length > 0 ? (
        <div className="mt-3 flex gap-1 overflow-x-auto pb-1">
          {rows.map((m, h) => (
            <div
              key={h}
              className={`min-w-[44px] flex-1 rounded-lg px-1 py-1 text-center ${
                r && done && h === r.hits ? (m > 0 ? "bg-emerald-400 text-[#03210f]" : "bg-rose-500/40 text-rose-100") : r && h === hitsNow ? "bg-white/15 text-white" : "bg-white/[0.04] text-slate-300"
              }`}
            >
              <p className="text-[9px] font-bold opacity-80">{h} hit{h === 1 ? "" : "s"}</p>
              <p className="text-[11px] font-black">{m > 0 ? fmtX(m) : "–"}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-center text-sm text-slate-400">Tap up to {KENO_MAX_PICKS} numbers. {KENO_DRAW} of the {KENO_NUMBERS} get drawn. The more you hit, the more you win.</p>
      )}
      {r && (
        <p className="mt-2 text-center text-xs font-bold text-slate-300">
          {done ? `${r.hits} of ${r.picks.length} hit` : `Drawing… ${shown}/${r.drawn.length} · ${hitsNow} hit`}
        </p>
      )}
      {done && <ResultLine ended={last} />}
    </div>
  );
}

function LimboBoard({ last, target, payoutPct }: { last: Outcome | null; target: number; payoutPct: number }) {
  const r = last?.limbo;
  return (
    <div className="py-6 text-center">
      <p className={`font-display text-5xl tabular-nums ${!r ? "text-white" : last!.win > 0 ? "text-emerald-300" : "text-rose-300"}`}>{r ? fmtX(r.result) : "🚀"}</p>
      <p className="mt-2 text-xs text-slate-400">
        Target {fmtX(r?.target ?? target)} · win chance {Math.min(99, payoutPct / Math.max(LIMBO_MIN, r?.target ?? target)).toFixed(2)}%
      </p>
      <ResultLine ended={r ? last : null} />
    </div>
  );
}

function TttBoard({ live, ended, busy, onPick }: { live?: LiveBetGame; ended: Outcome | null; busy: boolean; onPick: (i: number) => void }) {
  const board = live?.picks?.length === 9 ? live.picks : Array(9).fill(0);
  const res = ended?.reveal?.ttt;
  const line = res?.line ?? [];
  const playing = !!live && !ended;
  return (
    <div>
      <div className="mx-auto grid max-w-[300px] grid-cols-3 gap-2">
        {board.map((c, i) => (
          <button
            key={i}
            aria-label={c === 1 ? "X" : c === 2 ? "O" : `Square ${i + 1}`}
            disabled={!playing || c !== 0 || busy}
            onClick={() => onPick(i)}
            className={`flex aspect-square items-center justify-center rounded-2xl font-display text-5xl transition ${
              line.includes(i) ? (res?.result === "win" ? "bg-emerald-500/40" : "bg-rose-500/40") : playing && c === 0 ? "bg-white/10 active:scale-95" : "bg-white/5"
            }`}
          >
            {c === 1 && <span className="text-amber-300 drop-shadow-[0_0_12px_rgba(252,211,77,0.6)]">✕</span>}
            {c === 2 && <span className="text-sky-300 drop-shadow-[0_0_12px_rgba(125,211,252,0.6)]">◯</span>}
          </button>
        ))}
      </div>
      <p className="mt-3 text-center text-sm text-slate-400">
        {playing ? (busy ? "The computer is thinking…" : "Your turn. You are ✕.") : !ended ? "You are ✕ and go first. Get three in a row to win." : ""}
      </p>
      {res && (
        <p className={`mt-1 text-center font-display text-lg ${res.result === "win" ? "text-emerald-300" : res.result === "draw" ? "text-amber-200" : "text-rose-300"}`}>
          {res.result === "win"
            ? `You win! +${fmtCoins(ended!.win)} TON · ${fmtX(ended!.mult)}`
            : res.result === "draw"
              ? `Draw${ended!.win > 0 ? ` · ${fmtCoins(ended!.win)} TON back` : ""}`
              : `The computer wins · Lost ${fmtCoins(ended!.stake)} TON`}
        </p>
      )}
    </div>
  );
}
