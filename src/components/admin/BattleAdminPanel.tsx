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
  adminGetBattle,
  adminSaveBattle,
  adminBattleTasks,
  adminBattleAdjust,
  adminBattleDecide,
  adminBattleLastWalletFn,
  adminBattlePlayerInfo,
  adminBattlePlayersList,
  adminBattleSetNamePermission,
  adminBattleSetMultiWithdrawalPermission,
  adminBattleWithdrawForFn,
} from "@/lib/battle.functions";
import type { BattlePlayerSort, TurtlePlayerPick } from "@/lib/battle.server";
import type { ArenaStats } from "@/lib/battle-arena.server";
import {
  SCRATCH_SYMBOLS,
  BATTLE_GAME_IDS,
  BATTLE_GAME_INFO,
  MAX_ADS_PER_PLAY,
  adsgramBlockKind,
  averagePayout,
  cleanAdsgramRewardBlock,
  cleanMonetagZone, cleanRewardKey,
  diceGaps,
  DICE_MAX,
  DICE_MIN,
  cleanChannel,
  cleanBotId,
  cleanTaskBlock,
  newTaskId,
  taskChat,
  type BattleTask,
  coinsToTon,
  fmtCoins,
  fmtCount,
  tonToUnits,
  unitsToTon,
  setBattleUnits,
  BET_GAME_IDS,
  BET_GAME_INFO,
  TTT_LEVELS,
  TTT_LEVEL_NAMES,
  defaultTtt,
  tttPayback,
  fmtMult,
  normalizeBattle,
  topMaxMultiplier,
  type BattleConfig,
  type BattleGameId,
  type BattlePrize, planeArt } from "@/lib/battle";

function tgInit(): string {
  if (typeof window === "undefined") return "";
  return (window as any).Telegram?.WebApp?.initData || readWebSession() || "";
}

