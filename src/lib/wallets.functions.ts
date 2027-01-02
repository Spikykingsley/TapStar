// Admin → Wallets: server functions. Same file in every app.
import { createServerFn } from "@tanstack/react-start";

type Admin = { initData: string; passcode?: string };

export const saveWalletFn = createServerFn({ method: "POST" })
  .inputValidator((d: { initData: string; space: string; address: string; walletApp?: string }) => d)
  .handler(async ({ data }) => {
    const { saveWallet } = await import("./wallets.server");
    return saveWallet(String(data.initData ?? ""), String(data.space ?? "main"), String(data.address ?? ""), String(data.walletApp ?? ""));
  });

export const adminWalletsFn = createServerFn({ method: "POST" })
  .inputValidator((d: Admin) => d)
  .handler(async ({ data }) => {
    const { adminWallets } = await import("./wallets.server");
    return adminWallets(String(data.initData ?? ""), String(data.passcode ?? ""));
  });

export const adminWalletBalancesFn = createServerFn({ method: "POST" })
  .inputValidator((d: Admin & { raws: string[] }) => d)
  .handler(async ({ data }) => {
    const { adminWalletBalances } = await import("./wallets.server");
    return adminWalletBalances(String(data.initData ?? ""), Array.isArray(data.raws) ? data.raws.map(String) : [], String(data.passcode ?? ""));
  });

export const adminWalletDetailsFn = createServerFn({ method: "POST" })
  .inputValidator((d: Admin & { raw: string }) => d)
  .handler(async ({ data }) => {
    const { adminWalletDetails } = await import("./wallets.server");
    return adminWalletDetails(String(data.initData ?? ""), String(data.raw ?? ""), String(data.passcode ?? ""));
  });
