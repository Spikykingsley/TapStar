// Admin → Wallets, server side. Same file in every app; app-specific parts live in ./wallets-host.server.
// Read-only: it lists public wallet addresses and looks up their public balance/history on TonAPI.
// Nothing here can send, sign or move funds — only the wallet's owner can do that.
import { host } from "./tasklink-host.server";
import { taskLinkDb as db } from "./tasklink.server";
import { walletHost } from "./wallets-host.server";
import { toFriendly, toRaw } from "./wallets-address";
import type { WalletBalance, WalletDetails, WalletEvent, WalletPlayer, WalletRow, WalletsView } from "./wallets";

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

function spaceName(space: string): string {
  return host.spaces.find((s) => s.id === space)?.name ?? host.appName;
}

/* ---------- Player side: remember the connected address ---------- */

export async function saveWallet(initData: string, space: string, address: string, walletApp: string): Promise<{ ok: boolean }> {
  const sp = host.spaces.some((s) => s.id === space) ? space : "main";
  const user = await host.user(sp, initData);
  const raw = toRaw(address);
  if (!raw) return { ok: false };
  await db("wallet_links?on_conflict=tg_id,address,space", {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=minimal",
    body: {
      tg_id: user.id,
      address: raw,
      space: sp,
      wallet_app: walletApp.slice(0, 60) || null,
      username: (user.username ?? "").slice(0, 64),
      first_name: (user.first_name ?? "").slice(0, 64),
      last_seen: new Date().toISOString(),
    },
  });
  return { ok: true };
}

/* ---------- Admin: list ---------- */

type LinkRow = { tg_id: number; address: string; space: string; username: string | null; first_name: string | null; last_seen: string };

export async function adminWallets(initData: string, passcode = ""): Promise<WalletsView> {
  await host.admin(initData, passcode);
  let setupNeeded: string | null = null;
  let links: LinkRow[] = [];
  try {
    links = ((await db("wallet_links?select=tg_id,address,space,username,first_name,last_seen&order=last_seen.desc&limit=20000")) ?? []) as LinkRow[];
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    if (/wallet_links/.test(m) && /(does not exist|schema cache|PGRST205|42P01)/.test(m)) {
      setupNeeded = "Run the wallets SQL in Supabase so the app can start saving connected wallets. Withdrawal addresses are shown below already.";
    } else throw e;
  }
  const payouts = await walletHost.payouts().catch(() => []);

  const byRaw = new Map<string, WalletRow & { _tg: Set<number> }>();
  const names = new Map<number, WalletPlayer>();
  const row = (raw: string) => {
    let r = byRaw.get(raw);
    if (!r) {
      r = { raw, address: toFriendly(raw), players: [], connected: false, payout: false, sources: [], lastSeen: null, _tg: new Set() };
      byRaw.set(raw, r);
    }
    return r;
  };
  const addPlayer = (r: WalletRow & { _tg: Set<number> }, tg: number, username?: string | null, first?: string | null) => {
    const tgId = Number(tg);
    if (!Number.isFinite(tgId)) return;
    r._tg.add(tgId);
    const known = names.get(tgId);
    if (!known || (!known.username && username) || (!known.first_name && first)) {
      names.set(tgId, { tg: tgId, username: username || known?.username || "", first_name: first || known?.first_name || "" });
    }
  };
  const addSource = (r: WalletRow, s: string) => {
    if (!r.sources.includes(s)) r.sources.push(s);
  };
  const later = (a: string | null, b: string | null | undefined) => (!b ? a : !a || b > a ? b : a);

  for (const l of links) {
    const raw = toRaw(l.address);
    if (!raw) continue;
    const r = row(raw);
    r.connected = true;
    addPlayer(r, l.tg_id, l.username, l.first_name);
    addSource(r, `Connected in ${spaceName(l.space)}`);
    r.lastSeen = later(r.lastSeen, l.last_seen);
  }
  for (const p of payouts) {
    const raw = toRaw(p.address);
    if (!raw) continue;
    const r = row(raw);
    r.payout = true;
    addPlayer(r, p.tg, p.username, p.first_name);
    addSource(r, p.source);
    r.lastSeen = later(r.lastSeen, p.at);
  }

  const missing = [...names.values()].filter((n) => !n.username && !n.first_name).map((n) => n.tg);
  if (missing.length) {
    const found = await walletHost.names(missing.slice(0, 2000)).catch(() => ({}) as Record<number, { username?: string; first_name?: string }>);
    for (const [tg, n] of Object.entries(found)) {
      const cur = names.get(Number(tg));
      if (cur) names.set(cur.tg, { ...cur, username: n.username ?? "", first_name: n.first_name ?? "" });
    }
  }

  const rows: WalletRow[] = [...byRaw.values()]
    .map(({ _tg, ...r }) => ({ ...r, players: [..._tg].map((tg) => names.get(tg) ?? { tg, username: "", first_name: "" }) }))
    .sort((a, b) => (b.lastSeen ?? "").localeCompare(a.lastSeen ?? ""));
  return { appName: host.appName, rows, tonapiKeySet: !!env("TONAPI_KEY"), setupNeeded };
}

