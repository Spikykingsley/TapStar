// Remembers the player's already-connected TON wallet when they open the app (Admin → Wallets).
// Loads the wallet SDK only when this browser already holds a TON Connect session.
import { useEffect } from "react";
import { hasTonConnectSession } from "@/lib/wallets";

export function WalletSaver({ skipPaths = [] }: { skipPaths?: string[] }) {
  useEffect(() => {
    if (typeof window === "undefined" || !hasTonConnectSession()) return;
    if (skipPaths.some((p) => window.location.pathname.startsWith(p))) return;
    const t = window.setTimeout(() => {
      import("@/lib/wallet")
        .then((m) => m.tonConnect())
        .catch(() => {});
    }, 3000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
