// Cross-app tasks ("App tasks"): shared types and helpers, safe for the browser.
// The same file lives in every app that takes part, so keep it identical everywhere.

export type GoalKind = "count" | "reach";

/** Something another app can check for a player, e.g. "Games played in Spin". */
export interface TaskGoal {
  id: string;
  label: string;
  /** count = must do `target` more after tapping Go; reach = must be at `target` or above. */
  kind: GoalKind;
}

/** One of your other apps that this app can ask about a player's progress. */
export interface LinkedApp {
  id: string;
  name: string;
  /** The app's web address, e.g. https://ninja-turtle.vercel.app */
  url: string;
}

export interface AppTask {
  id: string;
  /** Which part of this app shows the task and pays its coins (e.g. "main", "spin"). */
  space: string;
  title: string;
  icon: string;
  /** "self" = this app itself, or the id of a linked app. */
  app: string;
  goal: string;
  goalLabel: string;
  kind: GoalKind;
  target: number;
  coins: number;
  /** What Go opens: usually the other app's bot link, e.g. https://t.me/SomeBot/app */
  link: string;
  enabled: boolean;
}

export interface TaskLinkConfig {
  apps: LinkedApp[];
  tasks: AppTask[];
}

export interface AppTaskView {
  id: string;
  title: string;
  icon: string;
  coins: number;
  link: string;
  kind: GoalKind;
  target: number;
  goalLabel: string;
  appName: string;
  status: "new" | "started" | "done";
}

export type ClaimOutcome =
  | { done: true; coins: number }
  | { done: false; progress: number; target: number; message: string };

const MAX_APPS = 30;
const MAX_TASKS = 100;

const cleanId = (v: unknown, max = 40) => String(v ?? "").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, max);
const cleanText = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const int = (v: unknown, min: number, max: number, dflt: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
};

/** An app's web address without a trailing slash, or "" when it isn't a valid https address. */
export function cleanAppUrl(raw: unknown): string {
  let v = String(raw ?? "").trim();
  if (!v) return "";
  if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:") return "";
    return `${u.origin}`;
  } catch {
    return "";
  }
}

export function cleanLink(raw: unknown): string {
  let v = String(raw ?? "").trim().slice(0, 500);
  if (!v) return "";
  if (/^@[A-Za-z0-9_]{4,64}$/.test(v)) v = `https://t.me/${v.slice(1)}`;
  if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
  try {
    const u = new URL(v);
    return u.protocol === "https:" ? u.toString() : "";
  } catch {
    return "";
  }
}

export function normalizeTaskLinkConfig(raw: unknown, spaces: string[]): TaskLinkConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<TaskLinkConfig>;
  const apps: LinkedApp[] = [];
  const seenApps = new Set<string>(["self"]);
  for (const a of Array.isArray(r.apps) ? r.apps.slice(0, MAX_APPS) : []) {
    const id = cleanId((a as any)?.id);
    const url = cleanAppUrl((a as any)?.url);
    if (!id || !url || seenApps.has(id)) continue;
    seenApps.add(id);
    apps.push({ id, name: cleanText((a as any).name, 60) || url.replace(/^https:\/\//, ""), url });
  }
  const tasks: AppTask[] = [];
  const seen = new Set<string>();
  for (const t of Array.isArray(r.tasks) ? r.tasks.slice(0, MAX_TASKS) : []) {
    const id = cleanId((t as any)?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const app = cleanId((t as any).app) || "self";
    const space = spaces.includes(String((t as any).space)) ? String((t as any).space) : (spaces[0] ?? "main");
    tasks.push({
      id,
      space,
      title: cleanText((t as any).title, 80) || "App task",
      icon: cleanText((t as any).icon, 8) || "🎮",
      app: seenApps.has(app) ? app : "self",
      goal: cleanId((t as any).goal, 80),
      goalLabel: cleanText((t as any).goalLabel, 80),
      kind: (t as any).kind === "reach" ? "reach" : "count",
      target: int((t as any).target, 1, 1_000_000_000, 1),
      coins: int((t as any).coins, 0, 1_000_000_000, 0),
      link: cleanLink((t as any).link),
      enabled: (t as any).enabled !== false,
    });
  }
  return { apps, tasks };
}

export function newTaskLinkId(prefix = "t", now = Date.now()): string {
  return `${prefix}${now.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

/** "Games played in Spin: 10 more" or "Level in TapStar: reach 5". */
export function goalText(t: Pick<AppTask, "kind" | "target" | "goalLabel">): string {
  const n = t.target.toLocaleString("en-US");
  return t.kind === "reach" ? `${t.goalLabel}: reach ${n}` : `${t.goalLabel}: ${n} more`;
}