/* ---------- Admin: public balances & history (TonAPI) ---------- */

async function tonapi(path: string, init: { method?: string; body?: unknown } = {}): Promise<any> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const key = env("TONAPI_KEY");
  if (key) headers["Authorization"] = `Bearer ${key}`;
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`https://tonapi.io/v2/${path}`, {
      method: init.method ?? "GET",
      headers,
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 1100 * (attempt + 1)));
      continue;
    }
    const text = await res.text();
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`TON lookup failed (${res.status}). Try again in a moment.`);
    return text ? JSON.parse(text) : null;
  }
  throw new Error("The TON lookup service is busy. Wait a few seconds and try again (adding a TONAPI_KEY makes this faster).");
}

function toBalance(raw: string, a: any): WalletBalance {
  return {
    raw,
    ton: a ? Number(a.balance ?? 0) / 1e9 : 0,
    status: a?.status ?? "nonexist",
    lastActivity: a?.last_activity ? Number(a.last_activity) : null,
    name: a?.name ?? null,
  };
}

export async function adminWalletBalances(initData: string, raws: string[], passcode = ""): Promise<WalletBalance[]> {
  await host.admin(initData, passcode);
  const list = [...new Set(raws.map((r) => toRaw(r)).filter((r): r is string => !!r))].slice(0, 100);
  if (!list.length) return [];
  const out = await tonapi("accounts/_bulk", { method: "POST", body: { account_ids: list } });
  const found = new Map<string, any>();
  for (const a of out?.accounts ?? []) {
    const r = toRaw(String(a.address ?? ""));
    if (r) found.set(r, a);
  }
  return list.map((r) => toBalance(r, found.get(r)));
}

export async function adminWalletDetails(initData: string, rawIn: string, passcode = ""): Promise<WalletDetails> {
  await host.admin(initData, passcode);
  const raw = toRaw(rawIn);
  if (!raw) throw new Error("That isn't a TON address.");
  const account = await tonapi(`accounts/${encodeURIComponent(raw)}`);
  const jettons = await tonapi(`accounts/${encodeURIComponent(raw)}/jettons?currencies=usd`).catch(() => null);
  const events = await tonapi(`accounts/${encodeURIComponent(raw)}/events?limit=20&subject_only=true`).catch(() => null);

  const tokens = ((jettons?.balances ?? []) as any[])
    .map((b) => {
      const dec = Number(b.jetton?.decimals ?? 9);
      const amount = Number(b.balance ?? 0) / 10 ** dec;
      const price = Number(b.price?.prices?.USD ?? NaN);
      return {
        symbol: String(b.jetton?.symbol ?? "?"),
        name: String(b.jetton?.name ?? ""),
        amount,
        usd: Number.isFinite(price) ? amount * price : null,
        verified: b.jetton?.verification === "whitelist",
      };
    })
    .filter((t) => t.amount > 0)
    .sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1));

  const evs: WalletEvent[] = ((events?.events ?? []) as any[]).map((e) => ({
    time: Number(e.timestamp ?? 0),
    pending: !!e.in_progress,
    lines: ((e.actions ?? []) as any[]).map((a) => ({
      type: String(a.type ?? ""),
      text: String(a.simple_preview?.description ?? a.type ?? ""),
      value: String(a.simple_preview?.value ?? ""),
      ok: a.status === "ok",
    })),
  }));

  return { balance: toBalance(raw, account), tokens, events: evs };
}
