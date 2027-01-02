// Admin → Wallets — what is special about TapStar: where saved/withdrawal addresses and player names live.
import { taskLinkDb as db } from "./tasklink.server";

type Payout = { tg: number; address: string; source: string; username?: string; first_name?: string; at?: string };

const PARTS: Array<[string, string]> = [
  ["spin", "Perfect Spin"],
  ["casino", "Casino"],
  ["arcade", "Arcade"],
  ["aviator", "Lucky Pilot"],
  ["battle", "TapStar Battle"],
];

export const walletHost = {
  async payouts(): Promise<Payout[]> {
    const [saved, main, ...parts] = await Promise.all([
      db("profiles?select=telegram_id,username,first_name,ton_wallet,updated_at&ton_wallet=not.is.null&limit=50000").catch(() => []),
      db("withdrawals?select=ton_wallet,created_at,profiles(telegram_id,username,first_name)&ton_wallet=not.is.null&order=created_at.desc&limit=20000").catch(() => []),
      ...PARTS.map(([t]) => db(`${t}_withdrawals?select=tg_id,username,first_name,wallet,created_at&order=created_at.desc&limit=20000`).catch(() => [])),
    ]);
    const out: Payout[] = [];
    for (const p of (saved ?? []) as any[]) {
      out.push({ tg: Number(p.telegram_id), address: String(p.ton_wallet ?? ""), source: "Saved on TapStar Wallet page", username: p.username, first_name: p.first_name, at: p.updated_at });
    }
    for (const w of (main ?? []) as any[]) {
      const p = Array.isArray(w.profiles) ? w.profiles[0] : w.profiles;
      if (!p) continue;
      out.push({ tg: Number(p.telegram_id), address: String(w.ton_wallet ?? ""), source: "Withdrawal in TapStar", username: p.username, first_name: p.first_name, at: w.created_at });
    }
    parts.forEach((rows, i) => {
      for (const w of (rows ?? []) as any[]) {
        out.push({ tg: Number(w.tg_id), address: String(w.wallet ?? ""), source: `Withdrawal in ${PARTS[i][1]}`, username: w.username, first_name: w.first_name, at: w.created_at });
      }
    });
    return out;
  },

  async names(tgs: number[]): Promise<Record<number, { username?: string; first_name?: string }>> {
    const out: Record<number, { username?: string; first_name?: string }> = {};
    for (let i = 0; i < tgs.length; i += 200) {
      const ids = tgs.slice(i, i + 200).join(",");
      const rows = ((await db(`profiles?select=telegram_id,username,first_name&telegram_id=in.(${ids})`).catch(() => [])) ?? []) as any[];
      for (const r of rows) out[Number(r.telegram_id)] = { username: r.username ?? "", first_name: r.first_name ?? "" };
    }
    return out;
  },
};
