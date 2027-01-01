import { planeArt } from "@/lib/aviator";
// Lucky Pilot Predictor: an admin-only Mini App, opened from its own Telegram bot.
// It shows the round in the air and the stop points of the next rounds. TapStar admins only.
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { getAviatorPredictor } from "@/lib/aviator.functions";
import { GamesPredictor } from "@/components/aviator/GamesPredictor";

export const Route = createFileRoute("/predictor")({
  head: () => ({
    meta: [
      { title: "Lucky Pilot Predictor" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: PredictorPage,
});

type View = Awaited<ReturnType<typeof getAviatorPredictor>>;

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error:\s*/, "");
const DIFF_LABEL: Record<string, string> = { normal: "Normal", hard: "Hard", very_hard: "Very hard" };
const fmtX = (m: number) => `${(Math.floor(m * 100) / 100).toFixed(2)}x`;

function tone(m: number) {
  if (m >= 10) return "from-amber-300 to-orange-500 text-black";
  if (m >= 2) return "from-violet-500 to-fuchsia-600 text-white";
  return "from-sky-600 to-blue-800 text-white";
}

function PredictorPage() {
  const [initData, setInitData] = useState("");
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [count, setCount] = useState(5);
  const [track, setTrack] = useState(1);
  const trackRef = useRef(1);
  trackRef.current = track;
  const [now, setNow] = useState(Date.now());
  const busy = useRef(false);
  const [mode, setMode] = useState<"flights" | "games">("flights");

  useEffect(() => {
    const wa = (window as any).Telegram?.WebApp;
    wa?.ready?.();
    wa?.expand?.();
    const d = wa?.initData || "";
    setInitData(d);
    if (!d) setError("Open the Predictor from its Telegram bot.");
  }, []);

  const load = useCallback(async () => {
    if (!initData || busy.current) return;
    busy.current = true;
    try {
      const v = await getAviatorPredictor({ data: { initData, count, track } });
      if (v.track !== trackRef.current) return;
      setView(v);
      setError("");
    } catch (e) {
      setError(errText(e));
    } finally {
      busy.current = false;
    }
  }, [initData, count, track]);

  useEffect(() => {
    if (!initData || mode !== "flights") return;
    load();
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [initData, load, mode]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  const cur = view?.current ?? null;
  const skew = view ? view.now - Date.now() : 0;
  const t = now + skew;
  const status = !cur
    ? "Waiting for the first round"
    : cur.crashed
      ? "Next round starts soon"
      : t < cur.flyAt
        ? `Takes off in ${Math.max(0, Math.ceil((cur.flyAt - t) / 1000))}s`
        : "Flying now";

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#120a2a] to-[#05030d] px-4 pb-10 pt-6 text-white">
      <header className="mb-5 text-center">
        <p className="text-4xl">🔮</p>
        <h1 className="mt-1 font-display text-2xl font-extrabold">Lucky Pilot Predictor</h1>
        <p className="text-xs text-white/60">Admins only. Don't share these numbers or use them to bet.</p>
      </header>

      {initData && (
        <div className="mx-auto mb-4 flex max-w-md gap-1 rounded-2xl border border-white/10 bg-white/5 p-1">
          {([["flights", "✈️ Flights"], ["games", "🎮 Games"]] as const).map(([m, text]) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`flex-1 rounded-xl py-2 text-sm font-bold ${mode === m ? "bg-amber-300 text-black" : "text-white/70"}`}
            >
              {text}
            </button>
          ))}
        </div>
      )}

      {mode === "games" && initData && (
        <div className="mx-auto max-w-md">
          <GamesPredictor initData={initData} />
        </div>
      )}

      {mode === "flights" && error && !view && (
        <div className="mx-auto max-w-md rounded-2xl border border-red-400/40 bg-red-500/10 p-4 text-center text-sm">{error}</div>
      )}

      {mode === "flights" && !error && !view && initData && <p className="text-center text-sm text-white/60">Loading…</p>}

      {mode === "flights" && view && (
        <div className="mx-auto max-w-md space-y-4">
          {view.planes.length > 1 && (
            <div className="flex gap-1.5 overflow-x-auto rounded-2xl border border-white/10 bg-white/5 p-1">
              {view.planes.map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    if (p.id === view.track) return;
                    setTrack(p.id);
                    setView(null);
                  }}
                  className={`flex min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-bold ${
                    view.track === p.id ? "bg-amber-300 text-black" : "text-white/70"
                  }`}
                >
                  <img src={planeArt(p.id).img} alt="" className="h-5 w-auto shrink-0 object-contain" />
                  <span className="truncate">{p.name}</span>
                </button>
              ))}
            </div>
          )}
          {(() => {
            const p = view.planes.find((x) => x.id === view.track);
            return p ? (
              <p className="text-center text-xs text-white/60">
                <img src={planeArt(p.id).img} alt="" className="mr-1 inline h-4 w-auto align-middle" />
                {p.name} · Difficulty: <b className="text-white">{DIFF_LABEL[p.difficulty]}</b>
              </p>
            ) : null;
          })()}
          <section className="rounded-3xl border border-white/10 bg-white/5 p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-white/70">This round {cur ? `#${cur.id}` : ""}</p>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs">{status}</span>
            </div>
            <p className="mt-2 text-center font-display text-5xl font-black text-amber-300">{cur ? fmtX(cur.crash) : "–"}</p>
          </section>

          <section className="rounded-3xl border border-white/10 bg-white/5 p-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-semibold text-white/70">Next {count} rounds</p>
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
              {view.next.map((r, i) => (
                <li key={r.hash} className={`flex items-center justify-between rounded-2xl bg-gradient-to-r px-4 py-3 ${tone(r.crash)}`}>
                  <span className="text-sm font-semibold opacity-80">
                    {i === 0 ? "Next" : `+${i + 1}`}
                  </span>
                  <span className="font-display text-2xl font-black">{fmtX(r.crash)}</span>
                </li>
              ))}
              {!view.next.length && <li className="text-center text-sm text-white/60">No rounds queued yet.</li>}
            </ol>
          </section>

          {view.history.length > 0 && (
            <section className="rounded-3xl border border-white/10 bg-white/5 p-4">
              <p className="mb-2 text-sm font-semibold text-white/70">Last rounds</p>
              <div className="flex flex-wrap gap-1.5">
                {view.history.map((h) => (
                  <span key={h.id} className={`rounded-full bg-gradient-to-r px-2.5 py-1 text-xs font-bold ${tone(h.crash)}`}>
                    {fmtX(h.crash)}
                  </span>
                ))}
              </div>
            </section>
          )}

          {error && <p className="text-center text-xs text-red-300">{error}</p>}
        </div>
      )}
    </div>
  );
}