function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border bg-card/70 p-4 shadow-sm backdrop-blur ${className}`}>{children}</section>;
}

type Data = Awaited<ReturnType<typeof adminGetBattle>>;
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

/** An amount typed as TON with a point (0.2, 1.2, 5.2), saved as whole units. */
function TonInput({ value, onChange, min = 0, placeholder, ariaLabel }: { value: number; onChange: (units: number) => void; min?: number; placeholder?: string; ariaLabel?: string }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <Input
      aria-label={ariaLabel}
      inputMode="decimal"
      placeholder={placeholder}
      value={text ?? String(unitsToTon(value))}
      onChange={(e) => {
        const t = e.target.value.replace(",", ".").replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
        setText(t);
        onChange(Math.max(min, tonToUnits(t)));
      }}
      onBlur={() => setText(null)}
    />
  );
}

function PrizeTable({ list, onChange, symbols, fixed, multipliers }: { list: BattlePrize[]; onChange: (l: BattlePrize[]) => void; symbols?: string[]; fixed?: boolean; multipliers?: boolean }) {
  const total = list.reduce((t, p) => t + p.weight, 0) || 1;
  const columns = multipliers ? "grid-cols-[1.5rem_1fr_1fr_1fr_2.5rem]" : "grid-cols-[2rem_1fr_1fr_3rem_2rem]";
  return (
    <div className="space-y-1.5">
      {multipliers && <p className="text-xs text-muted-foreground">Top Prize multiplier: enter a fixed value for a roulette pocket, or leave 0 to calculate it automatically.</p>}
      <div className={`grid ${columns} gap-2 text-[11px] text-muted-foreground`}>
        <span>#</span><span>TON</span><span>Weight</span>
        {multipliers ? <span>Top ×</span> : <span>Chance</span>}
        <span />
      </div>
      {list.map((p, i) => (
        <div key={i} className={`grid ${columns} items-center gap-2`}>
          <span className="text-sm">{symbols?.[i] ?? i + 1}</span>
          <TonInput value={p.coins} onChange={(coins) => onChange(list.map((x, j) => (j === i ? { ...x, coins } : x)))} />
          <Input value={p.weight} inputMode="numeric" onChange={(e) => onChange(list.map((x, j) => (j === i ? { ...x, weight: num(e.target.value) } : x)))} />
          {multipliers ? (
            <Input aria-label={`Pocket ${i + 1} fixed Top Prize multiplier`} value={p.topMultiplier ?? 0} inputMode="decimal" onChange={(e) => onChange(list.map((x, j) => (j === i ? { ...x, topMultiplier: Math.max(0, Number(e.target.value) || 0) || undefined } : x)))} />
          ) : (
            <span className="text-xs text-muted-foreground">{Math.round((p.weight / total) * 1000) / 10}%</span>
          )}
          {!fixed && list.length > 3 ? (
            <button className="text-xs text-destructive" onClick={() => onChange(list.filter((_, j) => j !== i))}>✕</button>
          ) : <span />}
        </div>
      ))}
      {!fixed && list.length < (symbols ? symbols.length : 10) && (
        <Button size="sm" variant="secondary" onClick={() => onChange([...list, { coins: 100, weight: 5 }])}>+ Add prize</Button>
      )}
    </div>
  );
}

type Players = Awaited<ReturnType<typeof adminBattlePlayersList>>;
type Detail = Awaited<ReturnType<typeof adminBattlePlayerInfo>>;

const GAME_LABEL = (g: string) =>
  g === "bonus" ? "📺 Watch ads (TON)" : g in BATTLE_GAME_INFO ? `${BATTLE_GAME_INFO[g as BattleGameId].emoji} ${BATTLE_GAME_INFO[g as BattleGameId].name}` : g;

const when = (iso: string) => (iso ? new Date(iso).toLocaleString() : "—");

/** Everyone who opened TapStar Battle: tap one to see their plays, ads and withdrawals. */
/** Add TapStar players to TapStar Battle, and request a withdrawal for a player. */
function BattleWithdrawFor({ passcode, onErr, cfg, onDone }: { passcode: string; onErr: (e: unknown) => void; cfg: BattleConfig; onDone: () => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<TurtlePlayerPick[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [tgId, setTgId] = useState("");
  const [who, setWho] = useState<{ name: string; coins: number; inBattle: boolean } | null>(null);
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
      toast.success(r.added ? `${r.name} is now in TapStar Battle` : `${r.name} was already in TapStar Battle`);
      setFound((l) => (l ?? []).map((x) => (x.tg_id === p.tg_id ? { ...x, inBattle: true, battleCoins: r.coins } : x)));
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
      const r = await adminBattleLastWalletFn({ data: { passcode, initData: tgInit(), tgId: id } });
      setWho({ name: r.name, coins: r.coins, inBattle: r.inBattle });
      if (r.wallet) setWallet(r.wallet);
    } catch (e) {
      onErr(e);
    }
  };

  const submit = async () => {
    const n = tonToUnits(coins);
    const ton = coinsToTon(n, cfg.coinsPerTon);
    if (!window.confirm(`Request ${ton} TON for ${who?.name || `player ${tgId}`}? It comes off their balance now.`)) return;
    setBusy(true);
    try {
      const r = await adminBattleWithdrawForFn({ data: { passcode, initData: tgInit(), tgId: Number(tgId), coins: n, wallet } });
      toast.success(`Withdrawal of ${r.ton} TON for ${r.name} is waiting below. They have ${fmtCoins(r.left)} TON left.`);
      setCoins("");
      setWho((w) => (w ? { ...w, coins: r.left } : w));
      onDone();
    } catch (e) {
      onErr(e);
    } finally {
      setBusy(false);
    }
  };

  const n = tonToUnits(coins);
  return (
    <Panel>
      <h3 className="mb-1 font-display text-lg">TapStar players & withdrawals</h3>
      <p className="mb-3 text-xs text-muted-foreground">
        Find a TapStar player, add them to TapStar Battle, or request a withdrawal for them. A withdrawal you request takes the coins off their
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
                  <code>{p.tg_id}</code> · {p.inBattle ? `In Battle · ${fmtCoins(p.battleCoins)} TON` : "Not in Battle yet"}
                </p>
              </div>
              {p.inBattle ? (
                <Button size="sm" variant="secondary" onClick={() => void pick(p.tg_id)}>
                  Withdraw for
                </Button>
              ) : (
                <Button size="sm" disabled={busy} onClick={() => void add(p)}>
                  Add to Battle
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
            {who.inBattle ? (
              <>
                {who.name} · <b>{fmtCoins(who.coins)} TON</b>
              </>
            ) : (
              "This player isn't in TapStar Battle yet. Add them first."
            )}
          </p>
        )}
        <div className="flex gap-2">
          <Input placeholder={`TON (min ${fmtCoins(cfg.minWithdrawCoins)})`} inputMode="decimal" value={coins} onChange={(e) => setCoins(e.target.value.replace(",", ".").replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1"))} />
          {who?.inBattle && (
            <Button size="sm" variant="secondary" onClick={() => setCoins(String(unitsToTon(who.coins)))}>
              Max
            </Button>
          )}
        </div>
        <Input placeholder="TON wallet address" value={wallet} onChange={(e) => setWallet(e.target.value.trim())} />
        <Button className="w-full" disabled={busy || !tgId || !n || !wallet || who?.inBattle === false} onClick={submit}>
          Request withdrawal
        </Button>
      </div>
    </Panel>
  );
}

function BattlePlayers({ passcode, onErr, cfg }: { passcode: string; onErr: (e: unknown) => void; cfg: BattleConfig }) {
  const [sort, setSort] = useState<BattlePlayerSort>(() => {
    try {
      return (localStorage.getItem("battle_admin_sort") as BattlePlayerSort) || "newest";
    } catch {
      return "newest";
    }
  });
  const [query, setQuery] = useState("");
  const [list, setList] = useState<Players | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async (s: BattlePlayerSort = sort, q = query) => {
    setLoading(true);
    try {
      setList(await adminBattlePlayersList({ data: { passcode, initData: tgInit(), sort: s, query: q } }));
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
      setDetail(await adminBattlePlayerInfo({ data: { passcode, initData: tgInit(), tgId: id } }));
    } catch (e) {
      onErr(e);
      setOpen(null);
    }
  };

  const sorts: Array<[BattlePlayerSort, string]> = [
    ["newest", "Newest"],
    ["oldest", "Oldest"],
    ["active", "Last active"],
    ["coins", "Most TON"],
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
                localStorage.setItem("battle_admin_sort", k);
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
                  <span className="shrink-0 font-bold">💎 {fmtCoins(p.coins)} TON</span>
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
                              await adminBattleSetNamePermission({ data: { passcode, initData: tgInit(), tgId: p.tg_id, enabled } });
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
                          <p className="text-muted-foreground">This selected player can submit another withdrawal while earlier requests are still awaiting approval. Each request still deducts its own TON and is reviewed separately.</p>
                        </div>
                        <Switch
                          checked={detail.player.allowMultipleWithdrawals}
                          onCheckedChange={async (enabled) => {
                            try {
                              await adminBattleSetMultiWithdrawalPermission({ data: { passcode, initData: tgInit(), tgId: p.tg_id, enabled } });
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
                        <div className="rounded-lg bg-muted/40 p-2">Balance: <b>{fmtCoins(detail.player.coins)} TON</b></div>
                        <div className="rounded-lg bg-muted/40 p-2">Won in total: <b>{fmtCoins(detail.player.totalWon)}</b></div>
                        <div className="rounded-lg bg-muted/40 p-2">Withdrawn: <b>{fmtCoins(detail.player.totalWithdrawn)}</b></div>
                        <div className="rounded-lg bg-muted/40 p-2">Plays in total: <b>{fmtCount(detail.player.totalPlays)}</b></div>
                        <div className="rounded-lg bg-muted/40 p-2">Ads watched: <b>{fmtCount(detail.ads.total)}{detail.ads.capped ? "+" : ""}</b> · 24h: <b>{detail.ads.today}</b></div>
                        <div className="rounded-lg bg-muted/40 p-2">Watch ads for TON today: <b>{detail.player.bonusToday}</b></div>
                        <div className="col-span-2 rounded-lg bg-muted/40 p-2">
                          🏆 Top Prize: <b>{fmtCount(detail.player.topPlays)}</b> plays · played <b>{fmtCoins(detail.player.topStaked)}</b> · won <b>{fmtCoins(detail.player.topWon)}</b>
                        </div>
                        <div className="rounded-lg bg-muted/40 p-2">Joined: {when(detail.player.joined)}</div>
                        <div className="rounded-lg bg-muted/40 p-2">Last active: {when(detail.player.lastSeen)}</div>
                      </div>
                      <div>
                        <p className="mb-1 font-semibold">Per game</p>
                        <div className="space-y-1">
                          {BATTLE_GAME_IDS.map((g) => (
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
                                  {Number(w.ton)} TON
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

export function BattleAdminPanel({ passcode, onErr }: { passcode: string; onErr: (e: unknown) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [cfg, setCfg] = useState<BattleConfig | null>(null);
  const [filter, setFilter] = useState<Filter>("waiting");
  const [busy, setBusy] = useState(false);
  const [txFor, setTxFor] = useState<Record<number, string>>({});
  const [postFor, setPostFor] = useState<Record<number, boolean>>({});
  const [adjId, setAdjId] = useState("");
  const [adjAmt, setAdjAmt] = useState("");

  const load = async (f: Filter = filter) => {
    try {
      const d = await adminGetBattle({ data: { passcode, initData: tgInit(), status: f } });
      setBattleUnits(d.config.coinsPerTon);
      setData(d);
      setCfg((c) => c ?? normalizeBattle(d.config));
    } catch (e) {
      onErr(e);
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!cfg || !data) return <Panel><p className="text-sm text-muted-foreground">Loading TapStar Battle…</p></Panel>;

  const patch = (p: Partial<BattleConfig>) => setCfg({ ...cfg, ...p });
  const patchGame = (id: BattleGameId, p: Partial<BattleConfig["games"][BattleGameId]>) => setCfg({ ...cfg, games: { ...cfg.games, [id]: { ...cfg.games[id], ...p } } });
  const appUrl = typeof window !== "undefined" ? `${window.location.origin}/battle` : "/battle";
  const postbackUrl =
    typeof window !== "undefined" && data?.monetagPostbackToken
      ? `${window.location.origin}/monetag/postback?token=${data.monetagPostbackToken}&ymid={ymid}&event_type={event_type}&reward_event_type={reward_event_type}&telegram_id={telegram_id}`
      : "";

  const save = async () => {
    setBusy(true);
    try {
      const r = await adminSaveBattle({ data: { passcode, initData: tgInit(), battle: cfg } });
      setCfg(normalizeBattle(r.config));
      toast.success("TapStar Battle settings saved");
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
      await adminBattleDecide({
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
      toast.success(action === "reject" ? "Rejected, TON returned to the player" : "Marked as paid");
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
      const r = await adminBattleAdjust({ data: { passcode, initData: tgInit(), tgId: Number(adjId), delta: (adjAmt.trim().startsWith("-") ? -1 : 1) * tonToUnits(adjAmt.replace("-", "")) } });
      toast.success(`${r.name} now has ${fmtCoins(r.coins)} TON`);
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
          <h2 className="font-display text-xl">✈️ TapStar Battle</h2>
          <Button size="sm" variant="secondary" onClick={() => load()} disabled={busy}>
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
        {data.dbError ? (
          <p className="mt-2 rounded-lg bg-destructive/15 p-3 text-sm">{data.dbError}</p>
        ) : (
          st && (
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-lg bg-muted/40 p-2">👥 Players: <b>{fmtCount(st["players"] ?? 0)}</b></div>
              <div className="rounded-lg bg-muted/40 p-2">🔥 Active 24h: <b>{fmtCount(st["active_today"] ?? 0)}</b></div>
              <div className="rounded-lg bg-muted/40 p-2">📺 Ads 24h: <b>{fmtCount(st["ads_today"] ?? 0)}</b></div>
              <div className="rounded-lg bg-muted/40 p-2">💎 TON held by players: <b>{fmtCoins(st["coins_held"] ?? 0)} TON</b></div>
              <div className="rounded-lg bg-muted/40 p-2">⏳ Waiting: <b>{st["pending"] ?? 0}</b> ({Number(st["pending_ton"] ?? 0)} TON)</div>
              <div className="rounded-lg bg-muted/40 p-2">✅ Paid: <b>{Number(st["paid_ton"] ?? 0)} TON</b></div>
              <div className="rounded-lg bg-muted/40 p-2">💎 Bought: <b>{Number(st["deposit_ton"] ?? 0)} TON</b> ({Number(st["deposits_today"] ?? 0)} today)</div>
              {data.overview?.referrals ? (
                <div className="col-span-2 rounded-lg bg-muted/40 p-2">
                  👥 Invites: <b>{fmtCount(data.overview.referrals.invited)}</b> joined · <b>{fmtCount(data.overview.referrals.active)}</b> active ·{" "}
                  <b>{fmtCoins(data.overview.referrals.paid_coins)}</b> TON paid ({fmtCoins(data.overview.referrals.topup_coins)} from top-ups)
                </div>
              ) : (
                <div className="col-span-2 rounded-lg bg-amber-500/15 p-2 text-xs">
                  Invite friends needs the TapStar Battle SQL (<code>supabase/migrations/20261231010000_battle.sql</code>). Run it in the Supabase SQL Editor.
                </div>
              )}
            </div>
          )
        )}
      </Panel>

      {!data.dbError && <BattlePlayers passcode={passcode} onErr={onErr} cfg={cfg} />}

      {!data.dbError && <BattleWithdrawFor passcode={passcode} onErr={onErr} cfg={cfg} onDone={() => void load()} />}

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
                  {Number(w.ton)} TON · {new Date(w.created_at).toLocaleString()}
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
                      Reject & return TON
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
          <Row label="TapStar Battle on" hint="Off: players see a short 'be right back' screen.">
            <Switch checked={cfg.enabled} onCheckedChange={(enabled) => patch({ enabled })} />
          </Row>
          <div>
            <p className="text-sm font-semibold">Name</p>
            <Input value={cfg.name} onChange={(e) => patch({ name: e.target.value })} />
          </div>
          <div>
            <p className="text-sm font-semibold">Battle bot ID</p>
            <p className="text-xs text-muted-foreground">The number before the ":" in the bot's token from BotFather. Never paste the whole token.</p>
            <Input value={cfg.botId} inputMode="numeric" placeholder="e.g. 7123456789" onChange={(e) => patch({ botId: cleanBotId(e.target.value.split(":")[0]) || e.target.value.replace(/\D/g, "") })} />
          </div>
          <div>
            <p className="text-sm font-semibold">Battle bot username</p>
            <Input value={cfg.botUsername} placeholder="TapStarBattleBot" onChange={(e) => patch({ botUsername: e.target.value.replace(/^@/, "") })} />
          </div>
          <div>
            <p className="text-sm font-semibold">Mini App link for BotFather</p>
            <button className="flex items-center gap-1 break-all text-left font-mono text-xs text-primary" onClick={() => copy(appUrl)}>
              {appUrl} <Copy className="h-3 w-3 shrink-0" />
            </button>
          </div>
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
          <BattleAdNetworks cfg={cfg} patch={patch} />
          <div className="grid grid-cols-1 gap-3">
            <div>
              <p className="text-sm font-semibold">Welcome bonus (TON)</p>
              <TonInput value={cfg.welcomeBonus} onChange={(welcomeBonus) => patch({ welcomeBonus })} />
            </div>
          </div>
        </div>
      </Panel>

      <Panel>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-lg">💎 TON top-ups</h3>
          <Switch checked={cfg.topup.enabled} onCheckedChange={(enabled) => patch({ topup: { ...cfg.topup, enabled } })} />
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Players pay TON from their wallet in Wallet → Top up TON. The TON is added to their balance on its own once the payment shows on the TON blockchain.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-sm font-semibold">Rate</p>
            <p className="mt-2 text-sm text-muted-foreground">1 TON paid = 1 TON in the balance</p>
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
                    <b>{Number(d.ton)} TON</b>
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
        <h3 className="mb-3 font-display text-lg">TON & withdrawals</h3>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-sm font-semibold">Rate</p>
              <p className="mt-2 text-sm text-muted-foreground">All amounts are in TON</p>
            </div>
            <div>
              <p className="text-sm font-semibold">Minimum withdrawal (TON)</p>
              <TonInput value={cfg.minWithdrawCoins} min={1} onChange={(minWithdrawCoins) => patch({ minWithdrawCoins })} />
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
            <p className="rounded-lg bg-amber-500/15 p-2 text-xs">Set the Battle bot username above, or invite links can't be made.</p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-sm font-semibold">Friend's join bonus (TON)</p>
              <TonInput value={cfg.referral.friendBonus} onChange={(friendBonus) => patch({ referral: { ...cfg.referral, friendBonus } })} />
              <p className="text-xs text-muted-foreground">On top of the welcome bonus. 0 = none.</p>
            </div>
            <div>
              <p className="text-sm font-semibold">Plays to count as active</p>
              <Input value={cfg.referral.activePlays} inputMode="numeric" onChange={(e) => patch({ referral: { ...cfg.referral, activePlays: Math.max(1, num(e.target.value)) } })} />
            </div>
            <div>
              <p className="text-sm font-semibold">Inviter gets per active friend (TON)</p>
              <TonInput value={cfg.referral.activeBonus} onChange={(activeBonus) => patch({ referral: { ...cfg.referral, activeBonus } })} />
              <p className="text-xs text-muted-foreground">Paid once per friend. 0 = none.</p>
            </div>
            <div>
              <p className="text-sm font-semibold">Inviter's share of friend's top-ups (%)</p>
              <Input value={cfg.referral.topupPct} inputMode="numeric" onChange={(e) => patch({ referral: { ...cfg.referral, topupPct: Math.min(50, num(e.target.value)) } })} />
              <p className="text-xs text-muted-foreground">Of the TON the friend tops up. Max 50%. 0 = none.</p>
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
          <Row label="Moving withdrawal ticker" hint="Show recent withdrawal requests scrolling across the top of the Battle app. Names are masked; transaction hashes are never shown in this ticker.">
            <Switch checked={cfg.proofs.showTicker} onCheckedChange={(showTicker) => patch({ proofs: { ...cfg.proofs, showTicker } })} />
          </Row>
          <Row label="Post each payout to the channel" hint="Make the Battle bot (or your main bot) an admin of the channel so it can post.">
            <Switch checked={cfg.proofs.postToChannel} onCheckedChange={(postToChannel) => patch({ proofs: { ...cfg.proofs, postToChannel } })} />
          </Row>
          <div>
            <p className="text-sm font-semibold">Payout proof channel</p>
            <p className="text-xs text-muted-foreground">Empty = the main app's payout channel.</p>
            <Input
              placeholder="@LuckyPilotPayouts or https://t.me/…"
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

      <ArenaAdmin cfg={cfg} patch={patch} stats={data.arena} />

      <Button className="w-full" onClick={save} disabled={busy}>
        Save TapStar Battle settings
      </Button>

      <Panel>
        <h3 className="mb-2 font-display text-lg">Add or remove TON</h3>
        <div className="flex gap-2">
          <Input placeholder="Telegram ID" inputMode="numeric" value={adjId} onChange={(e) => setAdjId(e.target.value.replace(/\D/g, ""))} />
          <Input placeholder="+1.5 or -0.2 TON" inputMode="decimal" value={adjAmt} onChange={(e) => setAdjAmt(e.target.value.replace(",", ".").replace(/[^0-9.-]/g, ""))} />
          <Button size="sm" disabled={busy || !adjId || !adjAmt} onClick={adjust}>
            Apply
          </Button>
        </div>
      </Panel>
    </div>
  );
}


/** Battle's own ad blocks: an Adsgram Reward block and a Monetag zone, registered for the Battle bot. */
function BattleAdNetworks({ cfg, patch }: { cfg: BattleConfig; patch: (p: Partial<BattleConfig>) => void }) {
  const [block, setBlock] = useState(cfg.adsgramBlockId);
  const [zone, setZone] = useState(cfg.monetagZoneId);
  const kind = adsgramBlockKind(block);
  const zoneOk = !zone.trim() || !!cleanMonetagZone(zone);
  const blockNote =
    kind === "reward"
      ? "✅ Reward block. Good for Battle."
      : kind === "interstitial"
        ? "❌ This is an Interstitial block (int-…). Players can close it early, so it can't pay TON. Create a Reward block in Adsgram and paste its number."
        : kind === "task"
          ? "❌ This is a Task block (task-…). Task blocks go on the Tasks page, not Battle. Create a Reward block and paste its number."
          : kind === "invalid"
            ? "❌ A Reward block ID is numbers only, e.g. 12345."
            : cfg.botId
              ? "Empty: no Adsgram on Battle."
              : "Empty: Battle borrows TapStar's Adsgram Reward block only while Battle has no bot of its own.";
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <p className="text-sm font-bold">📺 Battle ad networks</p>
      <p className="text-xs text-muted-foreground">
        Register Battle as its own app on Adsgram and Monetag, then paste its IDs here. With no ID set, Battle has no ads and games are free.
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
          <p className="text-sm font-semibold">Monetag for Battle</p>
          <Switch checked={cfg.monetagEnabled} onCheckedChange={(monetagEnabled) => patch({ monetagEnabled })} />
        </div>
        <p className="text-xs text-muted-foreground">Battle doesn't use TapStar's Monetag zone. Add the Battle app on Monetag and paste its main SDK Zone ID.</p>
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
        {cfg.monetagEnabled && !cfg.monetagZoneId && <p className="text-xs text-amber-500">Add the Zone ID, or Monetag stays off on Battle.</p>}
      </div>
    </div>
  );
}


/** Admin tasks, sponsor tasks (Adsgram Task block) and who finished each task. */
function BattleTasksAdmin({
  cfg,
  patch,
  passcode,
  onErr,
}: {
  cfg: BattleConfig;
  patch: (p: Partial<BattleConfig>) => void;
  passcode: string;
  onErr: (e: unknown) => void;
}) {
  const [stats, setStats] = useState<Awaited<ReturnType<typeof adminBattleTasks>> | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [blockText, setBlockText] = useState(cfg.sponsor.blockId);
  const loadStats = async () => {
    try {
      setStats(await adminBattleTasks({ data: { passcode, initData: tgInit() } }));
    } catch (e) {
      onErr(e);
    }
  };
  useEffect(() => {
    void loadStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setTask = (i: number, change: Partial<BattleTask>) => patch({ tasks: cfg.tasks.map((t, j) => (j === i ? { ...t, ...change } : t)) });
  const move = (i: number, d: number) => {
    const list = [...cfg.tasks];
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j]!, list[i]!];
    patch({ tasks: list });
  };
  const add = (kind: BattleTask["kind"]) =>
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
          checks the player really joined. For that, add the Battle bot as an admin of the channel (and set BATTLE_BOT_TOKEN in Cloudflare). Each task pays once per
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
                  <TonInput value={t.coins} placeholder="TON" onChange={(coins) => setTask(i, { coins })} />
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
          Paid tasks from Adsgram under your own tasks. Adsgram pays you for each one. Create a <b>Task</b> block for the Battle bot in Adsgram (it's reviewed
          first) and paste its ID. In that block's Reward URL, use the main app's Adsgram Reward URL with <b>&amp;for=battle_task</b> added at the end.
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
              <p className="text-sm font-semibold">TON per task</p>
              <TonInput value={cfg.sponsor.coins} onChange={(coins) => patch({ sponsor: { ...cfg.sponsor, coins } })} />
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

/** PvP Battle and Ice vs Fire: limits, timing, the house fee and the house bots. */
function ArenaAdmin({ cfg, patch, stats }: { cfg: BattleConfig; patch: (p: Partial<BattleConfig>) => void; stats: ArenaStats | null }) {
  const games = [
    ["pvp", "⚔️ PvP Battle", "Players put TON into one pool. Each player's chance is their share of the pool; the winner takes the pool minus your fee on the money won from others. The countdown starts when a second player joins."],
    ["icefire", "❄️🔥 Ice vs Fire", "Players pick Ice or Fire. A side's chance is its share of the pool; the winning side shares the losing side's pool (minus your fee) by how much each put in. The countdown starts with the first player."],
  ] as const;
  return (
    <>
      {games.map(([id, title, blurb]) => {
        const g = cfg.arena[id];
        const set = (p: Partial<typeof g>) => patch({ arena: { ...cfg.arena, [id]: { ...g, ...p } } });
        const setBots = (p: Partial<typeof g.bots>) => set({ bots: { ...g.bots, ...p } });
        const st = stats?.[id];
        return (
          <Panel key={id}>
            <div className="mb-1 flex items-center justify-between">
              <h3 className="font-display text-lg">{title}</h3>
              <Switch checked={g.enabled} onCheckedChange={(enabled) => set({ enabled })} />
            </div>
            <p className="mb-3 text-xs text-muted-foreground">{blurb}</p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <p className="text-xs font-semibold">Smallest amount (TON)</p>
                <TonInput value={g.minBet} min={1} onChange={(minBet) => set({ minBet })} />
              </div>
              <div>
                <p className="text-xs font-semibold">Most per player per round (TON, 0 = no limit)</p>
                <TonInput value={g.maxBet} onChange={(maxBet) => set({ maxBet })} />
              </div>
              <div>
                <p className="text-xs font-semibold">Countdown (seconds)</p>
                <Input value={g.countdownSeconds} inputMode="numeric" onChange={(e) => set({ countdownSeconds: num(e.target.value) })} />
              </div>
              <div>
                <p className="text-xs font-semibold">House fee (%)</p>
                <Input value={g.feePct} inputMode="decimal" onChange={(e) => set({ feePct: Math.min(50, Number(e.target.value.replace(/[^\d.]/g, "")) || 0) })} />
              </div>
              <div>
                <p className="text-xs font-semibold">{id === "pvp" ? "Spin" : "Ball"} animation (seconds)</p>
                <Input value={g.animSeconds} inputMode="numeric" onChange={(e) => set({ animSeconds: num(e.target.value) })} />
              </div>
              <div>
                <p className="text-xs font-semibold">Result shown for (seconds)</p>
                <Input value={g.pauseSeconds} inputMode="numeric" onChange={(e) => set({ pauseSeconds: num(e.target.value) })} />
              </div>
            </div>
            <div className="mt-3 rounded-xl border p-3">
              <Row
                label={id === "pvp" ? "🤖 PvP BOT" : "🤖 Ice BOT and Fire BOT"}
                hint={
                  id === "pvp"
                    ? "Joins when a player has waited alone, so the round can start. It plays with your (the house's) money and can win or lose it."
                    : "Joins the empty side so every round has both sides. It plays with your (the house's) money and can win or lose it."
                }
              >
                <Switch checked={g.bots.enabled} onCheckedChange={(enabled) => setBots({ enabled })} />
              </Row>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <div>
                  <p className="text-xs font-semibold">Bot smallest (TON)</p>
                  <TonInput value={g.bots.minStake} min={1} onChange={(minStake) => setBots({ minStake })} />
                </div>
                <div>
                  <p className="text-xs font-semibold">Bot biggest (TON)</p>
                  <TonInput value={g.bots.maxStake} min={1} onChange={(maxStake) => setBots({ maxStake })} />
                </div>
                <div>
                  <p className="text-xs font-semibold">Joins after (s)</p>
                  <Input value={g.bots.waitSeconds} inputMode="numeric" onChange={(e) => setBots({ waitSeconds: num(e.target.value) })} />
                </div>
              </div>
              {!g.bots.enabled && (
                <p className="mt-2 text-[11px] text-muted-foreground">
                  With the bot off, {id === "pvp" ? "a player waits until a second real player joins" : "a round with only one side filled gives everyone their TON back"}.
                </p>
              )}
            </div>
            {st && (
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-muted/40 p-2">🎲 Rounds today: <b>{fmtCount(st.rounds_today)}</b></div>
                <div className="rounded-lg bg-muted/40 p-2">💰 Players put in today: <b>{fmtCoins(st.staked_today)}</b></div>
                <div className="rounded-lg bg-muted/40 p-2">🏅 Paid to players today: <b>{fmtCoins(st.won_today)}</b></div>
                <div className="rounded-lg bg-muted/40 p-2">🤖 Bots all time: <b>{st.bots_all >= 0 ? "+" : ""}{fmtCoins(st.bots_all)}</b></div>
                <div className="col-span-2 rounded-lg bg-muted/40 p-2">
                  📊 All time: players put in <b>{fmtCoins(st.staked_all)}</b> · got back <b>{fmtCoins(st.won_all)}</b> · house result <b>{fmtCoins(st.staked_all - st.won_all)}</b> TON
                </div>
              </div>
            )}
          </Panel>
        );
      })}
      {stats && (
        <p className="text-xs text-muted-foreground">
          Fees: <b>{fmtCoins(stats.fees_today)}</b> TON today · <b>{fmtCoins(stats.fees_all)}</b> TON all time (includes rounds the bots won).
        </p>
      )}
    </>
  );
}
