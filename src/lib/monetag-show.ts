/**
 * Runs Monetag's show function safely.
 *
 * When Monetag has no ad, its SDK pops up "There are currently no ads to display" and its
 * promise can stay pending for good. We catch that message (and hide the raw popup) so the
 * app can tell the player straight away instead of waiting on a frozen button.
 */
export const MONETAG_NO_FILL = "monetag-no-fill";
export const MONETAG_HANG = "monetag-hang";

const NO_FILL_RE = /no ads? (to display|available)|currently no ads/i;

export function isMonetagNoFill(e: unknown): boolean {
  return String((e as any)?.message ?? e ?? "") === MONETAG_NO_FILL;
}

export function isMonetagHang(e: unknown): boolean {
  return String((e as any)?.message ?? e ?? "") === MONETAG_HANG;
}

type Listener = (text: string) => boolean;
let listener: Listener | null = null;
let guarded = false;
let tgGuarded = false;

const textOf = (msg: unknown) =>
  typeof msg === "string" ? msg : String((msg as any)?.message ?? (msg as any)?.title ?? msg ?? "");

/**
 * Monetag's SDK keeps its own reference to alert, taken when it loads, so swapping alert only
 * while an ad shows is too late. This puts a permanent pass-through wrapper in place first
 * (it runs when the app starts, before the SDK is loaded); it only swallows the no-ads popup
 * while one of our Monetag ads is showing.
 */
export function installMonetagAlertGuard() {
  if (typeof window === "undefined") return;
  const w = window as any;
  const wrap = (orig: any, self: any, pick: (args: any[]) => unknown) =>
    function (this: unknown, ...args: any[]) {
      if (listener && listener(textOf(pick(args)))) return;
      return orig?.apply(self, args);
    };
  if (!guarded) {
    guarded = true;
    try {
      w.alert = wrap(w.alert, w, (a) => a[0]);
    } catch {}
  }
  const tg = w.Telegram?.WebApp;
  if (!tg || tgGuarded) return;
  tgGuarded = true;
  try {
    if (tg && typeof tg.showAlert === "function") tg.showAlert = wrap(tg.showAlert, tg, (a) => a[0]);
    if (tg && typeof tg.showPopup === "function") tg.showPopup = wrap(tg.showPopup, tg, (a) => a[0]?.message ?? a[0]);
  } catch {}
}

installMonetagAlertGuard();

/** Monetag draws its ad in a new iframe within a few seconds; with no ad, none appears. */
export const MONETAG_NO_IFRAME_MS = 25_000;

export function runMonetagShow<T>(start: () => Promise<T>, hangMs = 90_000, noIframeMs = MONETAG_NO_IFRAME_MS): Promise<T> {
  installMonetagAlertGuard();
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const mine: Listener = (text) => {
      if (!NO_FILL_RE.test(text)) return false;
      finish(() => reject(new Error(MONETAG_NO_FILL)));
      return true;
    };
    const before = typeof document !== "undefined" ? new Set(Array.from(document.querySelectorAll("iframe"))) : null;
    const startedAt = Date.now();
    // The no-ads popup can come from a frame we can't reach, so also watch for the ad frame itself.
    const watch = before
      ? setInterval(() => {
          const shown = Array.from(document.querySelectorAll("iframe")).some((f) => !before.has(f));
          if (shown) clearInterval(watch!);
          else if (Date.now() - startedAt >= noIframeMs) finish(() => reject(new Error(MONETAG_NO_FILL)));
        }, 500)
      : null;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (watch) clearInterval(watch);
      if (listener === mine) listener = null;
      fn();
    };
    listener = mine;
    const timer = setTimeout(() => finish(() => reject(new Error(MONETAG_HANG))), hangMs);
    let p: Promise<T>;
    try {
      p = Promise.resolve(start());
    } catch (e) {
      finish(() => reject(e));
      return;
    }
    p.then(
      (v) => finish(() => resolve(v)),
      (e) => {
        // Some SDK versions reject with the no-ads text instead of popping it up.
        const text = String((e as any)?.message ?? (e as any)?.description ?? e ?? "");
        finish(() => reject(NO_FILL_RE.test(text) ? new Error(MONETAG_NO_FILL) : e));
      },
    );
  });
}
