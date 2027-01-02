// Admin → Wallets: players' connected and withdrawal TON wallets, with public balances and history.
// View only — only a wallet's owner can ever move its funds. Same file in every app.
import { useEffect, useMemo, useState } from "react";
import { adminWalletBalancesFn, adminWalletDetailsFn, adminWalletsFn } from "@/lib/wallets.functions";
import type { WalletBalance, WalletDetails, WalletRow, WalletsView } from "@/lib/wallets";

const box = "rounded-2xl border border-white/10 bg-white/5 p-3 space-y-2";
const input = "w-full rounded-lg border border-white/15 bg-black/30 px-2 py-1.5 text-sm";
const btn = "rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold disabled:opacity-40";
const primary = "rounded-lg bg-primary px-3 py-2 text-sm font-bold text-primary-foreground disabled:opacity-40";
const PAGE = 50;

type Filter = "all" | "connected" | "payout";

function short(a: string) {
  return `${a.slice(0, 6)}…${a.slice(-6)}`;
}
function fmtTon(n: number) {
  return n >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 0 }) : n.toLocaleString(undefined, { maximumFractionDigits: 4 });
}
function when(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString();
}
function playerLabel(p: WalletRow["players"][number]) {
  const name = p.first_name || p.username || "Player";
  return `${name}${p.username ? ` @${p.username}` : ""} · ${p.tg}`;
}

