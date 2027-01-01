import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Copy, RefreshCw, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { readWebSession } from "@/hooks/useTelegram";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  adminAddTurtlePlayerFn,
  adminFindTurtlePlayersFn,
  adminGetArcade,
  adminSaveArcade,
  adminArcadeTasks,
  adminArcadeAdjust,
  adminArcadeDecide,
  adminArcadeLastWalletFn,
  adminArcadePlayerInfo,
  adminArcadePlayersList,
  adminArcadeSetNamePermission,
  adminArcadeSetMultiWithdrawalPermission,
  adminArcadeWithdrawForFn,
  adminArcadeWeeks,
  adminArcadeAwardWeekFn,
} from "@/lib/arcade.functions";
import type { ArcadePlayerSort, TurtlePlayerPick } from "@/lib/arcade.server";
import {
  ARCADE_GAME_IDS,
  ARCADE_GAME_INFO,
  MAX_ADS_PER_PLAY,
  adsgramBlockKind,
  cleanAdsgramRewardBlock,
  cleanMonetagZone, cleanRewardKey,
  cleanChannel,
  cleanBotId,
  cleanTaskBlock,
  newTaskId,
  taskChat,
  type ArcadeTask,
  coinsToTon,
  fmtCoins,
  challengeWin,
  scoreCoins,
  normalizeArcade,
  type ArcadeConfig,
  type ArcadeGameId,
} from "@/lib/arcade";

function tgInit(): string {
  if (typeof window === "undefined") return "";
  return (window as any).Telegram?.WebApp?.initData || readWebSession() || "";
}

