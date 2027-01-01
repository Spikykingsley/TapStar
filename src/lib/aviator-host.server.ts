// Connects the TapStar Aviator space to TapStar: database calls, sign-in for both bots,
// the main app's settings, admin checks and Telegram messages.
// @ts-expect-error Cloudflare provides this module at runtime.
import { env as cloudflareEnv } from "cloudflare:workers";
import { createHmac } from "node:crypto";
import { normalizeAviator, cleanBotId, type AviatorConfig } from "./aviator";

/* ---------- Database (Supabase REST with the service key) ---------- */

function env(name: string): string {
  const cf = (cloudflareEnv ?? {}) as unknown as Record<string, unknown>;
  const v = cf[name] ?? (process.env as Record<string, string | undefined>)[name];
  return typeof v === "string" ? v.trim() : "";
}

export function playersReady(): boolean {
  return !!env("SUPABASE_URL") && !!env("SUPABASE_SERVICE_ROLE_KEY");
}

export async function sb(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}) {
  const url = env("SUPABASE_URL").replace(/\/+$/, "");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("The database is not connected (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).");
  const headers: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_")) headers["Authorization"] = `Bearer ${key}`;
  if (init.prefer) headers["Prefer"] = init.prefer;
  const res = await fetch(`${url}/rest/v1/${path.replace(/^\//, "")}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Database error ${res.status}: ${text.slice(0, 400)}`);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/* ---------- Settings ---------- */

/** What Aviator needs from the main TapStar settings. */
export interface AppConfig {
  ads: { enabled: boolean; adsgramEnabled: boolean; adsgramBlockId: string; partialPercent: number };
  payout: { depositWallet: string; mutagenPerTon: number };
  aviator?: AviatorConfig;
}

let cache: { at: number; aviator: unknown } | null = null;

async function readAviatorRow(): Promise<unknown> {
  if (cache && Date.now() - cache.at < 10_000) return cache.aviator;
  let aviator: unknown = null;
  try {
    const rows = (await sb("aviator_settings?id=eq.true&select=config")) as Array<{ config: unknown }> | null;
    aviator = rows?.[0]?.config ?? null;
  } catch {
    aviator = null; // table not created yet: defaults
  }
  cache = { at: Date.now(), aviator };
  return aviator;
}

export async function readConfig(): Promise<AppConfig> {
  const { getSettings } = await import("./settings.server");
  const s = (await getSettings()) as any;
  const aviator = await readAviatorRow();
  return {
    ads: {
      enabled: s.ads_enabled !== false,
      adsgramEnabled: s.ad_providers?.adsgram !== false,
      adsgramBlockId: String(s.adsgram_block_id ?? ""),
      // Must click: an ad without a confirmed tap pays nothing.
      partialPercent: 0,
    },
    payout: { depositWallet: "", mutagenPerTon: 0 },
    aviator: normalizeAviator(aviator),
  };
}

export async function readStoredConfig(): Promise<AppConfig> {
  cache = null;
  return readConfig();
}

export async function writeConfig(next: AppConfig): Promise<void> {
  await sb("aviator_settings?on_conflict=id", {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=minimal",
    body: { id: true, config: normalizeAviator(next.aviator), updated_at: new Date().toISOString() },
  });
  cache = null;
}

export function adPartialPercent(ads?: { partialPercent?: number } | null): number {
  const n = Number(ads?.partialPercent);
  return Number.isFinite(n) && n >= 0 ? Math.min(100, Math.floor(n)) : 0;
}

export function getActivePayoutChannel(_p?: unknown): string {
  return "";
}
export function getPayoutProofUrl(_p?: unknown): string {
  return "";
}
export function mutagenToTon(_amount: number, _rate: number): number {
  return 0;
}

/* ---------- Sign-in ---------- */

export interface TgUser {
  id: number;
  username?: string;
  first_name?: string;
}

const TG_PUBKEY = "e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d";

function b64urlToBytes(s: string) {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

/**
 * Checks a login signed by the Aviator bot. Telegram signs every Mini App login with its own
 * key, so only the bot's ID (set in Admin → Aviator) is needed, never its token.
 */
async function verifyOtherBot(initData: string, botId: string): Promise<TgUser | null> {
  if (!botId) return null;
  const params = new URLSearchParams(initData);
  const sig = params.get("signature");
  if (!sig) return null;
  const entries = [...params.entries()].filter(([k]) => k !== "hash" && k !== "signature").sort(([a], [b]) => a.localeCompare(b));
  const key = await crypto.subtle.importKey(
    "raw",
    Uint8Array.from(TG_PUBKEY.match(/../g)!.map((h) => parseInt(h, 16))),
    { name: "Ed25519" },
    false,
    ["verify"],
  );
  const check = `${botId}:WebAppData\n` + entries.map(([k, v]) => `${k}=${v}`).join("\n");
  const ok = await crypto.subtle.verify("Ed25519", key, b64urlToBytes(sig), new TextEncoder().encode(check));
  if (!ok) return null;
  const authDate = Number(params.get("auth_date") ?? 0);
  if (!authDate || Date.now() / 1000 - authDate > 86400) throw new Error("Telegram session expired. Close and reopen the app.");
  const u = JSON.parse(params.get("user") ?? "{}") as TgUser;
  return u?.id ? u : null;
}

/** A player from the Aviator bot, the main TapStar bot, or a TapStar browser login. */
export async function requireUser(initData: string | undefined): Promise<TgUser> {
  if (!initData) throw new Error("Open this app inside Telegram to play.");
  let mainError: unknown = null;
  if (!initData.startsWith("dev:") || process.env.NODE_ENV !== "production") {
    try {
      const { verifyInitData } = await import("./telegram.server");
      const v = verifyInitData(initData);
      return { id: Number(v.user.id), username: v.user.username, first_name: v.user.first_name };
    } catch (e) {
      mainError = e;
    }
  }
  const { aviator } = await readConfig();
  const ids = [...new Set([cleanBotId(aviator?.botId), cleanBotId(env("AVIATOR_BOT_ID"))].filter(Boolean))];
  for (const id of ids) {
    const u = await verifyOtherBot(initData, id);
    if (u) {
      if (!Number.isSafeInteger(u.id) || u.id <= 0) break;
      return u;
    }
  }
  if (!ids.length && initData.includes("signature=")) {
    throw new Error("This bot isn't connected yet. The admin needs to add the bot ID in Admin → Aviator.");
  }
  console.error("[aviator] login failed", mainError);
  throw new Error("Your Telegram login could not be verified. Close and reopen the app.");
}

/** Admin pages: the same check as the rest of TapStar's admin. */
export async function checkAdmin(_passcode: string, initData: string) {
  const { requireAdmin } = await import("./admin.server");
  await requireAdmin(initData);
}

/**
 * The Predictor bot is for TapStar admins only: a login from the Predictor bot (or the main
 * TapStar bot) must belong to someone in the admins table.
 */
export async function requirePredictorAdmin(initData: string | undefined): Promise<TgUser> {
  if (!initData || initData.startsWith("dev:")) throw new Error("Open the Predictor from its Telegram bot.");
  const { isAdminTelegramId } = await import("./settings.server");
  let u: TgUser | null = null;
  try {
    const { verifyInitData } = await import("./telegram.server");
    const v = verifyInitData(initData);
    u = { id: Number(v.user.id), username: v.user.username, first_name: v.user.first_name };
  } catch {
    u = null;
  }
  if (!u) {
    const { aviator } = await readConfig();
    const ids = [...new Set([cleanBotId(aviator?.predictorBotId), cleanBotId(env("PREDICTOR_BOT_ID"))].filter(Boolean))];
    if (!ids.length) throw new Error("The Predictor bot isn't connected yet. Add its bot ID in Admin → Aviator.");
    for (const id of ids) {
      u = await verifyOtherBot(initData, id);
      if (u) break;
    }
  }
  if (!u || !Number.isSafeInteger(u.id) || u.id <= 0) throw new Error("Your Telegram login could not be verified. Close and reopen the app.");
  if (!(await isAdminTelegramId(u.id))) throw new Error("Not authorized. The Predictor is for TapStar admins only.");
  return u;
}

/* ---------- Telegram ---------- */

/** Calls the main TapStar bot. */
export async function telegramCall(method: string, body: Record<string, unknown>): Promise<Response> {
  const token = env("TELEGRAM_BOT_TOKEN");
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set");
  return fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** Sends a message to every TapStar admin from the main bot. */
export async function notifyAdmins(text: string) {
  const rows = ((await sb("admins?select=telegram_id")) ?? []) as Array<{ telegram_id: number | string }>;
  for (const r of rows) {
    await telegramCall("sendMessage", { chat_id: Number(r.telegram_id), parse_mode: "HTML", text }).catch(() => null);
  }
}

/* ---------- Ads ---------- */

export const YMID_RE = /^aviator_\d{10,16}_[a-f0-9]{32}$/;

/** A Monetag ad session the server opened for this player. */
export async function monetagSession(ymid: string): Promise<{ owner: number; purpose: string } | null> {
  const rows = ((await sb(`aviator_ad_sessions?ymid=eq.${encodeURIComponent(ymid)}&select=telegram_id,purpose`)) ?? []) as Array<{
    telegram_id: number | string;
    purpose: string;
  }>;
  return rows[0] ? { owner: Number(rows[0].telegram_id), purpose: rows[0].purpose } : null;
}

/**
 * Monetag confirms taps with a postback (/monetag/postback). A session opened with
 * "Must click inside ad" on keeps must_click = true until Monetag reports a click for it,
 * so it pays nothing until then. Sessions without the click rule count once the ad ended.
 * Each session still pays only once (aviator_ad_uses).
 */
export async function monetagStatus(ymid: string, owner: number): Promise<"ok" | "watched" | "pending"> {
  const rows = ((await sb(`aviator_ad_sessions?ymid=eq.${encodeURIComponent(ymid)}&select=telegram_id,must_click`)) ?? []) as Array<{
    telegram_id: number | string;
    must_click: boolean;
  }>;
  const row = rows[0];
  if (!row || Number(row.telegram_id) !== owner) return "pending";
  return row.must_click ? "watched" : "ok";
}

/** Secret part of the Monetag postback URL, derived from the server key (never sent to players). */
export function monetagPostbackToken(): string {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!key) return "";
  return createHmac("sha256", key).update("tapstar-monetag-postback-v1").digest("hex").slice(0, 40);
}

export function sessionOldEnough(ymid: string, seconds: number): boolean {
  const t = Number(ymid.split("_")[1]);
  return Number.isFinite(t) && Date.now() - t >= seconds * 1000;
}

/** No Adsgram server confirmations in TapStar: sponsor tasks pay when the app reports them done. */
export function adsgramVerified(): boolean {
  return false;
}
export async function useAdsgramTask(_tg: number, _kind: string, _ref: string): Promise<boolean> {
  return true;
}

/* ---------- TON ---------- */

/** TapStar has no server wallet: the admin sends payouts and taps Mark paid. */
export function tonReady(): boolean {
  return false;
}
export async function sendTon(_to: string, _ton: number, _memo: string): Promise<string> {
  throw new Error("There's no server wallet. Send it yourself, then tap Mark paid.");
}

