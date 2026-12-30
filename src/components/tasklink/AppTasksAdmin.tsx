// Admin → App tasks: link your other apps and create tasks that are checked automatically.
import { useEffect, useState } from "react";
import { adminAppGoalsFn, adminGetTaskLink, adminSaveTaskLinkFn } from "@/lib/tasklink.functions";
import { goalText, newTaskLinkId, type AppTask, type LinkedApp, type TaskGoal, type TaskLinkConfig } from "@/lib/tasklink";

type View = Awaited<ReturnType<typeof adminGetTaskLink>>;

const box = "rounded-2xl border border-white/10 bg-white/5 p-3 space-y-2";
const input = "w-full rounded-lg border border-white/15 bg-black/30 px-2 py-1.5 text-sm";
const btn = "rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold disabled:opacity-40";
const primary = "rounded-lg bg-primary px-3 py-2 text-sm font-bold text-primary-foreground disabled:opacity-40";

export function AppTasksAdmin({ initData, passcode = "" }: { initData: string; passcode?: string }) {
  const [view, setView] = useState<View | null>(null);
  const [cfg, setCfg] = useState<TaskLinkConfig>({ apps: [], tasks: [] });
  const [goals, setGoals] = useState<Record<string, TaskGoal[]>>({});
  const [msg, setMsg] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [loadingApp, setLoadingApp] = useState<string | null>(null);

  async function load() {
    try {
      const v = await adminGetTaskLink({ data: { initData, passcode } });
      setView(v);
      setCfg(v.config);
      setGoals((g) => ({ ...g, self: v.selfGoals }));
      setMsg("");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initData, passcode]);

  async function loadGoals(app: LinkedApp) {
    setLoadingApp(app.id);
    try {
      const out = await adminAppGoalsFn({ data: { initData, passcode, name: app.name, url: app.url } });
      setGoals((g) => ({ ...g, [app.id]: out.goals }));
      setMsg(`✅ ${out.app} answered: ${out.goals.length} goals available.`);
    } catch (e) {
      setMsg(`❌ ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLoadingApp(null);
    }
  }

  async function save() {
    setSaving(true);
    try {
      const clean = await adminSaveTaskLinkFn({ data: { initData, passcode, config: cfg } });
      setCfg(clean);
      setMsg("✅ Saved.");
    } catch (e) {
      setMsg(`❌ ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSaving(false);
    }
  }

  if (!view) return <p className="p-3 text-sm opacity-70">{msg || "Loading App tasks…"}</p>;

  const setApp = (i: number, patch: Partial<LinkedApp>) =>
    setCfg((c) => ({ ...c, apps: c.apps.map((a, j) => (j === i ? { ...a, ...patch } : a)) }));
  const setTask = (id: string, patch: Partial<AppTask>) =>
    setCfg((c) => ({ ...c, tasks: c.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  const appLabel = (id: string) => (id === "self" ? `${view.appName} (this app)` : cfg.apps.find((a) => a.id === id)?.name ?? id);

  return (
    <div className="space-y-4">
      <div className={box}>
        <h3 className="font-bold">How App tasks work</h3>
        <p className="text-xs opacity-80">
          A task sends players to one of your apps to do something (play games, reach a level…). Go saves where the player is now;
          Claim asks that app again and pays only when the goal is done, once per player. Players are matched by their Telegram ID,
          so they must open both apps with the same Telegram account.
        </p>
        {!view.secretSet && (
          <p className="text-xs text-amber-300">
            ⚠️ TASKLINK_SECRET isn't set in this app's hosting yet. Add the same secret (at least 16 characters) to every app that takes part.
          </p>
        )}
      </div>

      <div className={box}>
        <h3 className="font-bold">Linked apps</h3>
        <p className="text-xs opacity-70">Your other apps this one can check. Use each app's web address (not the bot link).</p>
        {cfg.apps.map((a, i) => (
          <div key={a.id} className="flex flex-wrap items-center gap-2">
            <input className={`${input} max-w-[9rem]`} placeholder="Name" value={a.name} onChange={(e) => setApp(i, { name: e.target.value })} />
            <input className={`${input} min-w-[12rem] flex-1`} placeholder="https://your-app.vercel.app" value={a.url} onChange={(e) => setApp(i, { url: e.target.value })} />
            <button className={btn} disabled={loadingApp === a.id} onClick={() => loadGoals(a)}>
              {loadingApp === a.id ? "Checking…" : "Test & load goals"}
            </button>
            <button
              className={btn}
              onClick={() => setCfg((c) => ({ ...c, apps: c.apps.filter((_, j) => j !== i) }))}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          className={btn}
          onClick={() => setCfg((c) => ({ ...c, apps: [...c.apps, { id: newTaskLinkId("a"), name: "", url: "" }] }))}
        >
          + Add app
        </button>
      </div>

      <div className={box}>
        <h3 className="font-bold">Tasks</h3>
        {cfg.tasks.map((t) => {
          const list = goals[t.app];
          const st = view.stats[t.id];
          return (
            <div key={t.id} className="space-y-2 rounded-xl border border-white/10 p-2">
              <div className="flex items-center gap-2">
                <input className={`${input} w-14`} value={t.icon} onChange={(e) => setTask(t.id, { icon: e.target.value })} />
                <input className={input} placeholder="Title players see" value={t.title} onChange={(e) => setTask(t.id, { title: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                {view.spaces.length > 1 && (
                  <label className="text-[11px] opacity-80">
                    Show in
                    <select className={input} value={t.space} onChange={(e) => setTask(t.id, { space: e.target.value })}>
                      {view.spaces.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="text-[11px] opacity-80">
                  App to check
                  <select
                    className={input}
                    value={t.app}
                    onChange={(e) => setTask(t.id, { app: e.target.value, goal: "", goalLabel: "" })}
                  >
                    <option value="self">{appLabel("self")}</option>
                    {cfg.apps.map((a) => (
                      <option key={a.id} value={a.id}>{a.name || a.url || "New app"}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="block text-[11px] opacity-80">
                Goal
                {list ? (
                  <select
                    className={input}
                    value={t.goal}
                    onChange={(e) => {
                      const g = list.find((x) => x.id === e.target.value);
                      if (g) setTask(t.id, { goal: g.id, goalLabel: g.label, kind: g.kind });
                    }}
                  >
                    <option value="">Choose a goal…</option>
                    {list.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label} ({g.kind === "reach" ? "reach a number" : "do more of it"})
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="text-xs">{t.goalLabel || "No goal yet"}</span>
                    <button
                      className={btn}
                      onClick={() => {
                        const a = cfg.apps.find((x) => x.id === t.app);
                        if (a) void loadGoals(a);
                      }}
                    >
                      Load goals
                    </button>
                  </div>
                )}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[11px] opacity-80">
                  {t.kind === "reach" ? "Number to reach" : "How many more"}
                  <input className={input} type="number" min={1} value={t.target} onChange={(e) => setTask(t.id, { target: Number(e.target.value) })} />
                </label>
                <label className="text-[11px] opacity-80">
                  Reward coins
                  <input className={input} type="number" min={0} value={t.coins} onChange={(e) => setTask(t.id, { coins: Number(e.target.value) })} />
                </label>
              </div>
              <label className="block text-[11px] opacity-80">
                Go opens (bot link, e.g. https://t.me/YourBot/app)
                <input className={input} value={t.link} onChange={(e) => setTask(t.id, { link: e.target.value })} />
              </label>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="opacity-70">
                  {t.goal ? goalText(t) : "Pick a goal"} · {st ? `${st.started} started, ${st.claimed} paid` : "no players yet"}
                </span>
                <span className="flex gap-2">
                  <label className="flex items-center gap-1">
                    <input type="checkbox" checked={t.enabled} onChange={(e) => setTask(t.id, { enabled: e.target.checked })} /> On
                  </label>
                  <button className={btn} onClick={() => setCfg((c) => ({ ...c, tasks: c.tasks.filter((x) => x.id !== t.id) }))}>
                    Delete
                  </button>
                </span>
              </div>
            </div>
          );
        })}
        <button
          className={btn}
          onClick={() =>
            setCfg((c) => ({
              ...c,
              tasks: [
                ...c.tasks,
                {
                  id: newTaskLinkId(),
                  space: view.spaces[0]?.id ?? "main",
                  title: "",
                  icon: "🎮",
                  app: "self",
                  goal: "",
                  goalLabel: "",
                  kind: "count",
                  target: 10,
                  coins: 1000,
                  link: "",
                  enabled: true,
                },
              ],
            }))
          }
        >
          + Add task
        </button>
      </div>

      <div className="sticky bottom-2 flex items-center gap-3">
        <button className={primary} disabled={saving} onClick={save}>
          {saving ? "Saving…" : "Save App tasks"}
        </button>
        {msg && <span className="text-xs">{msg}</span>}
      </div>
    </div>
  );
}
