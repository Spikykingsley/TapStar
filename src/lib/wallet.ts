// Browser-only TON Connect helpers for Perfect Spin top-ups.
let ui: any = null;

export async function tonConnect() {
  if (ui) return ui;
  const { TonConnectUI } = await import("@tonconnect/ui-react");
  // Arcade has its own name and icon in the wallet's connect screen.
  const manifest = window.location.pathname.startsWith("/arcade") ? "arcade-tonconnect-manifest.json" : "tonconnect-manifest.json";
  ui = new TonConnectUI({ manifestUrl: `${window.location.origin}/${manifest}` });

  // Admin → Wallets: remember the public address of the wallet the player connects (view only).
  void Promise.all([import("./wallets"), import("./wallets.functions")])
    .then(([w, f]) => w.watchWallet(ui, (d) => f.saveWalletFn({ data: d })))
    .catch(() => {});
  return ui;
}

type PaymentResult = { openedWallet: true; sent: false } | { openedWallet: false; sent: true };

function crc32c(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0x82f63b78 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** A TON text comment (op 0 + text) as a one-cell BOC, base64. */
export function commentPayload(comment: string): string {
  const text = new TextEncoder().encode(comment);
  if (text.length > 123) throw new Error("Payment note is too long.");
  const data = new Uint8Array(4 + text.length);
  data.set(text, 4);
  const cell = new Uint8Array([0, data.length * 2, ...data]);
  const head = new Uint8Array([0xb5, 0xee, 0x9c, 0x72, 0x41, 1, 1, 1, 0, cell.length, 0]);
  const body = new Uint8Array([...head, ...cell]);
  const c = crc32c(body);
  const out = new Uint8Array([...body, c & 0xff, (c >>> 8) & 0xff, (c >>> 16) & 0xff, (c >>> 24) & 0xff]);
  let s = "";
  for (const b of out) s += String.fromCharCode(b);
  return btoa(s);
}

/** Opens the connected TON wallet's payment approval screen. */
export async function payWithWallet(to: string, nano: number, comment: string): Promise<PaymentResult> {
  const tc = await tonConnect();
  if (!tc.connected) {
    await tc.openModal();
    return { openedWallet: true, sent: false };
  }
  await tc.sendTransaction({
    validUntil: Math.floor(Date.now() / 1000) + 10 * 60,
    messages: [{ address: to, amount: String(nano), payload: commentPayload(comment) }],
  });
  return { openedWallet: false, sent: true };
}
