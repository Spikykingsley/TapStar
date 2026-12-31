import { createElement, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { loadAdsgramSdk } from "./adKit";
import { claimAviatorSponsorFn, claimAviatorTaskFn, startAviatorTaskFn } from "@/lib/aviator.functions";
import { fmtCoins, type AviatorConfig, type AviatorState, type AviatorTask } from "@/lib/aviator";
import type { AviatorPlayerView } from "@/lib/aviator.server";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error:\s*/, "");

function openLink(url: string) {
  const wa = (window as any).Telegram?.WebApp;
  try {
    if (/^https?:\/\/(www\.)?t\.me\//i.test(url) && wa?.openTelegramLink) return wa.openTelegramLink(url);
    if (wa?.openLink) return wa.openLink(url);
  } catch {}
  window.open(url, "_blank", "noopener");
}

/** Tasks tab: the admin's tasks (open a link / join a channel), then sponsor tasks from Adsgram. */
export function AviatorTasks({
  config,
  state,
  sponsorOn,
  sponsorLeft,
  initData,
  onPlayer,
}: {
  config: AviatorConfig;
  state: AviatorState;
  sponsorOn: boolean;
  sponsorLeft: number | null;
  initData: string;
  onPlayer: (p: AviatorPlayerView, change?: { sponsorLeft?: number | null }) => void;
}) {
  const tasks = config.tasks.filter((t) => t.enabled && t.url);
  const open = tasks.filter((t) => !state.tasks.done.includes(t.id));
  const done = tasks.filter((t) => state.tasks.done.includes(t.id));
  const earned = done.reduce((n, t) => n + t.coins, 0);
  const total = tasks.reduce((n, t) => n + t.coins, 0);
  const sponsor = sponsorOn && config.sponsor.enabled && !!config.sponsor.blockId;

  return (
    <div className="space-y-4">
      <section className="rounded-[28px] border border-emerald-300/30 bg-gradient-to-b from-emerald-500/15 to-[#07130f]/80 p-5">
        <p className="font-display text-2xl text-emerald-200">✅ Tasks</p>
        <p className="text-sm text-violet-100/80">Complete tasks and earn coins. Each task pays once.</p>
        {tasks.length > 0 && (
          <>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gradient-to-r from-emerald-300 to-teal-500" style={{ width: `${Math.round((done.length / tasks.length) * 100)}%` }} />
            </div>
            <p className="mt-1.5 text-[11px] font-bold text-violet-200/80">
              {done.length} of {tasks.length} done · {fmtCoins(earned)} of {fmtCoins(total)} coins earned
            </p>
          </>
        )}
      </section>

      {tasks.length > 0 && (
        <section className="space-y-2">
          {open.map((t) => (
            <TaskRow key={t.id} task={t} seconds={config.taskSeconds} startedAt={state.tasks.started[t.id] ?? 0} initData={initData} onPlayer={onPlayer} />
          ))}
          {open.length === 0 && <p className="rounded-2xl bg-white/5 p-4 text-center text-sm text-violet-100/80">🎉 You've done every task. New ones come soon!</p>}
          {done.map((t) => (
            <div key={t.id} className="flex items-center gap-3 rounded-2xl border border-white/5 bg-white/5 p-3 opacity-70">
              <span className="text-2xl">{t.icon}</span>
              <p className="min-w-0 flex-1 truncate text-sm font-bold">{t.title}</p>
              <span className="text-xs font-bold text-emerald-300">Done ✓</span>
            </div>
          ))}
        </section>
      )}

      {sponsor && <SponsorBlock config={config} left={sponsorLeft} initData={initData} onPlayer={onPlayer} />}

      {tasks.length === 0 && !sponsor && <p className="rounded-2xl bg-white/5 p-6 text-center text-sm text-violet-100/80">No tasks right now. Check back soon!</p>}
    </div>
  );
}

function TaskRow({
  task,
  seconds,
  startedAt,
  initData,
  onPlayer,
}: {
  task: AviatorTask;
  seconds: number;
  startedAt: number;
  initData: string;
  onPlayer: (p: AviatorPlayerView) => void;
}) {
  const [began, setBegan] = useState(startedAt);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!began) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [began]);
  const wait = task.kind === "link" && began ? Math.max(0, Math.ceil((seconds * 1000 - (now - began)) / 1000)) : 0;

  const start = async () => {
    setBusy(true);
    try {
      const r = await startAviatorTaskFn({ data: { initData, id: task.id } });
      openLink(r.url);
      setBegan(r.player.state.tasks.started[task.id] ?? Date.now());
      onPlayer(r.player);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const claim = async () => {
    setBusy(true);
    try {
      const r = await claimAviatorTaskFn({ data: { initData, id: task.id } });
      toast.success(`🎉 Task done! +${fmtCoins(r.coins)} coins`);
      onPlayer(r.player);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-3 rounded-2xl border border-violet-400/25 bg-violet-950/60 p-3">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-2xl">{task.icon}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold">{task.title}</p>
        <p className="text-xs font-bold text-amber-300">+{fmtCoins(task.coins)} coins</p>
        {began > 0 && task.kind === "channel" && <p className="text-[10px] text-violet-200/70">Join, then come back and claim.</p>}
      </div>
      {!began ? (
        <button onClick={start} disabled={busy} className="shrink-0 rounded-xl bg-gradient-to-b from-amber-300 to-orange-500 px-4 py-2 font-display text-sm text-[#3b1600] disabled:opacity-50">
          {busy ? "…" : "Start"}
        </button>
      ) : (
        <div className="flex shrink-0 flex-col items-end gap-1">
          <button
            onClick={claim}
            disabled={busy || wait > 0}
            className="rounded-xl bg-gradient-to-b from-emerald-300 to-teal-600 px-4 py-2 font-display text-sm text-white disabled:opacity-50"
          >
            {busy ? "Checking…" : wait > 0 ? `${wait}s` : "Claim"}
          </button>
          <button onClick={() => openLink(task.url)} className="text-[10px] font-bold text-violet-200/80 underline">
            Open again
          </button>
        </div>
      )}
    </div>
  );
}

/** Adsgram sponsor tasks (join a channel / open a bot). Adsgram pays the app; the player gets the admin's coins. */
function SponsorBlock({
  config,
  left,
  initData,
  onPlayer,
}: {
  config: AviatorConfig;
  left: number | null;
  initData: string;
  onPlayer: (p: AviatorPlayerView, change?: { sponsorLeft?: number | null }) => void;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<"loading" | "shown" | "empty" | "error">("loading");
  const busy = useRef(false);
  const leftRef = useRef(left);
  leftRef.current = left;
  const inTg = typeof window !== "undefined" && Boolean((window as any).Telegram?.WebApp?.initData);

  useEffect(() => {
    if (!inTg) return setStatus("error");
    let alive = true;
    loadAdsgramSdk()
      .then(() => alive && setReady(true))
      .catch(() => alive && setStatus("error"));
    return () => {
      alive = false;
    };
  }, [inTg]);

  useEffect(() => {
    const el = ref.current;
    if (!ready || !el) return;
    setStatus("shown");
    const onReward = async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        let r = await claimAviatorSponsorFn({ data: { initData } });
        // Adsgram's server confirms the task to the app; give it a little time to arrive.
        for (let i = 0; i < 12 && r.pending; i++) {
          if (i === 0) toast.info("Confirming your task with Adsgram…");
          await new Promise((res) => setTimeout(res, 2500));
          r = await claimAviatorSponsorFn({ data: { initData } });
        }
        if (r.pending || !r.player) throw new Error("Adsgram hasn't confirmed this task yet. If you finished it, it will count next time you claim one.");
        toast.success(`🎉 Sponsor task done! +${fmtCoins(r.coins)} coins`);
        onPlayer(r.player, { sponsorLeft: leftRef.current === null ? null : Math.max(0, leftRef.current - 1) });
      } catch (e) {
        toast.error(errText(e));
      } finally {
        busy.current = false;
      }
    };
    const onEmpty = () => setStatus("empty");
    const onError = () => setStatus("error");
    el.addEventListener("reward", onReward);
    el.addEventListener("onBannerNotFound", onEmpty);
    el.addEventListener("onError", onError);
    el.addEventListener("onTooLongSession", onError);
    return () => {
      el.removeEventListener("reward", onReward);
      el.removeEventListener("onBannerNotFound", onEmpty);
      el.removeEventListener("onError", onError);
      el.removeEventListener("onTooLongSession", onError);
    };
  }, [ready, config.sponsor.blockId, initData, onPlayer]);

  const out = left !== null && left <= 0;
  return (
    <section className="rounded-[24px] border border-fuchsia-300/30 bg-gradient-to-r from-fuchsia-500/15 via-violet-950/60 to-sky-500/15 p-4">
      <p className="font-display text-lg text-fuchsia-200">📣 Sponsor tasks</p>
      <p className="text-[11px] text-violet-100/80">
        Join a channel or open a bot from our sponsors and get <b className="text-amber-300">{fmtCoins(config.sponsor.coins)} coins</b> each.
        {left !== null ? ` ${left} of ${config.sponsor.dailyLimit} left today.` : ""}
      </p>
      <div className="mt-3">
        {out ? (
          <p className="rounded-2xl bg-white/5 py-2.5 text-center text-sm font-bold text-violet-200/80">Done for today. Come back tomorrow!</p>
        ) : (
          <>
            {ready &&
              status !== "empty" &&
              status !== "error" &&
              createElement(
                "adsgram-task",
                { "data-block-id": config.sponsor.blockId, "data-debug": "false", ref, class: "aviator-sponsor-task" },
                createElement("div", { slot: "reward", className: "text-xs font-bold text-amber-300" }, `+${fmtCoins(config.sponsor.coins)}`),
                createElement("div", { slot: "button", className: "rounded-xl bg-gradient-to-b from-amber-300 to-orange-500 px-3 py-1.5 text-xs font-bold text-[#3b1600]" }, "Go"),
                createElement("div", { slot: "claim", className: "rounded-xl bg-gradient-to-b from-emerald-300 to-teal-600 px-3 py-1.5 text-xs font-bold text-white" }, "Claim"),
                createElement("div", { slot: "done", className: "text-xs font-bold text-emerald-300" }, "Done ✓"),
              )}
            {!ready && status === "loading" && <p className="text-sm text-violet-200/80">Loading sponsor tasks…</p>}
            {status === "empty" && <p className="text-sm text-violet-200/80">No sponsor tasks right now. Check back later.</p>}
            {status === "error" && <p className="text-sm text-violet-200/80">Sponsor tasks couldn't load. Reopen the app to try again.</p>}
          </>
        )}
      </div>
    </section>
  );
}
