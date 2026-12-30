// App tasks for players: "Go" opens another app, "Claim" pays once the goal is really done.
import { useCallback, useEffect, useState } from "react";
import { claimAppTaskFn, getAppTasks, startAppTaskFn } from "@/lib/tasklink.functions";
import { goalText, type AppTaskView } from "@/lib/tasklink";

function openLink(url: string) {
  const tg = (globalThis as any).Telegram?.WebApp;
  try {
    if (/^https:\/\/t\.me\//i.test(url) && tg?.openTelegramLink) return tg.openTelegramLink(url);
    if (tg?.openLink) return tg.openLink(url);
  } catch {
    /* fall through */
  }
  window.open(url, "_blank", "noopener");
}

function haptic(kind: "success" | "error") {
  try {
    (globalThis as any).Telegram?.WebApp?.HapticFeedback?.notificationOccurred(kind);
  } catch {
    /* not in Telegram */
  }
}

export function AppTasks({
  space,
  initData,
  title = "Tasks in our other apps",
  coinLabel = "coins",
  onPaid,
}: {
  space: string;
  initData: string;
  title?: string;
  coinLabel?: string;
  onPaid?: (coins: number) => void;
}) {
  const [tasks, setTasks] = useState<AppTaskView[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ id: string; text: string; ok: boolean } | null>(null);

  const load = useCallback(async () => {
    if (!initData) return;
    try {
      setTasks(await getAppTasks({ data: { initData, space } }));
    } catch {
      setTasks([]);
    }
  }, [initData, space]);

  useEffect(() => {
    void load();
  }, [load]);

  // Coming back from the other app: refresh, so Claim shows up.
  useEffect(() => {
    const again = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [load]);

  if (!tasks || !tasks.length) return null;

  async function go(t: AppTaskView) {
    setBusy(t.id);
    setNote(null);
    try {
      const { link } = await startAppTaskFn({ data: { initData, space, id: t.id } });
      setTasks((list) => list?.map((x) => (x.id === t.id && x.status === "new" ? { ...x, status: "started" } : x)) ?? list);
      if (link) openLink(link);
    } catch (e) {
      haptic("error");
      setNote({ id: t.id, text: e instanceof Error ? e.message : String(e), ok: false });
    } finally {
      setBusy(null);
    }
  }

  async function claim(t: AppTaskView) {
    setBusy(t.id);
    setNote(null);
    try {
      const out = await claimAppTaskFn({ data: { initData, space, id: t.id } });
      if (out.done) {
        haptic("success");
        setTasks((list) => list?.map((x) => (x.id === t.id ? { ...x, status: "done" } : x)) ?? list);
        setNote({ id: t.id, text: `+${out.coins.toLocaleString("en-US")} ${coinLabel}!`, ok: true });
        onPaid?.(out.coins);
      } else {
        haptic("error");
        setNote({ id: t.id, text: out.message, ok: false });
      }
    } catch (e) {
      haptic("error");
      setNote({ id: t.id, text: e instanceof Error ? e.message : String(e), ok: false });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="space-y-2">
      <h2 className="flex items-center gap-2 text-lg font-bold">🔗 {title}</h2>
      {tasks.map((t) => (
        <div key={t.id} className="rounded-2xl border border-white/10 bg-white/5 p-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-xl">{t.icon}</div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">{t.title}</div>
              <div className="truncate text-[11px] opacity-70">
                {t.appName} · {goalText(t)}
              </div>
              <div className="text-[11px] font-bold text-primary">+{t.coins.toLocaleString("en-US")} {coinLabel}</div>
            </div>
            {t.status === "done" ? (
              <span className="px-2 text-[11px] font-bold opacity-60">Done ✓</span>
            ) : (
              <div className="flex shrink-0 flex-col gap-1">
                <button
                  onClick={() => go(t)}
                  disabled={busy === t.id}
                  className="rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold disabled:opacity-40"
                >
                  Go ↗
                </button>
                {t.status === "started" && (
                  <button
                    onClick={() => claim(t)}
                    disabled={busy === t.id}
                    className="rounded-xl bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-40"
                  >
                    {busy === t.id ? "Checking…" : "Claim"}
                  </button>
                )}
              </div>
            )}
          </div>
          {note?.id === t.id && (
            <p className={`mt-2 text-[11px] ${note.ok ? "text-emerald-400" : "text-amber-300"}`}>{note.text}</p>
          )}
        </div>
      ))}
    </section>
  );
}

/** How many App tasks this part of the app has, so a hidden Tasks tab can show up for them. */
export function useAppTaskCount(space: string, initData: string): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!initData) return;
    let live = true;
    getAppTasks({ data: { initData, space } })
      .then((list) => live && setN(list.filter((t) => t.status !== "done").length))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [initData, space]);
  return n;
}