export function WalletsAdmin({ initData, passcode = "" }: { initData: string; passcode?: string }) {
  const [view, setView] = useState<WalletsView | null>(null);
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(0);
  const [balances, setBalances] = useState<Record<string, WalletBalance>>({});
  const [loadingBal, setLoadingBal] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, WalletDetails | string>>({});

  async function load() {
    setLoading(true);
    try {
      setView(await adminWalletsFn({ data: { initData, passcode } }));
      setMsg("");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initData, passcode]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase().replace(/^@/, "");
    return (view?.rows ?? []).filter((r) => {
      if (filter === "connected" && !r.connected) return false;
      if (filter === "payout" && !r.payout) return false;
      if (!term) return true;
      if (r.address.toLowerCase().includes(term) || r.raw.includes(term)) return true;
      return r.players.some(
        (p) => String(p.tg).includes(term) || p.username.toLowerCase().includes(term) || p.first_name.toLowerCase().includes(term),
      );
    });
  }, [view, q, filter]);

  useEffect(() => setPage(0), [q, filter]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice(page * PAGE, page * PAGE + PAGE);

  async function loadBalances() {
    const need = shown.map((r) => r.raw).filter((r) => !balances[r]);
    if (!need.length) return;
    setLoadingBal(true);
    try {
      const out = await adminWalletBalancesFn({ data: { initData, passcode, raws: need } });
      setBalances((b) => ({ ...b, ...Object.fromEntries(out.map((x) => [x.raw, x])) }));
      setMsg("");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingBal(false);
    }
  }

  async function toggle(r: WalletRow) {
    if (open === r.raw) return setOpen(null);
    setOpen(r.raw);
    if (details[r.raw] && typeof details[r.raw] !== "string") return;
    setDetails((d) => ({ ...d, [r.raw]: "Loading…" }));
    try {
      const out = await adminWalletDetailsFn({ data: { initData, passcode, raw: r.raw } });
      setDetails((d) => ({ ...d, [r.raw]: out }));
      setBalances((b) => ({ ...b, [r.raw]: out.balance }));
    } catch (e) {
      setDetails((d) => ({ ...d, [r.raw]: e instanceof Error ? e.message : String(e) }));
    }
  }

  function copy(text: string) {
    void navigator.clipboard?.writeText(text).catch(() => {});
  }

  const counts = useMemo(() => {
    const all = view?.rows ?? [];
    return { all: all.length, connected: all.filter((r) => r.connected).length, payout: all.filter((r) => r.payout).length };
  }, [view]);
  const loadedTotal = shown.reduce((s, r) => s + (balances[r.raw]?.ton ?? 0), 0);
  const anyLoaded = shown.some((r) => balances[r.raw]);

  return (
    <div className="space-y-3">
      <div className={box}>
        <p className="text-lg font-bold">Wallets</p>
        <p className="text-xs text-muted-foreground">
          TON wallets your players connected in {view?.appName ?? "the app"} or used for withdrawals, with their public balance and history.
          This is view only: only each wallet's owner can send funds from it.
        </p>
        {view?.setupNeeded && <p className="rounded-lg bg-amber-500/15 p-2 text-xs text-amber-200">{view.setupNeeded}</p>}
        {msg && <p className="rounded-lg bg-red-500/15 p-2 text-xs text-red-200">{msg}</p>}
        <input className={input} placeholder="Search name, @username, Telegram ID or address" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["all", `All (${counts.all})`],
              ["connected", `Connected (${counts.connected})`],
              ["payout", `Withdrawal (${counts.payout})`],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" className={`${btn} ${filter === k ? "bg-primary text-primary-foreground" : ""}`} onClick={() => setFilter(k)}>
              {label}
            </button>
          ))}
          <button type="button" className={btn} disabled={loading} onClick={() => void load()}>
            {loading ? "Loading…" : "Refresh"}
          </button>
        </div>
        <div className="flex items-center justify-between gap-2">
          <button type="button" className={primary} disabled={loadingBal || !shown.length} onClick={() => void loadBalances()}>
            {loadingBal ? "Checking balances…" : `Check balances (${shown.length} shown)`}
          </button>
          {anyLoaded && <span className="text-xs text-muted-foreground">Shown total: {fmtTon(loadedTotal)} TON</span>}
        </div>
      </div>

      {!view && !msg && <p className="text-center text-sm text-muted-foreground">Loading wallets…</p>}
      {view && !rows.length && (
        <p className="text-center text-sm text-muted-foreground">
          {counts.all ? "No wallet matches that search." : "No wallets yet. They appear here as players connect a wallet or request a withdrawal."}
        </p>
      )}

      {shown.map((r) => {
        const bal = balances[r.raw];
        const det = details[r.raw];
        return (
          <div key={r.raw} className={box}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                {r.players.map((p) => (
                  <p key={p.tg} className="truncate text-sm font-semibold">
                    {playerLabel(p)}
                  </p>
                ))}
                <p className="font-mono text-xs text-muted-foreground">{short(r.address)}</p>
              </div>
              <div className="shrink-0 text-right">
                {bal ? (
                  <p className="text-sm font-bold">{fmtTon(bal.ton)} TON</p>
                ) : (
                  <p className="text-xs text-muted-foreground">Balance not checked</p>
                )}
                {bal && bal.status !== "active" && <p className="text-[10px] text-muted-foreground">{bal.status === "nonexist" ? "Empty / not used yet" : bal.status}</p>}
              </div>
            </div>
            <div className="flex flex-wrap gap-1">
              {r.sources.map((s) => (
                <span key={s} className="rounded-full bg-white/10 px-2 py-0.5 text-[10px]">
                  {s}
                </span>
              ))}
            </div>
            {r.lastSeen && <p className="text-[10px] text-muted-foreground">Last seen {when(r.lastSeen)}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btn} onClick={() => void toggle(r)}>
                {open === r.raw ? "Hide details" : "Tokens & history"}
              </button>
              <button type="button" className={btn} onClick={() => copy(r.address)}>
                Copy address
              </button>
              <a className={btn} href={`https://tonviewer.com/${r.address}`} target="_blank" rel="noreferrer">
                Tonviewer
              </a>
            </div>
            {open === r.raw && (
              <div className="space-y-2 rounded-xl bg-black/20 p-2 text-xs">
                {typeof det === "string" || !det ? (
                  <p className="text-muted-foreground">{det ?? "Loading…"}</p>
                ) : (
                  <>
                    <p className="font-bold">Tokens</p>
                    {det.tokens.length ? (
                      det.tokens.slice(0, 15).map((t, i) => (
                        <p key={`${t.symbol}-${i}`} className="flex justify-between gap-2">
                          <span className="truncate">
                            {t.symbol}
                            {!t.verified && <span className="text-muted-foreground"> (unverified)</span>}
                          </span>
                          <span>
                            {fmtTon(t.amount)}
                            {t.usd != null && <span className="text-muted-foreground"> ≈ ${t.usd.toFixed(2)}</span>}
                          </span>
                        </p>
                      ))
                    ) : (
                      <p className="text-muted-foreground">No tokens.</p>
                    )}
                    <p className="pt-1 font-bold">Recent activity</p>
                    {det.events.length ? (
                      det.events.map((e, i) => (
                        <div key={i} className="border-t border-white/5 pt-1">
                          <p className="text-[10px] text-muted-foreground">
                            {new Date(e.time * 1000).toLocaleString()}
                            {e.pending ? " · pending" : ""}
                          </p>
                          {e.lines.map((l, j) => (
                            <p key={j} className={l.ok ? "" : "text-red-300"}>
                              {l.text}
                            </p>
                          ))}
                        </div>
                      ))
                    ) : (
                      <p className="text-muted-foreground">No activity yet.</p>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}

      {pages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button type="button" className={btn} disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            Previous
          </button>
          <span className="text-xs text-muted-foreground">
            Page {page + 1} of {pages}
          </span>
          <button type="button" className={btn} disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>
            Next
          </button>
        </div>
      )}
    </div>
  );
}