function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border bg-card/70 p-4 shadow-sm backdrop-blur ${className}`}>{children}</section>;
}

type Data = Awaited<ReturnType<typeof adminGetArcade>>;
type Filter = "waiting" | "paid" | "rejected" | "all";

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold">{label}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

const num = (v: string) => Math.max(0, Math.floor(Number(v) || 0));

type Players = Awaited<ReturnType<typeof adminArcadePlayersList>>;
type Detail = Awaited<ReturnType<typeof adminArcadePlayerInfo>>;

const GAME_LABEL = (g: string) =>
  g === "bonus" ? "📺 Watch ads (coins)" : g in ARCADE_GAME_INFO ? `${ARCADE_GAME_INFO[g as ArcadeGameId].emoji} ${ARCADE_GAME_INFO[g as ArcadeGameId].name}` : g;

const when = (iso: string) => (iso ? new Date(iso).toLocaleString() : "—");

/** Add TapStar players to TapStar Arcade, and request a withdrawal for a player. */
function ArcadeWithdrawFor({ passcode, onErr, cfg, onDone }: { passcode: string; onErr: (e: unknown) => void; cfg: ArcadeConfig; onDone: () => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<TurtlePlayerPick[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [tgId, setTgId] = useState("");
  const [who, setWho] = useState<{ name: string; coins: number; inArcade: boolean } | null>(null);
  const [coins, setCoins] = useState("");
  const [wallet, setWallet] = useState("");

  const search = async () => {
    setBusy(true);
    try {
      setFound(await adminFindTurtlePlayersFn({ data: { passcode, initData: tgInit(), query } }));
    } catch (e) {
      onErr(e);
    } finally {
      setBusy(false);
    }
  };

  const add = async (p: TurtlePlayerPick) => {
    setBusy(true);
    try {
      const r = await adminAddTurtlePlayerFn({ data: { passcode, initData: tgInit(), tgId: p.tg_id } });
      toast.success(r.added ? `${r.name} is now in TapStar Arcade` : `${r.name} was already in TapStar Arcade`);
      setFound((l) => (l ?? []).map((x) => (x.tg_id === p.tg_id ? { ...x, inArcade: true, arcadeCoins: r.coins } : x)));
    } catch (e) {
      onErr(e);
    } finally {
      setBusy(false);
    }
  };

  const pick = async (id: number) => {
    setTgId(String(id));
    setWho(null);
    try {
      const r = await adminArcadeLastWalletFn({ data: { passcode, initData: tgInit(), tgId: id } });
      setWho({ name: r.name, coins: r.coins, inArcade: r.inArcade });
      if (r.wallet) setWallet(r.wallet);
    } catch (e) {
      onErr(e);
    }
  };

  const submit = async () => {
    const n = Math.floor(Number(coins));
    const ton = coinsToTon(n, cfg.coinsPerTon);
    if (!window.confirm(`Request ${fmtCoins(n)} coins = ${ton} TON for ${who?.name || `player ${tgId}`}? The coins come off their balance now.`)) return;
    setBusy(true);
    try {
      const r = await adminArcadeWithdrawForFn({ data: { passcode, initData: tgInit(), tgId: Number(tgId), coins: n, wallet } });
      toast.success(`Withdrawal of ${r.ton} TON for ${r.name} is waiting below. They have ${fmtCoins(r.left)} coins left.`);
      setCoins("");
      setWho((w) => (w ? { ...w, coins: r.left } : w));
      onDone();
    } catch (e) {
      onErr(e);
    } finally {
      setBusy(false);
    }
  };

  const n = Math.floor(Number(coins)) || 0;
  return (
    <Panel>
      <h3 className="mb-1 font-display text-lg">TapStar players & withdrawals</h3>
      <p className="mb-3 text-xs text-muted-foreground">
        Find a TapStar player, add them to TapStar Arcade, or request a withdrawal for them. A withdrawal you request takes the coins off their
        balance and waits under Withdrawals for you to approve.
      </p>
      <div className="flex gap-2">
        <Input placeholder="Name, @username or Telegram ID" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void search()} />
        <Button size="sm" disabled={busy} onClick={search}>
          Search
        </Button>
      </div>
      {found && (
        <ul className="mt-3 space-y-2">
          {found.length === 0 && <li className="text-sm text-muted-foreground">No TapStar players found.</li>}
          {found.map((p) => (
            <li key={p.tg_id} className="flex items-center justify-between gap-2 rounded-xl border border-border p-2 text-sm">
              <div className="min-w-0">
                <p className="truncate font-semibold">
                  {p.name} {p.username && <span className="font-normal text-muted-foreground">@{p.username}</span>}
                </p>
                <p className="text-xs text-muted-foreground">
                  <code>{p.tg_id}</code> · {p.inArcade ? `In Arcade · ${fmtCoins(p.arcadeCoins)} coins` : "Not in Arcade yet"}
                </p>
              </div>
              {p.inArcade ? (
                <Button size="sm" variant="secondary" onClick={() => void pick(p.tg_id)}>
                  Withdraw for
                </Button>
              ) : (
                <Button size="sm" disabled={busy} onClick={() => void add(p)}>
                  Add to Arcade
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 space-y-2 border-t border-border pt-3">
        <p className="text-sm font-semibold">Request a withdrawal for a player</p>
        <Input
          placeholder="Telegram ID"
          inputMode="numeric"
          value={tgId}
          onChange={(e) => {
            setTgId(e.target.value.replace(/[^0-9-]/g, ""));
            setWho(null);
          }}
          onBlur={() => tgId && !who && void pick(Number(tgId))}
        />
        {who && (
          <p className="text-xs text-muted-foreground">
            {who.inArcade ? (
              <>
                {who.name} · <b>{fmtCoins(who.coins)} coins</b> = {coinsToTon(who.coins, cfg.coinsPerTon)} TON
              </>
            ) : (
              "This player isn't in TapStar Arcade yet. Add them first."
            )}
          </p>
        )}
        <div className="flex gap-2">
          <Input placeholder={`Coins (min ${fmtCoins(cfg.minWithdrawCoins)})`} inputMode="numeric" value={coins} onChange={(e) => setCoins(e.target.value.replace(/\D/g, ""))} />
          {who?.inArcade && (
            <Button size="sm" variant="secondary" onClick={() => setCoins(String(Math.floor(who.coins)))}>
              Max
            </Button>
          )}
        </div>
        <Input placeholder="TON wallet address" value={wallet} onChange={(e) => setWallet(e.target.value.trim())} />
        {n > 0 && <p className="text-xs text-muted-foreground">= {coinsToTon(n, cfg.coinsPerTon)} TON</p>}
        <Button className="w-full" disabled={busy || !tgId || !n || !wallet || who?.inArcade === false} onClick={submit}>
          Request withdrawal
        </Button>
      </div>
    </Panel>
  );
}

function ArcadePlayers({ passcode, onErr, cfg }: { passcode: string; onErr: (e: unknown) => void; cfg: ArcadeConfig }) {
  const [sort, setSort] = useState<ArcadePlayerSort>(() => {
    try {
      return (localStorage.getItem("arcade_admin_sort") as ArcadePlayerSort) || "newest";
    } catch {
      return "newest";
    }
  });
  const [query, setQuery] = useState("");
  const [list, setList] = useState<Players | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async (s: ArcadePlayerSort = sort, q = query) => {
    setLoading(true);
    try {
      setList(await adminArcadePlayersList({ data: { passcode, initData: tgInit(), sort: s, query: q } }));
    } catch (e) {
      onErr(e);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = async (id: number) => {
    if (open === id) {
      setOpen(null);
      return;
    }
    setOpen(id);
    setDetail(null);
    try {
      setDetail(await adminArcadePlayerInfo({ data: { passcode, initData: tgInit(), tgId: id } }));
    } catch (e) {
      onErr(e);
      setOpen(null);
    }
  };

  const sorts: Array<[ArcadePlayerSort, string]> = [
    ["newest", "Newest"],
    ["oldest", "Oldest"],
    ["active", "Last active"],
    ["coins", "Most coins"],
    ["name", "A–Z"],
  ];

  return (
    <Panel>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="font-display text-lg">👥 Players</h3>
        <Button size="sm" variant="secondary" onClick={() => load()} disabled={loading}>
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {sorts.map(([k, label]) => (
          <Button
            key={k}
            size="sm"
            variant={sort === k ? "default" : "secondary"}
            onClick={() => {
              setSort(k);
              try {
                localStorage.setItem("arcade_admin_sort", k);
              } catch {}
              void load(k);
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <form
        className="mb-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void load(sort, query);
        }}
      >
        <Input placeholder="Search name, @username or Telegram ID" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Button size="sm" type="submit" disabled={loading}>
          Search
        </Button>
      </form>
      {!list ? (
        <p className="text-sm text-muted-foreground">Loading players…</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">No players found.</p>
      ) : (
        <ul className="space-y-2">
          {list.map((p) => (
            <li key={p.tg_id} className="rounded-xl border border-border text-sm">
              <button className="w-full p-3 text-left" onClick={() => toggle(p.tg_id)}>
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate font-semibold">
                    {p.name} {p.username && <span className="text-muted-foreground">@{p.username}</span>}
                  </span>
                  <span className="shrink-0 font-bold">🪙 {fmtCoins(p.coins)}</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                  <span>
                    <code>{p.tg_id}</code>
                  </span>
                  <span>📺 {p.adsToday} ads 24h</span>
                  <span>🎮 {p.playsToday} plays today</span>
                  {p.adsInProgress > 0 && <span className="text-amber-500">⏳ {p.adsInProgress} ad(s) toward next play</span>}
                  <span>Joined {p.joined ? new Date(p.joined).toLocaleDateString() : "—"}</span>
                </div>
              </button>
              {open === p.tg_id && (
                <div className="space-y-3 border-t border-border p-3 text-xs">
                  {!detail ? (
                    <p className="text-muted-foreground">Loading…</p>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/40 p-3">
                        <div className="min-w-0">
                          <p className="font-semibold">Allow custom withdrawal proof name</p>
                          <p className="text-muted-foreground">Only enabled players can enter a display name when requesting a withdrawal.</p>
                        </div>
                        <Switch
                          checked={detail.player.allowWithdrawalNameChange}
                          onCheckedChange={async (enabled) => {
                            try {
                              await adminArcadeSetNamePermission({ data: { passcode, initData: tgInit(), tgId: p.tg_id, enabled } });
                              setDetail((d) => d ? { ...d, player: { ...d.player, allowWithdrawalNameChange: enabled } } : d);
                              toast.success(enabled ? "Player can now choose a payout proof name" : "Custom payout proof name disabled");
                              void load();
                            } catch (e) {
                              onErr(e);
                            }
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/40 p-3">
                        <div className="min-w-0">
                          <p className="font-semibold">Allow multiple withdrawal requests</p>
                          <p className="text-muted-foreground">This selected player can submit another withdrawal while earlier requests are still awaiting approval. Each request still deducts its own coins and is reviewed separately.</p>
                        </div>
                        <Switch
                          checked={detail.player.allowMultipleWithdrawals}
                          onCheckedChange={async (enabled) => {
                            try {
                              await adminArcadeSetMultiWithdrawalPermission({ data: { passcode, initData: tgInit(), tgId: p.tg_id, enabled } });
                              setDetail((d) => d ? { ...d, player: { ...d.player, allowMultipleWithdrawals: enabled } } : d);
                              toast.success(enabled ? "Multiple withdrawal requests enabled for this player" : "Multiple withdrawal requests disabled for this player");
                              void load();
                            } catch (e) {
                              onErr(e);
                            }
                          }}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-lg bg-muted/40 p-2">Balance: <b>{fmtCoins(detail.player.coins)}</b> (≈ {coinsToTon(detail.player.coins, cfg.coinsPerTon)} TON)</div>
                        <div className="rounded-lg bg-muted/40 p-2">Won in total: <b>{fmtCoins(detail.player.totalWon)}</b></div>
                        <div className="rounded-lg bg-muted/40 p-2">Withdrawn: <b>{fmtCoins(detail.player.totalWithdrawn)}</b></div>
                        <div className="rounded-lg bg-muted/40 p-2">Plays in total: <b>{fmtCoins(detail.player.totalPlays)}</b></div>
                        <div className="rounded-lg bg-muted/40 p-2">Ads watched: <b>{fmtCoins(detail.ads.total)}{detail.ads.capped ? "+" : ""}</b> · 24h: <b>{detail.ads.today}</b></div>
                        <div className="rounded-lg bg-muted/40 p-2">Watch ads for coins today: <b>{detail.player.bonusToday}</b></div>
                        <div className="col-span-2 rounded-lg bg-muted/40 p-2">
                          🎯 Challenge: <b>{fmtCoins(detail.player.topPlays)}</b> plays · played <b>{fmtCoins(detail.player.topStaked)}</b> · won <b>{fmtCoins(detail.player.topWon)}</b>
                        </div>
                        <div className="rounded-lg bg-muted/40 p-2">Joined: {when(detail.player.joined)}</div>
                        <div className="rounded-lg bg-muted/40 p-2">Last active: {when(detail.player.lastSeen)}</div>
                      </div>
                      <div>
                        <p className="mb-1 font-semibold">Per game</p>
                        <div className="space-y-1">
                          {ARCADE_GAME_IDS.map((g) => (
                            <div key={g} className="flex justify-between rounded bg-muted/30 px-2 py-1">
                              <span>{GAME_LABEL(g)}</span>
                              <span>
                                {detail.playsTodayByGame[g] ?? 0} plays today · {detail.ads.byGame[g]?.today ?? 0} ads 24h · {detail.ads.byGame[g]?.total ?? 0} ads total
                                {(detail.state.ads[g] ?? 0) > 0 && <b className="text-amber-500"> · {detail.state.ads[g]} waiting</b>}
                              </span>
                            </div>
                          ))}
                          <div className="flex justify-between rounded bg-muted/30 px-2 py-1">
                            <span>{GAME_LABEL("bonus")}</span>
                            <span>
                              {detail.ads.byGame["bonus"]?.today ?? 0} ads 24h · {detail.ads.byGame["bonus"]?.total ?? 0} total
                            </span>
                          </div>
                        </div>
                      </div>
                      {detail.ads.recent.length > 0 && (
                        <div>
                          <p className="mb-1 font-semibold">Latest ads</p>
                          <ul className="space-y-0.5 text-muted-foreground">
                            {detail.ads.recent.map((a, i) => (
                              <li key={i} className="flex justify-between">
                                <span>{GAME_LABEL(a.game)}</span>
                                <span>{when(a.created_at)}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <div>
                        <p className="mb-1 font-semibold">Withdrawals</p>
                        {detail.withdrawals.length === 0 ? (
                          <p className="text-muted-foreground">None yet.</p>
                        ) : (
                          <ul className="space-y-0.5">
                            {detail.withdrawals.map((w) => (
                              <li key={w.id} className="flex justify-between">
                                <span>
                                  {Number(w.ton)} TON · {fmtCoins(Number(w.coins))} coins
                                </span>
                                <span className="uppercase text-muted-foreground">{w.status}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {list && list.length >= 100 && <p className="mt-2 text-xs text-muted-foreground">Showing the first 100. Search to find someone else.</p>}
    </Panel>
  );
}

export function ArcadeAdminPanel({ passcode, onErr }: { passcode: string; onErr: (e: unknown) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [cfg, setCfg] = useState<ArcadeConfig | null>(null);
  const [filter, setFilter] = useState<Filter>("waiting");
  const [busy, setBusy] = useState(false);
  const [txFor, setTxFor] = useState<Record<number, string>>({});
  const [postFor, setPostFor] = useState<Record<number, boolean>>({});
  const [adjId, setAdjId] = useState("");
  const [adjAmt, setAdjAmt] = useState("");

  const load = async (f: Filter = filter) => {
    try {
      const d = await adminGetArcade({ data: { passcode, initData: tgInit(), status: f } });
      setData(d);
      setCfg((c) => c ?? normalizeArcade(d.config));
    } catch (e) {
      onErr(e);
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!cfg || !data) return <Panel><p className="text-sm text-muted-foreground">Loading TapStar Arcade…</p></Panel>;

  const patch = (p: Partial<ArcadeConfig>) => setCfg({ ...cfg, ...p });
  const patchGame = (id: ArcadeGameId, p: Partial<ArcadeConfig["games"][ArcadeGameId]>) => setCfg({ ...cfg, games: { ...cfg.games, [id]: { ...cfg.games[id], ...p } } });
  const appUrl = typeof window !== "undefined" ? `${window.location.origin}/arcade` : "/arcade";
  const postbackUrl =
    typeof window !== "undefined" && data?.monetagPostbackToken
      ? `${window.location.origin}/monetag/postback?token=${data.monetagPostbackToken}&ymid={ymid}&event_type={event_type}&reward_event_type={reward_event_type}&telegram_id={telegram_id}`
      : "";

  const save = async () => {
    setBusy(true);
    try {
      const r = await adminSaveArcade({ data: { passcode, initData: tgInit(), arcade: cfg } });
      setCfg(normalizeArcade(r.config));
      toast.success("TapStar Arcade settings saved");
    } catch (e) {
      onErr(e);
    } finally {
      setBusy(false);
    }
  };

  const decide = async (id: number, action: "pay" | "paid" | "reject") => {
    let note = "";
    if (action === "reject") {
      note = window.prompt("Reason for the player (optional):") ?? "";
    } else if (action === "pay" && !window.confirm("Send this TON now from the server wallet?")) return;
    setBusy(true);
    try {
      await adminArcadeDecide({
        data: {
          passcode,
          initData: tgInit(),
          id,
          action,
          txHash: txFor[id] ?? "",
          note,
          post: action === "reject" ? undefined : (postFor[id] ?? cfg.proofs.postToChannel),
        },
      });
      toast.success(action === "reject" ? "Rejected, coins returned to the player" : "Marked as paid");
      await load();
    } catch (e) {
      onErr(e);
    } finally {
      setBusy(false);
    }
  };

  const adjust = async () => {
    setBusy(true);
    try {
      const r = await adminArcadeAdjust({ data: { passcode, initData: tgInit(), tgId: Number(adjId), delta: Math.trunc(Number(adjAmt)) } });
      toast.success(`${r.name} now has ${fmtCoins(r.coins)} coins`);
      setAdjAmt("");
    } catch (e) {
      onErr(e);
    } finally {
      setBusy(false);
    }
  };

  const copy = (t: string) => {
    void navigator.clipboard?.writeText(t);
    toast.success("Copied");
  };

  const st = data.overview?.stats;
  const list = data.overview?.list ?? [];

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl">🎰 TapStar Arcade</h2>
          <Button size="sm" variant="secondary" onClick={() => load()} disabled={busy}>
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
        {data.dbError ? (
          <p className="mt-2 rounded-lg bg-destructive/15 p-3 text-sm">{data.dbError}</p>
        ) : (
          st && (
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-lg bg-muted/40 p-2">👥 Players: <b>{fmtCoins(st["players"] ?? 0)}</b></div>
              <div className="rounded-lg bg-muted/40 p-2">🔥 Active 24h: <b>{fmtCoins(st["active_today"] ?? 0)}</b></div>
              <div className="rounded-lg bg-muted/40 p-2">📺 Ads 24h: <b>{fmtCoins(st["ads_today"] ?? 0)}</b></div>
              <div className="rounded-lg bg-muted/40 p-2">🪙 Coins held: <b>{fmtCoins(st["coins_held"] ?? 0)}</b> (≈ {coinsToTon(Number(st["coins_held"] ?? 0), cfg.coinsPerTon)} TON)</div>
              <div className="rounded-lg bg-muted/40 p-2">⏳ Waiting: <b>{st["pending"] ?? 0}</b> ({Number(st["pending_ton"] ?? 0)} TON)</div>
              <div className="rounded-lg bg-muted/40 p-2">✅ Paid: <b>{Number(st["paid_ton"] ?? 0)} TON</b></div>
              <div className="rounded-lg bg-muted/40 p-2">💎 Bought: <b>{Number(st["deposit_ton"] ?? 0)} TON</b> ({Number(st["deposits_today"] ?? 0)} today)</div>
              <div className="rounded-lg bg-muted/40 p-2">
                🎯 Challenge: <b>{fmtCoins(st["top_staked"] ?? 0)}</b> played · <b>{fmtCoins(st["top_won"] ?? 0)}</b> won
                {Number(st["top_staked"] ?? 0) > 0 && <> · kept {fmtCoins(Number(st["top_staked"]) - Number(st["top_won"] ?? 0))}</>}
              </div>
              {data.overview?.referrals ? (
                <div className="col-span-2 rounded-lg bg-muted/40 p-2">
                  👥 Invites: <b>{fmtCoins(data.overview.referrals.invited)}</b> joined · <b>{fmtCoins(data.overview.referrals.active)}</b> active ·{" "}
                  <b>{fmtCoins(data.overview.referrals.paid_coins)}</b> coins paid ({fmtCoins(data.overview.referrals.topup_coins)} from top-ups)
                </div>
              ) : (
                <div className="col-span-2 rounded-lg bg-amber-500/15 p-2 text-xs">
                  Invite friends needs the TapStar Arcade SQL (<code>supabase/migrations/20261229150000_arcade.sql</code>). Run it in the Supabase SQL Editor.
                </div>
              )}
            </div>
          )
        )}
      </Panel>

      {!data.dbError && <ArcadePlayers passcode={passcode} onErr={onErr} cfg={cfg} />}

      {!data.dbError && <ArcadeWithdrawFor passcode={passcode} onErr={onErr} cfg={cfg} onDone={() => void load()} />}

      <Panel>
        <h3 className="mb-2 font-display text-lg">Withdrawals</h3>
        <div className="mb-3 flex flex-wrap gap-2">
          {(["waiting", "paid", "rejected", "all"] as const).map((f) => (
            <Button
              key={f}
              size="sm"
              variant={filter === f ? "default" : "secondary"}
              onClick={() => {
                setFilter(f);
                void load(f);
              }}
            >
              {f === "waiting" ? "Waiting" : f === "paid" ? "Paid" : f === "rejected" ? "Rejected" : "All"}
            </Button>
          ))}
        </div>
        {list.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing here.</p>
        ) : (
          <ul className="space-y-3">
            {list.map((w) => (
              <li key={w.id} className="space-y-2 rounded-xl border border-border p-3 text-sm">
                <div className="flex items-center justify-between">
                  <b>{Number(w.ton)} TON</b>
                  <span className="text-xs uppercase text-muted-foreground">{w.status}</span>
                </div>
                <p>
                  {w.first_name || "Player"} {w.username ? `@${w.username}` : ""} · <code>{w.tg_id}</code>
                </p>
                <p className="text-xs text-muted-foreground">
                  {fmtCoins(Number(w.coins))} coins · {new Date(w.created_at).toLocaleString()}
                </p>
                <button className="flex items-center gap-1 break-all text-left font-mono text-xs text-primary" onClick={() => copy(w.wallet)}>
                  {w.wallet} <Copy className="h-3 w-3 shrink-0" />
                </button>
                {w.tx_hash && (
                  <a className="block text-xs underline" href={`https://tonviewer.com/transaction/${w.tx_hash}`} target="_blank" rel="noreferrer">
                    View payment
                  </a>
                )}
                {w.note && <p className="text-xs text-muted-foreground">Note: {w.note}</p>}
                {w.status === "pending" && (
                  <div className="space-y-2 pt-1">
                    <label className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs">
                      <span>Post to group & channel when paid</span>
                      <Switch
                        checked={postFor[w.id] ?? cfg.proofs.postToChannel}
                        onCheckedChange={(v) => setPostFor({ ...postFor, [w.id]: v })}
                      />
                    </label>
                    {data.overview?.hotWallet && (
                      <Button size="sm" className="w-full" disabled={busy} onClick={() => decide(w.id, "pay")}>
                        Approve & send {Number(w.ton)} TON now
                      </Button>
                    )}
                    <p className="text-xs text-muted-foreground">Approve manually after you send the payment. The transaction hash is optional; paste it if you have one.</p>
                    <div className="flex gap-2">
                      <Input placeholder="Tx hash (optional)" value={txFor[w.id] ?? ""} onChange={(e) => setTxFor({ ...txFor, [w.id]: e.target.value })} />
                      <Button size="sm" variant="secondary" disabled={busy} onClick={() => decide(w.id, "paid")}>
                        Approve & mark paid
                      </Button>
                    </div>
                    <Button size="sm" variant="destructive" className="w-full" disabled={busy} onClick={() => decide(w.id, "reject")}>
                      Reject & return coins
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {!data.overview?.hotWallet && (
          <p className="mt-3 text-xs text-muted-foreground">
            The server wallet isn't set up, so send each payment yourself from your wallet, then tap Mark paid.
          </p>
        )}
      </Panel>

      <Panel>
        <h3 className="mb-3 font-display text-lg">Bot & setup</h3>
        <div className="space-y-3">
          <Row label="TapStar Arcade on" hint="Off: players see a short 'be right back' screen.">
            <Switch checked={cfg.enabled} onCheckedChange={(enabled) => patch({ enabled })} />
          </Row>
          <div>
            <p className="text-sm font-semibold">Name</p>
            <Input value={cfg.name} onChange={(e) => patch({ name: e.target.value })} />
          </div>
          <div>
            <p className="text-sm font-semibold">Arcade bot ID</p>
            <p className="text-xs text-muted-foreground">The number before the ":" in the bot's token from BotFather. Never paste the whole token.</p>
            <Input value={cfg.botId} inputMode="numeric" placeholder="e.g. 7123456789" onChange={(e) => patch({ botId: cleanBotId(e.target.value.split(":")[0]) || e.target.value.replace(/\D/g, "") })} />
          </div>
          <div>
            <p className="text-sm font-semibold">Arcade bot username</p>
            <Input value={cfg.botUsername} placeholder="TapStarArcadeBot" onChange={(e) => patch({ botUsername: e.target.value.replace(/^@/, "") })} />
          </div>
          <div>
            <p className="text-sm font-semibold">Mini App link for BotFather</p>
            <button className="flex items-center gap-1 break-all text-left font-mono text-xs text-primary" onClick={() => copy(appUrl)}>
              {appUrl} <Copy className="h-3 w-3 shrink-0" />
            </button>
          </div>
          <Row
            label="Ad before every play"
            hint="On: play buttons say 'Watch ad & …' and need the ads you set per game below. Off: games are free to play and buttons don't mention ads."
          >
            <Switch checked={cfg.requireAd} onCheckedChange={(requireAd) => patch({ requireAd })} />
          </Row>
          <Row
            label="Must click inside ad"
            hint="On: an ad pays only after a tap inside it; no tap, no coins. Monetag: its server confirms the tap (set the postback URL below in Monetag). Adsgram: a tap is seen when the player leaves the app to open the ad. Note: Adsgram's rules don't allow requiring taps."
          >
            <Switch checked={cfg.requireAdClick} onCheckedChange={(requireAdClick) => patch({ requireAdClick })} />
          </Row>
          {cfg.requireAdClick && (
            <div>
              <p className="text-sm font-semibold">Monetag postback URL</p>
              <p className="text-xs text-muted-foreground">
                Paste this in Monetag → your SDK zone → Postback URL. Without it, Monetag can't confirm taps and Must click ads won't pay. Keep it private.
              </p>
              {data?.monetagPostbackToken ? (
                <button className="flex items-center gap-1 break-all text-left font-mono text-xs text-primary" onClick={() => copy(postbackUrl)}>
                  {postbackUrl} <Copy className="h-3 w-3 shrink-0" />
                </button>
              ) : (
                <p className="text-xs text-destructive">The server key is missing, so the postback URL can't be made.</p>
              )}
            </div>
          )}
          <ArcadeAdNetworks cfg={cfg} patch={patch} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-sm font-semibold">Welcome coins</p>
              <Input value={cfg.welcomeBonus} inputMode="numeric" onChange={(e) => patch({ welcomeBonus: num(e.target.value) })} />
            </div>
            <div>
              <p className="text-sm font-semibold">Seconds between plays</p>
              <Input value={cfg.minGapSeconds} inputMode="numeric" onChange={(e) => patch({ minGapSeconds: num(e.target.value) })} />
            </div>
          </div>
        </div>
      </Panel>

      <Panel>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-lg">📺 Watch ads button</h3>
          <Switch checked={cfg.adReward.enabled} onCheckedChange={(enabled) => patch({ adReward: { ...cfg.adReward, enabled } })} />
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          A separate "Watch ads" card on the Play screen. Players choose to watch an ad and get coins for it. It's optional and never blocks a game, which is what
          Adsgram asks for. Shows only while ads are on in the main app.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-sm font-semibold">Coins per ad</p>
            <Input value={cfg.adReward.coins} inputMode="numeric" onChange={(e) => patch({ adReward: { ...cfg.adReward, coins: num(e.target.value) } })} />
            <p className="text-xs text-muted-foreground">= {(cfg.adReward.coins / cfg.coinsPerTon).toFixed(6)} TON</p>
          </div>
          <div>
            <p className="text-sm font-semibold">Ads per day (0 = no limit)</p>
            <Input value={cfg.adReward.dailyLimit} inputMode="numeric" onChange={(e) => patch({ adReward: { ...cfg.adReward, dailyLimit: num(e.target.value) } })} />
          </div>
          <div className="col-span-2">
            <p className="text-sm font-semibold">Ad cooldown (seconds)</p>
            <Input value={cfg.adReward.adsgramCooldownSeconds} inputMode="numeric" onChange={(e) => patch({ adReward: { ...cfg.adReward, adsgramCooldownSeconds: Math.min(86400, num(e.target.value)) } })} />
            <p className="text-xs text-muted-foreground">Wait between optional ads, on every network (Adsgram and Monetag). "Watch ads for coins" and "Game bonus" share one timer: after an ad in either one, both show a countdown until it ends. Set 0 to turn off. Ads needed before each play are not affected.</p>
          </div>
        </div>
      </Panel>

      <Panel>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-lg">🎁 Game bonus ads</h3>
          <Switch checked={cfg.playBonus.enabled} onCheckedChange={(enabled) => patch({ playBonus: { ...cfg.playBonus, enabled } })} />
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Separate from "Ad before every play". Players can choose to watch an ad for extra plays of the game they're on, on top of the game's daily plays. Shows
          only for games with a daily play limit, and only while Arcade has an ad network. With this and "Ad before every play" both off, players just play until
          their daily plays run out.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-sm font-semibold">Extra plays per ad</p>
            <Input value={cfg.playBonus.playsPerAd} inputMode="numeric" onChange={(e) => patch({ playBonus: { ...cfg.playBonus, playsPerAd: Math.max(1, num(e.target.value)) } })} />
          </div>
          <div>
            <p className="text-sm font-semibold">Bonus ads per day (0 = no limit)</p>
            <Input value={cfg.playBonus.dailyAds} inputMode="numeric" onChange={(e) => patch({ playBonus: { ...cfg.playBonus, dailyAds: num(e.target.value) } })} />
          </div>
        </div>
      </Panel>

      <ArcadeTasksAdmin cfg={cfg} patch={patch} passcode={passcode} onErr={onErr} />

      <Panel>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-lg">🎯 Challenge</h3>
          <Switch checked={cfg.topPrize.enabled} onCheckedChange={(enabled) => patch({ topPrize: { ...cfg.topPrize, enabled } })} />
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Players put in part of their balance instead of watching an ad. Reaching the game's target score pays what they put in times the multiplier; missing it
          keeps the coins. Set each game's target below.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-sm font-semibold">Smallest amount (coins)</p>
            <Input value={cfg.topPrize.minStake} inputMode="numeric" onChange={(e) => patch({ topPrize: { ...cfg.topPrize, minStake: Math.max(1, num(e.target.value)) } })} />
          </div>
          <div>
            <p className="text-sm font-semibold">Biggest amount (coins)</p>
            <Input value={cfg.topPrize.maxStake} inputMode="numeric" onChange={(e) => patch({ topPrize: { ...cfg.topPrize, maxStake: Math.max(1, num(e.target.value)) } })} />
            <p className="text-xs text-muted-foreground">= {coinsToTon(cfg.topPrize.maxStake, cfg.coinsPerTon)} TON</p>
          </div>
          <div>
            <p className="text-sm font-semibold">Win multiplier</p>
            <Input
              value={cfg.topPrize.multiplier}
              inputMode="decimal"
              onChange={(e) => patch({ topPrize: { ...cfg.topPrize, multiplier: Math.min(100, Math.max(1, Number(e.target.value.replace(",", ".")) || 1)) } })}
            />
            <p className="text-xs text-muted-foreground">2 = a win pays double what was put in.</p>
          </div>
          <div>
            <p className="text-sm font-semibold">Challenges per day (0 = no limit)</p>
            <Input value={cfg.topPrize.dailyLimit} inputMode="numeric" onChange={(e) => patch({ topPrize: { ...cfg.topPrize, dailyLimit: num(e.target.value) } })} />
            <p className="text-xs text-muted-foreground">All games together, per player.</p>
          </div>
        </div>
        <p className="mt-3 rounded-lg bg-muted/40 p-2 text-xs">
          Biggest possible win: <b>{fmtCoins(challengeWin(cfg, cfg.topPrize.maxStake))} coins</b> (≈ {coinsToTon(challengeWin(cfg, cfg.topPrize.maxStake), cfg.coinsPerTon)} TON). Skilled
          players can win Challenges often, so keep targets hard enough.
        </p>
      </Panel>

      <ArcadeLeaderboardAdmin cfg={cfg} patch={patch} passcode={passcode} onErr={onErr} />

      <Panel>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-lg">💎 Buy coins with TON</h3>
          <Switch checked={cfg.topup.enabled} onCheckedChange={(enabled) => patch({ topup: { ...cfg.topup, enabled } })} />
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Players pay TON from their wallet in Wallet → Buy coins. The coins are added on their own once the payment shows on the TON blockchain.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-sm font-semibold">Coins for 1 TON</p>
            <Input value={cfg.topup.coinsPerTon} inputMode="numeric" onChange={(e) => patch({ topup: { ...cfg.topup, coinsPerTon: Math.max(1, num(e.target.value)) } })} />
            {cfg.topup.coinsPerTon > cfg.coinsPerTon && (
              <p className="text-xs text-amber-600">Players get more coins per TON than withdrawals pay out ({fmtCoins(cfg.coinsPerTon)}).</p>
            )}
          </div>
          <div>
            <p className="text-sm font-semibold">Minimum TON</p>
            <Input value={cfg.topup.minTon} inputMode="decimal" onChange={(e) => patch({ topup: { ...cfg.topup, minTon: Number(e.target.value.replace(/[^0-9.]/g, "")) || 0 } })} />
          </div>
        </div>
        <div className="mt-3">
          <p className="text-sm font-semibold">TON wallet that receives payments</p>
          <p className="text-xs text-muted-foreground">Empty = the main app's deposit wallet.</p>
          <Input value={cfg.topup.wallet} placeholder="UQ…" onChange={(e) => patch({ topup: { ...cfg.topup, wallet: e.target.value.trim() } })} />
        </div>
        {(data.overview?.deposits?.length ?? 0) > 0 && (
          <div className="mt-3">
            <p className="mb-1 text-sm font-semibold">Recent payments</p>
            <ul className="space-y-1 text-xs">
              {data.overview!.deposits.map((d) => (
                <li key={d.memo} className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 p-2">
                  <span>
                    {d.first_name || "Player"} {d.username ? `@${d.username}` : ""} · <code>{d.tg_id}</code>
                  </span>
                  <span className="text-right">
                    <b>{Number(d.ton)} TON</b> → {fmtCoins(Number(d.coins))}
                    {d.tx_hash && (
                      <a className="ml-1 underline" href={`https://tonviewer.com/transaction/${d.tx_hash}`} target="_blank" rel="noreferrer">
                        tx
                      </a>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Panel>

      <Panel>
        <h3 className="mb-3 font-display text-lg">Coins & withdrawals</h3>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-sm font-semibold">Coins = 1 TON</p>
              <Input value={cfg.coinsPerTon} inputMode="numeric" onChange={(e) => patch({ coinsPerTon: Math.max(1, num(e.target.value)) })} />
            </div>
            <div>
              <p className="text-sm font-semibold">Minimum withdrawal (coins)</p>
              <Input value={cfg.minWithdrawCoins} inputMode="numeric" onChange={(e) => patch({ minWithdrawCoins: Math.max(1, num(e.target.value)) })} />
              <p className="text-xs text-muted-foreground">= {coinsToTon(cfg.minWithdrawCoins, cfg.coinsPerTon)} TON</p>
            </div>
          </div>
          <Row label="Withdrawals open">
            <Switch checked={cfg.withdrawEnabled} onCheckedChange={(withdrawEnabled) => patch({ withdrawEnabled })} />
          </Row>
        </div>
      </Panel>

      <Panel>
        <h3 className="mb-3 font-display text-lg">👥 Invite friends</h3>
        <div className="space-y-3">
          <Row label="Invite friends on" hint="Players get a Friends tab with their own invite link.">
            <Switch checked={cfg.referral.enabled} onCheckedChange={(enabled) => patch({ referral: { ...cfg.referral, enabled } })} />
          </Row>
          {!cfg.botUsername && (
            <p className="rounded-lg bg-amber-500/15 p-2 text-xs">Set the Arcade bot username above, or invite links can't be made.</p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-sm font-semibold">Friend's join bonus (coins)</p>
              <Input value={cfg.referral.friendBonus} inputMode="numeric" onChange={(e) => patch({ referral: { ...cfg.referral, friendBonus: num(e.target.value) } })} />
              <p className="text-xs text-muted-foreground">On top of the welcome bonus. 0 = none.</p>
            </div>
            <div>
              <p className="text-sm font-semibold">Plays to count as active</p>
              <Input value={cfg.referral.activePlays} inputMode="numeric" onChange={(e) => patch({ referral: { ...cfg.referral, activePlays: Math.max(1, num(e.target.value)) } })} />
            </div>
            <div>
              <p className="text-sm font-semibold">Inviter gets per active friend (coins)</p>
              <Input value={cfg.referral.activeBonus} inputMode="numeric" onChange={(e) => patch({ referral: { ...cfg.referral, activeBonus: num(e.target.value) } })} />
              <p className="text-xs text-muted-foreground">Paid once per friend. 0 = none.</p>
            </div>
            <div>
              <p className="text-sm font-semibold">Inviter's share of friend's top-ups (%)</p>
              <Input value={cfg.referral.topupPct} inputMode="numeric" onChange={(e) => patch({ referral: { ...cfg.referral, topupPct: Math.min(50, num(e.target.value)) } })} />
              <p className="text-xs text-muted-foreground">Of the coins the friend buys with TON. Max 50%. 0 = none.</p>
            </div>
          </div>
        </div>
      </Panel>

      <Panel>
        <h3 className="mb-3 font-display text-lg">🛡️ Payout proofs</h3>
        <div className="space-y-3">
          <Row label="Show payout proofs" hint="Master switch matching TapStar. Turn this OFF to hide the public proof banner and payout list everywhere.">
            <Switch checked={cfg.proofs.enabled} onCheckedChange={(enabled) => patch({ proofs: { ...cfg.proofs, enabled } })} />
          </Row>
          <Row label="Payout proof banner" hint="Shows 'Official Payout Proofs' with the channel link on the Play and Wallet screens.">
            <Switch checked={cfg.proofs.showBanner} onCheckedChange={(showBanner) => patch({ proofs: { ...cfg.proofs, showBanner } })} />
          </Row>
          <Row label="Public list of recent payouts" hint="Paid withdrawals with a short name, short wallet and Tonviewer link.">
            <Switch checked={cfg.proofs.showPublic} onCheckedChange={(showPublic) => patch({ proofs: { ...cfg.proofs, showPublic } })} />
          </Row>
          <Row label="Moving withdrawal ticker" hint="Show recent withdrawal requests scrolling across the top of the Arcade app. Names are masked; transaction hashes are never shown in this ticker.">
            <Switch checked={cfg.proofs.showTicker} onCheckedChange={(showTicker) => patch({ proofs: { ...cfg.proofs, showTicker } })} />
          </Row>
          <Row label="Coin name in the ticker" hint="Off: the ticker shows amounts only. On: it adds the name you type below after each amount (for example MUT).">
            <Switch checked={cfg.proofs.tickerUnitOn} onCheckedChange={(tickerUnitOn) => patch({ proofs: { ...cfg.proofs, tickerUnitOn } })} />
          </Row>
          {cfg.proofs.tickerUnitOn && (
            <div>
              <p className="text-sm font-semibold">Ticker coin name</p>
              <p className="text-xs text-muted-foreground">Shown after each amount in the moving ticker. Up to 16 characters.</p>
              <Input
                placeholder="MUT"
                maxLength={16}
                value={cfg.proofs.tickerUnit}
                onChange={(e) => patch({ proofs: { ...cfg.proofs, tickerUnit: e.target.value } })}
              />
            </div>
          )}
          <Row label="Post each payout to the channel" hint="Make the Arcade bot (or your main bot) an admin of the channel so it can post.">
            <Switch checked={cfg.proofs.postToChannel} onCheckedChange={(postToChannel) => patch({ proofs: { ...cfg.proofs, postToChannel } })} />
          </Row>
          <div>
            <p className="text-sm font-semibold">Payout proof channel</p>
            <p className="text-xs text-muted-foreground">Empty = the main app's payout channel.</p>
            <Input
              placeholder="@TapStarArcadePayouts or https://t.me/…"
              value={cfg.proofs.channel}
              onChange={(e) => patch({ proofs: { ...cfg.proofs, channel: e.target.value } })}
              onBlur={() => patch({ proofs: { ...cfg.proofs, channel: cleanChannel(cfg.proofs.channel) } })}
            />
            {cfg.proofs.channel && !cleanChannel(cfg.proofs.channel) && (
              <p className="mt-1 text-xs text-destructive">That doesn't look like a channel. Use @name or a t.me link.</p>
            )}
          </div>
        </div>
      </Panel>

      {ARCADE_GAME_IDS.map((id) => {
        const sc = cfg.scoring[id];
        const setSc = (p: Partial<typeof sc>) => patch({ scoring: { ...cfg.scoring, [id]: { ...sc, ...p } } });
        const unit = ARCADE_GAME_INFO[id].unit;
        const decimal = (v: string) => Math.max(0, Math.round((Number(v.replace(",", ".")) || 0) * 100) / 100);
        return (
          <Panel key={id}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-display text-lg">
                {ARCADE_GAME_INFO[id].emoji} {ARCADE_GAME_INFO[id].name}
              </h3>
              <Switch checked={cfg.games[id].enabled} onCheckedChange={(enabled) => patchGame(id, { enabled })} />
            </div>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-sm font-semibold">Plays per day (0 = no limit)</p>
                  <Input value={cfg.games[id].dailyLimit} inputMode="numeric" onChange={(e) => patchGame(id, { dailyLimit: num(e.target.value) })} />
                </div>
                <div>
                  <p className="text-sm font-semibold">Ads per play (1–{MAX_ADS_PER_PLAY})</p>
                  <Input
                    value={cfg.games[id].adsPerPlay}
                    inputMode="numeric"
                    onChange={(e) => patchGame(id, { adsPerPlay: Math.min(MAX_ADS_PER_PLAY, Math.max(1, num(e.target.value))) })}
                  />
                </div>
                <div>
                  <p className="text-sm font-semibold">Coins per point</p>
                  <Input value={sc.coinsPerPoint} inputMode="decimal" onChange={(e) => setSc({ coinsPerPoint: decimal(e.target.value) })} />
                  <p className="text-xs text-muted-foreground">One point = one of {unit}. Decimals allowed.</p>
                </div>
                <div>
                  <p className="text-sm font-semibold">Most coins per game</p>
                  <Input value={sc.maxCoins} inputMode="numeric" onChange={(e) => setSc({ maxCoins: num(e.target.value) })} />
                </div>
                <div>
                  <p className="text-sm font-semibold">Challenge target</p>
                  <Input value={sc.target} inputMode="numeric" onChange={(e) => setSc({ target: Math.max(1, num(e.target.value)) })} />
                  <p className="text-xs text-muted-foreground">Score needed to win a Challenge.</p>
                </div>
                <div>
                  <p className="text-sm font-semibold">Highest real score</p>
                  <Input value={sc.maxScore} inputMode="numeric" onChange={(e) => setSc({ maxScore: Math.max(1, num(e.target.value)) })} />
                </div>
                <div className="col-span-2">
                  <p className="text-sm font-semibold">Fastest real scoring (points per second)</p>
                  <Input value={sc.maxPointsPerSec} inputMode="decimal" onChange={(e) => setSc({ maxPointsPerSec: Math.max(0.1, decimal(e.target.value)) })} />
                  <p className="text-xs text-muted-foreground">Anti-cheat: scores higher than this, or reached faster than this, are refused and pay nothing.</p>
                </div>
              </div>
              <p className="rounded-lg bg-muted/40 p-2 text-xs">
                A score of {fmtCoins(sc.target)} pays <b>{fmtCoins(scoreCoins(cfg, id, sc.target))} coins</b> · the cap of {fmtCoins(sc.maxCoins)} coins ≈{" "}
                {coinsToTon(sc.maxCoins, cfg.coinsPerTon)} TON
              </p>
            </div>
          </Panel>
        );
      })}

      <Button className="w-full" onClick={save} disabled={busy}>
        Save TapStar Arcade settings
      </Button>

      <Panel>
        <h3 className="mb-2 font-display text-lg">Add or remove coins</h3>
        <div className="flex gap-2">
          <Input placeholder="Telegram ID" inputMode="numeric" value={adjId} onChange={(e) => setAdjId(e.target.value.replace(/\D/g, ""))} />
          <Input placeholder="+500 or -500" value={adjAmt} onChange={(e) => setAdjAmt(e.target.value.replace(/[^0-9-]/g, ""))} />
          <Button size="sm" disabled={busy || !adjId || !adjAmt} onClick={adjust}>
            Apply
          </Button>
        </div>
      </Panel>
    </div>
  );
}


/** Arcade's own ad blocks: an Adsgram Reward block and a Monetag zone, registered for the Arcade bot. */
function ArcadeAdNetworks({ cfg, patch }: { cfg: ArcadeConfig; patch: (p: Partial<ArcadeConfig>) => void }) {
  const [block, setBlock] = useState(cfg.adsgramBlockId);
  const [zone, setZone] = useState(cfg.monetagZoneId);
  const kind = adsgramBlockKind(block);
  const zoneOk = !zone.trim() || !!cleanMonetagZone(zone);
  const blockNote =
    kind === "reward"
      ? "✅ Reward block. Good for Arcade."
      : kind === "interstitial"
        ? "❌ This is an Interstitial block (int-…). Players can close it early, so it can't pay coins. Create a Reward block in Adsgram and paste its number."
        : kind === "task"
          ? "❌ This is a Task block (task-…). Task blocks go on the Tasks page, not Arcade. Create a Reward block and paste its number."
          : kind === "invalid"
            ? "❌ A Reward block ID is numbers only, e.g. 12345."
            : cfg.botId
              ? "Empty: no Adsgram on Arcade."
              : "Empty: Arcade borrows TapStar's Adsgram Reward block only while Arcade has no bot of its own.";
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <p className="text-sm font-bold">📺 Arcade ad networks</p>
      <p className="text-xs text-muted-foreground">
        Register Arcade as its own app on Adsgram and Monetag, then paste its IDs here. With no ID set, Arcade has no ads and games are free.
      </p>

      <div className="space-y-1">
        <p className="text-sm font-semibold">Adsgram Reward block ID</p>
        <Input
          value={block}
          placeholder="e.g. 12345"
          onChange={(e) => {
            setBlock(e.target.value);
            patch({ adsgramBlockId: cleanAdsgramRewardBlock(e.target.value) });
          }}
        />
        <p className={`text-xs ${kind === "reward" ? "text-emerald-500" : kind === "empty" ? "text-muted-foreground" : "text-rose-500"}`}>{blockNote}</p>
      </div>

      <div className="space-y-2 border-t pt-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold">Monetag for Arcade</p>
          <Switch checked={cfg.monetagEnabled} onCheckedChange={(monetagEnabled) => patch({ monetagEnabled })} />
        </div>
        <p className="text-xs text-muted-foreground">Arcade doesn't use TapStar's Monetag zone. Add the Arcade app on Monetag and paste its main SDK Zone ID.</p>
        <Input
          value={zone}
          placeholder="Monetag Zone ID, e.g. 10287515"
          inputMode="numeric"
          onChange={(e) => {
            setZone(e.target.value);
            patch({ monetagZoneId: cleanMonetagZone(e.target.value) });
          }}
        />
        {!zoneOk && <p className="text-xs text-rose-500">❌ A Monetag Zone ID is numbers only.</p>}
        {cfg.monetagEnabled && !cfg.monetagZoneId && <p className="text-xs text-amber-500">Add the Zone ID, or Monetag stays off on Arcade.</p>}
      </div>
    </div>
  );
}


/** Admin tasks, sponsor tasks (Adsgram Task block) and who finished each task. */
function ArcadeTasksAdmin({
  cfg,
  patch,
  passcode,
  onErr,
}: {
  cfg: ArcadeConfig;
  patch: (p: Partial<ArcadeConfig>) => void;
  passcode: string;
  onErr: (e: unknown) => void;
}) {
  const [stats, setStats] = useState<Awaited<ReturnType<typeof adminArcadeTasks>> | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [blockText, setBlockText] = useState(cfg.sponsor.blockId);
  const loadStats = async () => {
    try {
      setStats(await adminArcadeTasks({ data: { passcode, initData: tgInit() } }));
    } catch (e) {
      onErr(e);
    }
  };
  useEffect(() => {
    void loadStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setTask = (i: number, change: Partial<ArcadeTask>) => patch({ tasks: cfg.tasks.map((t, j) => (j === i ? { ...t, ...change } : t)) });
  const move = (i: number, d: number) => {
    const list = [...cfg.tasks];
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j]!, list[i]!];
    patch({ tasks: list });
  };
  const add = (kind: ArcadeTask["kind"]) =>
    patch({
      tasks: [
        ...cfg.tasks,
        { id: newTaskId(), title: kind === "channel" ? "Join our channel" : "Visit our partner", icon: kind === "channel" ? "📢" : "🔗", url: "", coins: 500, kind, chat: "", enabled: true },
      ],
    });
  const blockOk = !blockText.trim() || !!cleanTaskBlock(blockText);

  return (
    <>
      <Panel>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-display text-lg">✅ Tasks</h3>
          <Button size="sm" variant="secondary" onClick={loadStats}>
            <RefreshCw className="mr-1 h-3 w-3" /> Counts
          </Button>
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Tasks show in the player's Tasks tab. <b>Link</b>: the player opens the link, waits the seconds below, then claims. <b>Join channel</b>: Telegram
          checks the player really joined. For that, add the Arcade bot as an admin of the channel (and set ARCADE_BOT_TOKEN in Cloudflare). Each task pays once per
          player. Remember to Save.
        </p>
        <div className="mb-3 w-40">
          <p className="text-sm font-semibold">Seconds before Claim</p>
          <Input value={cfg.taskSeconds} inputMode="numeric" onChange={(e) => patch({ taskSeconds: num(e.target.value) })} />
        </div>
        <div className="space-y-3">
          {cfg.tasks.map((t, i) => {
            const st = stats?.find((x) => x.id === t.id);
            const chat = t.kind === "channel" ? taskChat(t) : "";
            return (
              <div key={t.id} className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center gap-2">
                  <Input className="w-14 text-center" value={t.icon} onChange={(e) => setTask(i, { icon: e.target.value.slice(0, 8) })} />
                  <Input value={t.title} placeholder="Task title" onChange={(e) => setTask(i, { title: e.target.value })} />
                  <Switch checked={t.enabled} onCheckedChange={(enabled) => setTask(i, { enabled })} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    className="h-9 rounded-md border bg-background px-2 text-sm"
                    value={t.kind}
                    onChange={(e) => setTask(i, { kind: e.target.value === "channel" ? "channel" : "link" })}
                  >
                    <option value="link">🔗 Open link</option>
                    <option value="channel">📢 Join Telegram channel</option>
                  </select>
                  <Input value={t.coins} inputMode="numeric" placeholder="Coins" onChange={(e) => setTask(i, { coins: num(e.target.value) })} />
                </div>
                <Input value={t.url} placeholder={t.kind === "channel" ? "https://t.me/yourchannel" : "https://…"} onChange={(e) => setTask(i, { url: e.target.value })} />
                {t.kind === "channel" && (
                  <>
                    <Input value={t.chat} placeholder="Channel to check (@name or -100… id). Empty = from the link" onChange={(e) => setTask(i, { chat: e.target.value })} />
                    <p className={`text-xs ${chat ? "text-muted-foreground" : "text-rose-500"}`}>
                      {chat ? `Checks membership of ${chat}.` : "❌ Private invite links can't be checked. Enter the channel's @name or -100… id."}
                    </p>
                  </>
                )}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <button className="font-semibold text-primary" onClick={() => setOpen(open === t.id ? null : t.id)}>
                    {st ? `${st.done.toLocaleString()}${st.done >= 1000 ? "+" : ""} players done` : "– players done"} {open === t.id ? "▲" : "▼"}
                  </button>
                  <div className="flex gap-1">
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => move(i, -1)}>
                      <ArrowUp className="h-3 w-3" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => move(i, 1)}>
                      <ArrowDown className="h-3 w-3" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-rose-500"
                      onClick={() => confirm(`Delete "${t.title}"?`) && patch({ tasks: cfg.tasks.filter((_, j) => j !== i) })}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
                {open === t.id && (
                  <div className="rounded bg-secondary/40 p-2 text-xs">
                    {!st || st.recent.length === 0 ? (
                      <p className="text-muted-foreground">Nobody yet. (Counts update after you Save and players claim.)</p>
                    ) : (
                      <ul className="space-y-0.5">
                        {st.recent.map((p) => (
                          <li key={p.tg_id}>
                            {p.name} · <span className="font-mono text-muted-foreground">{p.tg_id}</span>
                          </li>
                        ))}
                        {st.done > st.recent.length && <li className="text-muted-foreground">…and {st.done - st.recent.length} more</li>}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {cfg.tasks.length === 0 && <p className="text-sm text-muted-foreground">No tasks yet.</p>}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => add("link")}>+ Link task</Button>
          <Button variant="secondary" onClick={() => add("channel")}>+ Channel task</Button>
        </div>
      </Panel>

      <Panel>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-lg">📣 Sponsor tasks (Adsgram Task)</h3>
          <Switch checked={cfg.sponsor.enabled} onCheckedChange={(enabled) => patch({ sponsor: { ...cfg.sponsor, enabled } })} />
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Paid tasks from Adsgram under your own tasks. Adsgram pays you for each one. Create a <b>Task</b> block for the Arcade bot in Adsgram (it's reviewed
          first) and paste its ID. In that block's Reward URL, use the main app's Adsgram Reward URL with <b>&amp;for=arcade_task</b> added at the end.
        </p>
        <div className="space-y-2">
          <div>
            <p className="text-sm font-semibold">Task block ID</p>
            <Input
              value={blockText}
              placeholder="task-12345"
              onChange={(e) => {
                setBlockText(e.target.value);
                patch({ sponsor: { ...cfg.sponsor, blockId: cleanTaskBlock(e.target.value) } });
              }}
            />
            {!blockOk && <p className="text-xs text-rose-500">❌ A Task block ID looks like task-12345.</p>}
            {cfg.sponsor.enabled && !cfg.sponsor.blockId && <p className="text-xs text-amber-500">Add the Task block ID, or sponsor tasks stay hidden.</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-sm font-semibold">Coins per task</p>
              <Input value={cfg.sponsor.coins} inputMode="numeric" onChange={(e) => patch({ sponsor: { ...cfg.sponsor, coins: num(e.target.value) } })} />
            </div>
            <div>
              <p className="text-sm font-semibold">Tasks per day (0 = no limit)</p>
              <Input value={cfg.sponsor.dailyLimit} inputMode="numeric" onChange={(e) => patch({ sponsor: { ...cfg.sponsor, dailyLimit: num(e.target.value) } })} />
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            A task pays when the app reports Adsgram finished it, so keep the coins modest.
          </p>
        </div>
      </Panel>
    </>
  );
}

/** Weekly leaderboard: prizes for each game's top places, and paying last week's winners. */
function ArcadeLeaderboardAdmin({
  cfg,
  patch,
  passcode,
  onErr,
}: {
  cfg: ArcadeConfig;
  patch: (p: Partial<ArcadeConfig>) => void;
  passcode: string;
  onErr: (e: unknown) => void;
}) {
  const [weeks, setWeeks] = useState<Awaited<ReturnType<typeof adminArcadeWeeks>> | null>(null);
  const [paying, setPaying] = useState(false);
  const loadWeeks = async () => {
    try {
      setWeeks(await adminArcadeWeeks({ data: { passcode, initData: tgInit() } }));
    } catch (e) {
      onErr(e);
    }
  };
  useEffect(() => {
    void loadWeeks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const lb = cfg.leaderboard;
  const setPrizes = (prizes: number[]) => patch({ leaderboard: { ...lb, prizes } });
  const total = lb.prizes.reduce((a, b) => a + b, 0) * ARCADE_GAME_IDS.filter((g) => cfg.games[g].enabled).length;
  const pay = async () => {
    if (!weeks) return;
    if (!confirm(`Pay the prizes for the week of ${weeks.last}? This can only be done once.`)) return;
    setPaying(true);
    try {
      const winners = await adminArcadeAwardWeekFn({ data: { passcode, initData: tgInit(), week: weeks.last } });
      toast.success(winners.length ? `Paid ${winners.length} winners.` : "No one scored last week, so there was nothing to pay.");
      await loadWeeks();
    } catch (e) {
      onErr(e);
    } finally {
      setPaying(false);
    }
  };
  return (
    <Panel>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-display text-lg">🏆 Weekly leaderboard</h3>
        <Switch checked={lb.enabled} onCheckedChange={(enabled) => patch({ leaderboard: { ...lb, enabled } })} />
      </div>
      <p className="mb-3 text-xs text-muted-foreground">
        Each game has its own board of best scores, from Monday to Sunday (same daily reset as the rest of the app). Ties go to whoever reached the score first.
        Prizes are coins, added to winners' balances when you pay them below.
      </p>
      <div className="space-y-2">
        {lb.prizes.map((p, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="w-10 text-sm font-semibold">#{i + 1}</span>
            <Input value={p} inputMode="numeric" onChange={(e) => setPrizes(lb.prizes.map((x, j) => (j === i ? num(e.target.value) : x)))} />
            <span className="w-24 text-xs text-muted-foreground">≈ {coinsToTon(p, cfg.coinsPerTon)} TON</span>
            <button className="text-xs text-destructive" onClick={() => setPrizes(lb.prizes.filter((_, j) => j !== i))} aria-label={`Remove place ${i + 1}`}>
              ✕
            </button>
          </div>
        ))}
        {lb.prizes.length < 10 && (
          <Button size="sm" variant="secondary" onClick={() => setPrizes([...lb.prizes, 0])}>
            + Add place
          </Button>
        )}
      </div>
      <p className="mt-3 rounded-lg bg-muted/40 p-2 text-xs">
        Most paid per week (all open games): <b>{fmtCoins(total)} coins</b> ≈ {coinsToTon(total, cfg.coinsPerTon)} TON
      </p>
      <div className="mt-3 rounded-lg border p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold">Last week ({weeks?.last ?? "…"})</p>
          <Button size="sm" variant="ghost" onClick={() => void loadWeeks()} aria-label="Refresh">
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
        {weeks?.error && <p className="mt-1 text-xs text-destructive">{weeks.error} (Did you run the Arcade SQL in Supabase?)</p>}
        {weeks?.lastStatus?.awarded ? (
          <div className="mt-2 space-y-1 text-xs">
            <p className="text-emerald-600">✅ Paid {weeks.lastStatus.at ? new Date(weeks.lastStatus.at).toLocaleString() : ""}</p>
            {weeks.lastStatus.winners.map((w, i) => (
              <p key={i}>
                {ARCADE_GAME_INFO[w.game].emoji} #{w.rank} {w.name} ({w.tg_id}) · score {fmtCoins(w.score)} · +{fmtCoins(w.coins)} coins
              </p>
            ))}
          </div>
        ) : (
          weeks?.lastStatus && (
            <Button className="mt-2 w-full" size="sm" disabled={paying} onClick={pay}>
              {paying ? "Paying…" : "Pay last week's prizes"}
            </Button>
          )
        )}
      </div>
    </Panel>
  );
}
