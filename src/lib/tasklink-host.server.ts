// App tasks — what is special about TapStar: its parts (TapStar, Spin, Casino, Arcade, Aviator),
// the goals other apps can check here, how players sign in and how coins are paid.
import type { TaskGoal } from "./tasklink";
import { countRows, taskLinkDb as db, type TgPlayer } from "./tasklink.server";

const SPACES = [
  { id: "main", name: "TapStar" },
  { id: "spin", name: "Perfect Spin" },
  { id: "casino", name: "Casino" },
  { id: "arcade", name: "Arcade" },
  { id: "aviator", name: "Lucky Pilot" },
  { id: "battle", name: "TapStar Battle" },
];

const ARCADE_GAMES: Record<string, string> = { stack: "Stack Tower", slice: "Fruit Slice", flappy: "Flappy Ninja", merge: "2048", snake: "Snake" };

const GOALS: TaskGoal[] = [
  { id: "main.games", label: "Mini-games played in TapStar", kind: "count" },
  { id: "main.ads", label: "Ads watched in TapStar", kind: "count" },
  { id: "main.checkins", label: "Daily check-ins in TapStar", kind: "count" },
  { id: "main.friends", label: "Friends invited to TapStar", kind: "count" },
  { id: "main.earned", label: "Coins earned in TapStar", kind: "count" },
  { id: "main.level", label: "Level in TapStar", kind: "reach" },
  { id: "spin.plays", label: "Games played in Perfect Spin", kind: "count" },
  { id: "casino.plays", label: "Games played in Casino", kind: "count" },
  { id: "arcade.plays", label: "Games played in Arcade", kind: "count" },
  { id: "aviator.plays", label: "Rounds played in Lucky Pilot", kind: "count" },
  { id: "battle.plays", label: "Rounds played in TapStar Battle", kind: "count" },
  ...Object.entries(ARCADE_GAMES).map(([id, name]) => ({ id: `arcade.best.${id}`, label: `Best ${name} score in Arcade`, kind: "reach" as const })),
];

async function profile(tg: number): Promise<{ id: string; level: number; total_earned: number; referrals_count: number } | null> {
  const rows = (await db(`profiles?telegram_id=eq.${tg}&select=id,level,total_earned,referrals_count&limit=1`)) as any[] | null;
  return rows?.[0] ?? null;
}

async function spacePlays(space: "spin" | "casino" | "arcade" | "aviator", tg: number): Promise<number | null> {
  const rows = (await db(`${space}_players?tg_id=eq.${tg}&select=state&limit=1`)) as Array<{ state: unknown }> | null;
  if (!rows?.[0]) return null;
  if (space === "spin") {
    const m = await import("./spin");
    return m.totalSpinPlays(m.parseSpinState(rows[0].state));
  }
  if (space === "casino") {
    const m = await import("./casino");
    return m.totalCasinoPlays(m.parseCasinoState(rows[0].state));
  }
  if (space === "aviator") {
    const m = await import("./aviator");
    return m.totalAviatorPlays(m.parseAviatorState(rows[0].state));
  }
  const m = await import("./arcade");
  return m.totalArcadePlays(m.parseArcadeState(rows[0].state));
}

export const host = {
  appName: "TapStar",
  spaces: SPACES,

  async goals(): Promise<TaskGoal[]> {
    return GOALS;
  },

  /** The player's current value for a goal, or null when they have never opened that part. */
  async value(tg: number, goal: string): Promise<number | null> {
    if (goal.startsWith("main.")) {
      const p = await profile(tg);
      if (!p) return null;
      switch (goal) {
        case "main.level":
          return Number(p.level) || 0;
        case "main.earned":
          return Number(p.total_earned) || 0;
        case "main.friends":
          return Number(p.referrals_count) || 0;
        case "main.games":
          return countRows("game_scores", `profile_id=eq.${p.id}`);
        case "main.ads":
          return countRows("ad_views", `profile_id=eq.${p.id}`);
        case "main.checkins":
          return countRows("daily_checkins", `profile_id=eq.${p.id}`);
      }
      return null;
    }
    if (goal === "spin.plays") return spacePlays("spin", tg);
    if (goal === "casino.plays") return spacePlays("casino", tg);
    if (goal === "arcade.plays") return spacePlays("arcade", tg);
    if (goal === "aviator.plays") return spacePlays("aviator", tg);
    if (goal === "battle.plays") {
      const seen = (await db(`battle_players?tg_id=eq.${tg}&select=tg_id&limit=1`)) as unknown[] | null;
      return seen?.length ? countRows("battle_entries", `tg_id=eq.${tg}`) : null;
    }
    const game = /^arcade\.best\.([a-z0-9]+)$/.exec(goal)?.[1];
    if (game && ARCADE_GAMES[game]) {
      const rows = (await db(
        `arcade_scores?tg_id=eq.${tg}&game=eq.${game}&select=best&order=best.desc&limit=1`,
      )) as Array<{ best: number }> | null;
      return rows?.[0] ? Number(rows[0].best) || 0 : null;
    }
    return null;
  },

  async user(space: string, initData: string): Promise<TgPlayer> {
    if (!initData) throw new Error("Open this app inside Telegram.");
    if (space === "main") {
      const { verifyInitData } = await import("./telegram.server");
      const v = verifyInitData(initData);
      return { id: Number(v.user.id), username: v.user.username, first_name: v.user.first_name };
    }
    if (space === "spin") return (await import("./spin-host.server")).requireUser(initData);
    if (space === "casino") return (await import("./casino-host.server")).requireUser(initData);
    if (space === "arcade") return (await import("./arcade-host.server")).requireUser(initData);
    if (space === "aviator") return (await import("./aviator-host.server")).requireUser(initData);
    if (space === "battle") return (await import("./battle-host.server")).requireUser(initData);
    throw new Error("Unknown part of the app.");
  },

  async admin(initData: string, _passcode?: string): Promise<void> {
    const { requireAdmin } = await import("./admin.server");
    await requireAdmin(initData);
  },

  async credit(space: string, user: TgPlayer, coins: number): Promise<void> {
    if (space === "main") {
      const ok = await db("rpc/tasklink_credit_main", { method: "POST", body: { _tg: user.id, _coins: coins } });
      if (ok !== true) throw new Error("Open TapStar once first, then claim again.");
      return;
    }
    if (space === "spin") return (await import("./spin.server")).creditAppTaskCoins(user, coins);
    if (space === "casino") return (await import("./casino.server")).creditAppTaskCoins(user, coins);
    if (space === "arcade") return (await import("./arcade.server")).creditAppTaskCoins(user, coins);
    if (space === "aviator") return (await import("./aviator.server")).creditAppTaskCoins(user, coins);
    if (space === "battle") return (await import("./battle.server")).creditAppTaskCoins(user, coins);
    throw new Error("Unknown part of the app.");
  },
};
