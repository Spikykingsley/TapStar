// Cross-app tasks ("App tasks"), server side. Identical in every app that takes part;
// everything app-specific lives in ./tasklink-host.server.
//
// How it works:
// - Every app has a "check progress" address: POST /api/public/tasklink. Your other apps
//   ask it "what is this Telegram player's value for this goal?" Requests are signed with
//   TASKLINK_SECRET, which must be the same in all your apps, so nobody else can use it.
// - A task says: in app X, do goal G (count: G more times / reach: get G to the target).
//   Go saves the player's value at that moment; Claim asks again and pays only when the
//   goal is done, once per player.
import { host } from "./tasklink-host.server";
import {
  goalText,
  normalizeTaskLinkConfig,
  type AppTask,
  type AppTaskView,
  type ClaimOutcome,
  type LinkedApp,
  type TaskGoal,
  type TaskLinkConfig,
} from "./tasklink";

export type TgPlayer = { id: number; username?: string; first_name?: string };

/* ---------- Database (Supabase REST with the service role) ---------- */

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

async function db(
  path: string,
  init: { method?: string; body?: unknown; prefer?: string } = {},
): Promise<any> {
  const url = (env("SUPABASE_URL") || env("VITE_SUPABASE_URL")).replace(/\/+$/, "");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("The database is not connected (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).");
  const headers: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_")) headers["Authorization"] = `Bearer ${key}`;
  if (init.prefer) headers["Prefer"] = init.prefer;
  const res = await fetch(`${url}/rest/v1/${path.replace(/^\//, "")}`, {
    method: init.method ?? "GET",
    headers,
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  const text = await res.text();
  if (!res.ok) {
    if (/tasklink_/.test(text) && /(does not exist|schema cache|PGRST205|42P01)/.test(text)) {
      throw new Error("App tasks aren't set up yet: run the tasklink SQL in Supabase first.");
    }
    throw new Error(`Database error ${res.status}: ${text.slice(0, 300)}`);
  }
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Number of rows matching a PostgREST filter, e.g. count("ad_views", "profile_id=eq.x"). */
export async function countRows(table: string, filter: string): Promise<number> {
  const url = (env("SUPABASE_URL") || env("VITE_SUPABASE_URL")).replace(/\/+$/, "");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("The database is not connected.");
  const headers: Record<string, string> = { apikey: key, Prefer: "count=exact", Range: "0-0" };
  if (!key.startsWith("sb_")) headers["Authorization"] = `Bearer ${key}`;
  const res = await fetch(`${url}/rest/v1/${table}?select=*&${filter}`, { method: "HEAD", headers });
  if (!res.ok && res.status !== 206) throw new Error(`Database error ${res.status} counting ${table}`);
  const total = Number((res.headers.get("content-range") ?? "").split("/")[1]);
  return Number.isFinite(total) ? total : 0;
}

export { db as taskLinkDb };

/* ---------- Signing ---------- */

const MAX_SKEW_MS = 5 * 60_000;

function secret(): string {
  const s = env("TASKLINK_SECRET");
  return s.length >= 16 ? s : "";
}

async function hmacHex(key: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

type Ask = { op: "goals" } | { op: "value"; tg: number; goal: string };
type Answer = { app: string; goals: TaskGoal[] } | { value: number | null };

/** Asks another of your apps. Throws a message the player or admin can read. */
async function askApp(app: LinkedApp, ask: Ask): Promise<any> {
  const key = secret();
  if (!key) throw new Error("TASKLINK_SECRET isn't set on this app yet.");
  const body = JSON.stringify(ask);
  const ts = String(Date.now());
  const sig = await hmacHex(key, `${ts}.${body}`);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(`${app.url}/api/public/tasklink`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-tasklink-ts": ts, "x-tasklink-sig": sig },
      body,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    if (res.status === 401) throw new Error(`${app.name} refused the check: TASKLINK_SECRET must be the same in both apps.`);
    if (res.status === 404) throw new Error(`${app.name} doesn't have App tasks installed yet.`);
    if (!res.ok || !json) throw new Error(json?.error || `${app.name} isn't answering right now. Please try again in a minute.`);
    return json;
  } catch (e: any) {
    if (e?.name === "AbortError") throw new Error(`${app.name} took too long to answer. Please try again.`);
    if (e instanceof TypeError) throw new Error(`Couldn't reach ${app.name}. Please try again in a minute.`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** The "check progress" address other apps call: POST /api/public/tasklink. */
export async function handleTaskLinkRequest(request: Request): Promise<Response> {
  const json = (status: number, data: unknown) =>
    new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  const key = secret();
  if (!key) return json(503, { error: "App tasks aren't switched on in this app (TASKLINK_SECRET is missing)." });
  const body = await request.text();
  if (body.length > 2000) return json(400, { error: "Too large" });
  const ts = request.headers.get("x-tasklink-ts") ?? "";
  const sig = request.headers.get("x-tasklink-sig") ?? "";
  if (!/^\d{12,15}$/.test(ts) || Math.abs(Date.now() - Number(ts)) > MAX_SKEW_MS) return json(401, { error: "Expired request" });
  if (!sameText(sig, await hmacHex(key, `${ts}.${body}`))) return json(401, { error: "Bad signature" });
  let ask: any;
  try {
    ask = JSON.parse(body);
  } catch {
    return json(400, { error: "Bad request" });
  }
  try {
    if (ask?.op === "goals") return json(200, { app: host.appName, goals: await host.goals() } satisfies Answer);
    if (ask?.op === "value") {
      const tg = Number(ask.tg);
      const goal = String(ask.goal ?? "");
      if (!Number.isSafeInteger(tg) || tg <= 0 || !goal) return json(400, { error: "Bad request" });
      const goals = await host.goals();
      if (!goals.some((g) => g.id === goal)) return json(400, { error: `${host.appName} doesn't have this goal any more.` });
      return json(200, { value: await host.value(tg, goal) } satisfies Answer);
    }
    return json(400, { error: "Unknown request" });
  } catch (e) {
    console.error("[tasklink] check failed", e);
    return json(500, { error: `${host.appName} couldn't check progress right now.` });
  }
}

/* ---------- Settings ---------- */

const spaceIds = () => host.spaces.map((s) => s.id);

export async function readTaskLinkConfig(): Promise<TaskLinkConfig> {
  const rows = (await db("tasklink_config?id=eq.main&select=data")) as Array<{ data: unknown }> | null;
  return normalizeTaskLinkConfig(rows?.[0]?.data, spaceIds());
}

async function writeTaskLinkConfig(cfg: TaskLinkConfig): Promise<TaskLinkConfig> {
  const clean = normalizeTaskLinkConfig(cfg, spaceIds());
  await db("tasklink_config?on_conflict=id", {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=minimal",
    body: { id: "main", data: clean, updated_at: new Date().toISOString() },
  });
  return clean;
}

function appOf(cfg: TaskLinkConfig, id: string): LinkedApp | "self" | null {
  if (id === "self") return "self";
  return cfg.apps.find((a) => a.id === id) ?? null;
}

function appName(cfg: TaskLinkConfig, id: string): string {
  const a = appOf(cfg, id);
  return a === "self" ? host.appName : a?.name ?? "another app";
}

async function goalValue(cfg: TaskLinkConfig, task: AppTask, tg: number): Promise<number | null> {
  const app = appOf(cfg, task.app);
  if (!app) throw new Error("This task's app was removed. Please ask the admin.");
  if (app === "self") return host.value(tg, task.goal);
  const out = await askApp(app, { op: "value", tg, goal: task.goal });
  const v = out?.value;
  return v === null || v === undefined ? null : Math.max(0, Number(v) || 0);
}

/* ---------- Players ---------- */

type StartRow = { task_id: string; baseline: number; started_at: string; claimed_at: string | null };

async function startsFor(space: string, tg: number): Promise<StartRow[]> {
  return ((await db(
    `tasklink_starts?space=eq.${encodeURIComponent(space)}&tg_id=eq.${tg}&select=task_id,baseline,started_at,claimed_at&limit=500`,
  )) ?? []) as StartRow[];
}

function liveTask(cfg: TaskLinkConfig, space: string, id: string): AppTask {
  const t = cfg.tasks.find((x) => x.id === id && x.space === space);
  if (!t || !t.enabled || !t.goal) throw new Error("This task isn't available any more.");
  return t;
}

export async function listAppTasks(space: string, initData: string): Promise<AppTaskView[]> {
  const user = await host.user(space, initData);
  const cfg = await readTaskLinkConfig();
  const tasks = cfg.tasks.filter((t) => t.space === space && t.enabled && t.goal);
  if (!tasks.length) return [];
  const rows = await startsFor(space, user.id);
  return tasks.map((t) => {
    const r = rows.find((x) => x.task_id === t.id);
    return {
      id: t.id,
      title: t.title,
      icon: t.icon,
      coins: t.coins,
      link: t.link,
      kind: t.kind,
      target: t.target,
      goalLabel: t.goalLabel,
      appName: appName(cfg, t.app),
      status: r?.claimed_at ? "done" : r ? "started" : "new",
    };
  });
}

/** Go: remembers where the player is now, so only what they do from here counts. */
export async function startAppTask(space: string, initData: string, id: string): Promise<{ link: string }> {
  const user = await host.user(space, initData);
  const cfg = await readTaskLinkConfig();
  const task = liveTask(cfg, space, id);
  const rows = await startsFor(space, user.id);
  const r = rows.find((x) => x.task_id === id);
  if (r?.claimed_at) throw new Error("You've already done this task.");
  if (!r) {
    const baseline = task.kind === "count" ? (await goalValue(cfg, task, user.id)) ?? 0 : 0;
    await db("tasklink_starts?on_conflict=space,task_id,tg_id", {
      method: "POST",
      prefer: "resolution=ignore-duplicates,return=minimal",
      body: { space, task_id: id, tg_id: user.id, baseline },
    });
  }
  return { link: task.link };
}

/** Claim: asks the app again and pays only when the goal is done, once per player. */
export async function claimAppTask(space: string, initData: string, id: string): Promise<ClaimOutcome> {
  const user = await host.user(space, initData);
  const cfg = await readTaskLinkConfig();
  const task = liveTask(cfg, space, id);
  const r = (await startsFor(space, user.id)).find((x) => x.task_id === id);
  if (!r) throw new Error("Tap Go first, then come back to claim.");
  if (r.claimed_at) throw new Error("You've already claimed this task.");
  const now = (await goalValue(cfg, task, user.id)) ?? 0;
  const progress = task.kind === "count" ? Math.max(0, now - (Number(r.baseline) || 0)) : now;
  if (progress < task.target) {
    const left = task.target - progress;
    return {
      done: false,
      progress,
      target: task.target,
      message: `Not finished yet: ${progress.toLocaleString("en-US")}/${task.target.toLocaleString("en-US")}. ${left.toLocaleString("en-US")} to go in ${appName(cfg, task.app)}.`,
    };
  }
  const where = `tasklink_starts?space=eq.${encodeURIComponent(space)}&task_id=eq.${encodeURIComponent(id)}&tg_id=eq.${user.id}`;
  const marked = (await db(`${where}&claimed_at=is.null`, {
    method: "PATCH",
    prefer: "return=representation",
    body: { claimed_at: new Date().toISOString(), coins: task.coins, final_value: now },
  })) as unknown[] | null;
  if (!Array.isArray(marked) || !marked.length) throw new Error("You've already claimed this task.");
  try {
    if (task.coins > 0) await host.credit(space, user, task.coins);
  } catch (e) {
    await db(where, { method: "PATCH", prefer: "return=minimal", body: { claimed_at: null, coins: 0 } }).catch(() => {});
    throw e;
  }
  return { done: true, coins: task.coins };
}

/* ---------- Admin ---------- */

export interface TaskLinkAdminView {
  appName: string;
  spaces: { id: string; name: string }[];
  config: TaskLinkConfig;
  selfGoals: TaskGoal[];
  stats: Record<string, { started: number; claimed: number }>;
  secretSet: boolean;
}

export async function adminTaskLink(initData: string, passcode = ""): Promise<TaskLinkAdminView> {
  await host.admin(initData, passcode);
  const [config, selfGoals] = await Promise.all([readTaskLinkConfig(), host.goals()]);
  const stats: TaskLinkAdminView["stats"] = {};
  const rows = ((await db("tasklink_starts?select=task_id,claimed_at&limit=50000")) ?? []) as Array<{ task_id: string; claimed_at: string | null }>;
  for (const r of rows) {
    const s = (stats[r.task_id] ??= { started: 0, claimed: 0 });
    s.started++;
    if (r.claimed_at) s.claimed++;
  }
  return { appName: host.appName, spaces: host.spaces, config, selfGoals, stats, secretSet: !!secret() };
}

export async function adminSaveTaskLink(initData: string, cfg: TaskLinkConfig, passcode = ""): Promise<TaskLinkConfig> {
  await host.admin(initData, passcode);
  return writeTaskLinkConfig(cfg);
}

/** The goals another app offers, for the task editor. Also checks the two apps can talk. */
export async function adminAppGoals(
  initData: string,
  app: { name: string; url: string },
  passcode = "",
): Promise<{ app: string; goals: TaskGoal[] }> {
  await host.admin(initData, passcode);
  const { cleanAppUrl } = await import("./tasklink");
  const url = cleanAppUrl(app.url);
  if (!url) throw new Error("Enter the app's https:// web address.");
  const out = await askApp({ id: "x", name: app.name || url, url }, { op: "goals" });
  const goals = (Array.isArray(out?.goals) ? out.goals : [])
    .filter((g: any) => g && typeof g.id === "string" && typeof g.label === "string")
    .map((g: any) => ({ id: g.id, label: g.label, kind: g.kind === "reach" ? "reach" : "count" })) as TaskGoal[];
  return { app: String(out?.app ?? app.name), goals };
}

export { goalText };
