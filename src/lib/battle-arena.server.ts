// TapStar Battle: PvP Battle and Ice vs Fire on the server. Money only moves in the SQL functions
// (battle_join, battle_settle, battle_leave), which lock the round so nobody can join after the countdown.
import { randomBytes, createHash, createHmac } from "node:crypto";
import { sb, type TgUser } from "./battle-host.server";
import { ARENA_FAIR_MESSAGE, ticketFromHex, type ArenaGame, type ArenaLive, type ArenaSide, type ArenaGameSettings } from "./battle-arena";
import { fmtCoins, battleUnits, type BattleConfig } from "./battle";

function dbText(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  if (/42P01|42883|PGRST202|PGRST205|does not exist|Could not find the (table|function)/i.test(raw)) {
    return "The battle games aren't set up yet. The admin needs to run supabase/migrations/20270102150000_battle.sql in Supabase.";
  }
  const m = raw.match(/"message"\s*:\s*"([^"]+)"/);
  return m ? m[1]! : raw.replace(/^Database error \d+:\s*/, "").slice(0, 200);
}

async function rpc<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  try {
    return (await sb(`rpc/${fn}`, { method: "POST", body })) as T;
  } catch (e) {
    throw new Error(dbText(e));
  }
}

function settingsOf(cfg: BattleConfig, game: ArenaGame): ArenaGameSettings {
  return game === "pvp" ? cfg.arena.pvp : cfg.arena.icefire;
}

/** The settings the SQL functions use, with the amount that makes 1 TON (bots round to 0.01 TON). */
function sqlCfg(s: ArenaGameSettings) {
  return { ...s, unit: battleUnits() };
}

function freshRound() {
  const seed = randomBytes(32).toString("hex");
  const hash = createHash("sha256").update(seed).digest("hex");
  const ticket = ticketFromHex(createHmac("sha256", seed).update(ARENA_FAIR_MESSAGE).digest("hex"));
  return { seed, hash, ticket: Math.min(ticket, 0.999999999999) };
}

export async function arenaLive(u: TgUser | null, cfg: BattleConfig, game: ArenaGame): Promise<ArenaLive> {
  const s = settingsOf(cfg, game);
  const f = freshRound();
  return rpc<ArenaLive>("battle_live", { _tg: u?.id ?? 0, _game: game, _seed: f.seed, _hash: f.hash, _ticket: f.ticket, _cfg: sqlCfg(s) });
}

export async function arenaJoin(u: TgUser, cfg: BattleConfig, game: ArenaGame, round: number, side: ArenaSide, stakeRaw: number): Promise<{ coins: number; first: boolean }> {
  if (!cfg.enabled) throw new Error(`${cfg.name} is closed for maintenance.`);
  const s = settingsOf(cfg, game);
  if (!s.enabled) throw new Error("This game is closed right now.");
  const stake = Math.floor(Number(stakeRaw) || 0);
  if (stake < s.minBet) throw new Error(`The smallest amount is ${fmtCoins(s.minBet)} TON.`);
  if (s.maxBet > 0 && stake > s.maxBet) throw new Error(`The most you can put in one round is ${fmtCoins(s.maxBet)} TON.`);
  const out = await rpc<{ coins: number | string; first: boolean }>("battle_join", {
    _tg: u.id,
    _game: game,
    _round: round,
    _side: side,
    _stake: stake,
    _cfg: sqlCfg(s),
  });
  return { coins: Number(out.coins), first: out.first === true };
}

export async function arenaLeave(u: TgUser, round: number): Promise<{ coins: number }> {
  const out = await rpc<{ coins: number | string }>("battle_leave", { _tg: u.id, _round: round });
  return { coins: Number(out.coins) };
}

export async function arenaMyRounds(u: TgUser) {
  return rpc<Array<{ id: number; round: number; game: ArenaGame; side: ArenaSide; stake: number; win: number | null; void: boolean; settled: boolean; at: number }>>(
    "battle_my_rounds",
    { _tg: u.id, _limit: 30 },
  );
}

export interface ArenaProof {
  id: number;
  game: ArenaGame;
  hash: string;
  settled: boolean;
  void: boolean;
  seed: string | null;
  ticket: number | null;
  pool: number;
  winnerSide: string | null;
  winnerEntry: number | null;
  entries: Array<{ id: number; name: string; side: ArenaSide; stake: number }>;
}

export async function arenaRoundProof(round: number): Promise<ArenaProof | null> {
  return rpc<ArenaProof | null>("battle_round_proof", { _round: round });
}

export async function arenaStats(): Promise<ArenaStats | null> {
  try {
    return await rpc<ArenaStats>("battle_arena_stats", {});
  } catch {
    return null;
  }
}

export interface ArenaGameStats {
  rounds_today: number;
  staked_today: number;
  won_today: number;
  staked_all: number;
  won_all: number;
  bots_all: number;
}
export interface ArenaStats {
  pvp: ArenaGameStats | null;
  icefire: ArenaGameStats | null;
  fees_all: number;
  fees_today: number;
}
