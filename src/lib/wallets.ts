// Admin → Wallets: shared types and the browser helper that remembers a player's connected
// TON wallet address. Same file in every app. Only the PUBLIC address is ever saved —
// TON Connect never shares keys or recovery phrases, so nobody can move a player's funds.

export type WalletPlayer = { tg: number; username: string; first_name: string };

export type WalletRow = {
  raw: string; // 0:hex, used to group every form of the same address
  address: string; // friendly UQ… form
  players: WalletPlayer[];
  connected: boolean; // connected with TON Connect in the app
  payout: boolean; // used as a withdrawal address
  sources: string[]; // e.g. "Connected in Perfect Spin", "Withdrawal in Casino"
  lastSeen: string | null;
};

export type WalletsView = { appName: string; rows: WalletRow[]; tonapiKeySet: boolean; setupNeeded: string | null };

export type WalletBalance = { raw: string; ton: number; status: string; lastActivity: number | null; name: string | null };

export type WalletEvent = { time: number; lines: Array<{ type: string; text: string; value: string; ok: boolean }>; pending: boolean };

export type WalletDetails = {
  balance: WalletBalance;
  tokens: Array<{ symbol: string; name: string; amount: number; usd: number | null; verified: boolean }>;
  events: WalletEvent[];
};

const SAVED_KEY = "wallet-links-saved";

/** True when this browser already holds a TON Connect session, so loading the SDK is worth it. */
export function hasTonConnectSession(): boolean {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? "";
      if (k.startsWith("ton-connect-storage_bridge-connection") && localStorage.getItem(k)) return true;
    }
  } catch {
    /* storage blocked */
  }
  return false;
}

/**
 * Saves the player's connected wallet address (at most once per browser session per address).
 * `save` is the app's server function; failures are silent so players never see them.
 */
export async function rememberWallet(
  rawAddress: string | undefined | null,
  walletApp: string | undefined,
  save: (d: { initData: string; space: string; address: string; walletApp: string }) => Promise<unknown>,
): Promise<void> {
  if (typeof window === "undefined" || !rawAddress) return;
  const initData = String((window as any).Telegram?.WebApp?.initData ?? "");
  if (!initData) return;
  const space = window.location.pathname.split("/")[1] || "main";
  const key = `${space}|${rawAddress}`;
  let saved: string[] = [];
  try {
    saved = JSON.parse(sessionStorage.getItem(SAVED_KEY) ?? "[]");
  } catch {
    saved = [];
  }
  if (saved.includes(key)) return;
  try {
    await save({ initData, space, address: rawAddress, walletApp: walletApp ?? "" });
    sessionStorage.setItem(SAVED_KEY, JSON.stringify([...saved, key].slice(-20)));
  } catch {
    /* not critical */
  }
}

/** Connects `rememberWallet` to a TON Connect UI instance: now, and whenever the wallet changes. */
export function watchWallet(
  ui: any,
  save: (d: { initData: string; space: string; address: string; walletApp: string }) => Promise<unknown>,
): () => void {
  const apply = (w: any) => void rememberWallet(w?.account?.address, w?.device?.appName ?? w?.name, save);
  Promise.resolve(ui?.connectionRestored)
    .then(() => apply(ui?.wallet))
    .catch(() => {});
  const off = ui?.onStatusChange?.((w: any) => apply(w));
  return typeof off === "function" ? off : () => {};
}
