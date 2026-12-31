import { isMonetagHang, isMonetagNoFill, runMonetagShow } from "@/lib/monetag-show";
import { loadAdsgramSdkWithRetry, loadScript, trackEngagement } from "./adKit";
import { startAviatorAd } from "@/lib/aviator.functions";
import type { AviatorAdProof } from "@/lib/aviator.server";

export interface AviatorAds {
  enabled: boolean;
  adsgramEnabled: boolean;
  adsgramBlockId: string;
  monetagEnabled: boolean;
  monetagZoneId: string;
}

/** no_click: the admin asked for a tap inside the ad and none was seen. */
/** too_many: Adsgram says the player is watching ads non-stop; restart: Adsgram says the session is too long. */
export type AviatorAdOutcome =
  | { result: "ok"; proof: AviatorAdProof }
  | { result: "skipped" | "unavailable" | "no_click" | "too_many" | "restart"; reason?: string };

/** Adsgram's own reason for the last ad it could not play, in plain words (empty when none). */
let lastAdsgramReason = "";

/** Turns Adsgram's error into words the player (and admin) can act on. */
export function adsgramReasonText(e: any): string {
  const raw = String(e?.description ?? e?.message ?? e ?? "").trim();
  if (!raw) return "";
  if (/BlockNotFound|Not found this id/i.test(raw)) return "Adsgram block ID not found. The admin should check the Aviator Adsgram block ID.";
  if (/BlockNotActive|active blockid/i.test(raw)) return "The Adsgram block is not active yet. The admin should activate it in Adsgram.";
  if (/referer|domain|platform/i.test(raw)) return "Adsgram doesn't allow ads on this bot or app address yet. The admin should check the block's bot and URL in Adsgram.";
  if (/no available ad|no ads?|fill|empty/i.test(raw)) return "Adsgram has no ad for you right now.";
  return `Adsgram: ${raw.slice(0, 120)}`;
}

/** What to tell the player when an ad didn't count. */
export function aviatorAdMessage(result: Exclude<AviatorAdOutcome["result"], "ok">, skipped = "Watch the whole ad to play.", reason?: string): string {
  if (result === "unavailable" && reason) return `${reason} Please try Monetag or try again in a minute.`;
  switch (result) {
    case "skipped":
      return skipped;
    case "no_click":
      return "Tap inside the ad to count it. Please watch another one.";
    case "too_many":
      return "You're watching ads too fast. Take a short break, then try again.";
    case "restart":
      return "Please close and reopen the app, then try again.";
    default:
      return "No ad is available right now. Please try again in a minute.";
  }
}

/**
 * What to tell the player when the ad network never confirmed an ad that played.
 */
export function notConfirmedText(provider: string, requireAdClick: boolean): string {
  if (requireAdClick) return "That ad didn't count. Remember to tap inside the ad, then try again.";
  return "Your ad is still being confirmed. Please try again in a moment.";
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
}

const inTelegram = () => typeof window !== "undefined" && Boolean((window as any).Telegram?.WebApp?.initData);

/** How long Adsgram gets to start showing an ad before Monetag takes over. */
export const ADSGRAM_START_WAIT_MS = 20_000;

async function adsgram(ads: AviatorAds, startWaitMs = ADSGRAM_START_WAIT_MS): Promise<"shown" | "skipped" | "unavailable" | "too_many" | "restart"> {
  lastAdsgramReason = "";
  if (!ads.adsgramEnabled || !ads.adsgramBlockId) return "unavailable";
  if (!inTelegram()) {
    lastAdsgramReason = "Adsgram ads only play inside Telegram.";
    return "unavailable";
  }
  const deadline = Date.now() + startWaitMs;
  try {
    await withTimeout(loadAdsgramSdkWithRetry(), startWaitMs);
    const ctrl = (window as any).Adsgram?.init?.({ blockId: String(ads.adsgramBlockId) });
    if (!ctrl || typeof ctrl.show !== "function") return "unavailable";
    // Adsgram's newer warnings, so the player is told the real reason.
    let warning: "too_many" | "restart" | null = null;
    let started = false;
    const onNonStop = () => (warning = "too_many");
    const onTooLong = () => (warning = "restart");
    const onStart = () => (started = true);
    ctrl.addEventListener?.("onNonStopShow", onNonStop);
    ctrl.addEventListener?.("onTooLongSession", onTooLong);
    ctrl.addEventListener?.("onStart", onStart);
    try {
      const shown: Promise<"shown" | "skipped" | "unavailable" | "too_many" | "restart"> = ctrl.show().then(
        () => "shown" as const,
        (e: any) => {
          if (warning) return warning;
          if (e && e.done === false && e.error === false) return "skipped" as const;
          lastAdsgramReason = adsgramReasonText(e);
          return "unavailable" as const;
        },
      );
      // If no Adsgram ad has started within the wait, give up on it so Monetag can show one.
      const gaveUp = new Promise<"timeout">((res) => {
        const tick = () => {
          if (started) return;
          if (Date.now() >= deadline) return res("timeout");
          setTimeout(tick, 250);
        };
        tick();
      });
      const first = await Promise.race([shown, gaveUp]);
      if (first === "timeout") {
        lastAdsgramReason = "Adsgram took too long to start an ad.";
        try {
          ctrl.destroy?.();
        } catch {}
        return "unavailable";
      }
      return first;
    } finally {
      ctrl.removeEventListener?.("onNonStopShow", onNonStop);
      ctrl.removeEventListener?.("onTooLongSession", onTooLong);
      ctrl.removeEventListener?.("onStart", onStart);
    }
  } catch (e) {
    lastAdsgramReason = /timeout/i.test(String((e as any)?.message ?? e)) ? "Adsgram took too long to load." : adsgramReasonText(e) || "Adsgram could not load.";
    return "unavailable";
  }
}

async function monetag(ads: AviatorAds, login: string): Promise<string | null> {
  if (!ads.monetagEnabled || !ads.monetagZoneId) return null;
  try {
    const fnName = `show_${ads.monetagZoneId}`;
    await withTimeout(loadScript("https://libtl.com/sdk.js", { "data-zone": ads.monetagZoneId, "data-sdk": fnName }), 12000);
    const showFn = (window as any)[fnName];
    if (typeof showFn !== "function") return null;
    const { ymid, mustClick } = await startAviatorAd({ data: { initData: login } });
    try {
      // The SDK can hang when no ad loads; after 90s let the server check decide (it pays only on Monetag's postback).
      await runMonetagShow(() => showFn({ type: "end", ymid, requestVar: mustClick ? "must_click" : "standard" }));
    } catch (e: any) {
      if (isMonetagNoFill(e)) return null;
      const msg = String(e?.message || e?.description || e || "");
      if (!isMonetagHang(e) && !/failed to verify the ad show/i.test(msg)) return null;
    }
    return ymid;
  } catch {
    return null;
  }
}

/** In automatic mode Adsgram plays at most once a minute; inside that minute Monetag plays instead. */
const AVIATOR_ADSGRAM_GAP_MS = 60_000;
const AVIATOR_ADSGRAM_LAST_KEY = "aviator_adsgram_last_shown";

function adsgramPlayedRecently(): boolean {
  try {
    const last = Number(localStorage.getItem(AVIATOR_ADSGRAM_LAST_KEY) || 0);
    return last > 0 && Date.now() - last < AVIATOR_ADSGRAM_GAP_MS;
  } catch {
    return false;
  }
}

function markAdsgramPlayed() {
  try {
    localStorage.setItem(AVIATOR_ADSGRAM_LAST_KEY, String(Date.now()));
  } catch {
    /* storage unavailable: nothing to remember */
  }
}

export type AviatorAdNetwork = "adsgram" | "monetag";

/** Which networks Aviator can show right now. */
export function aviatorNetworks(ads: AviatorAds): AviatorAdNetwork[] {
  const out: AviatorAdNetwork[] = [];
  if (ads.enabled && ads.adsgramEnabled && ads.adsgramBlockId) out.push("adsgram");
  if (ads.enabled && ads.monetagEnabled && ads.monetagZoneId) out.push("monetag");
  return out;
}

/**
 * Shows one rewarded ad and returns what the server needs to check it.
 * Without `only`: Adsgram first; if it has no ad or none starts within 20 seconds, Monetag.
 * With `only`: just that network (the "Adsgram" / "Monetag" buttons).
 */
export async function showAviatorAd(ads: AviatorAds, login: string, needsClick = false, only?: AviatorAdNetwork): Promise<AviatorAdOutcome> {
  // Automatic mode, under a minute since the last Adsgram ad: Monetag plays this one.
  // If Monetag can't play, Adsgram is still tried below so the player can aviator.
  const monetagFirst = !only && adsgramPlayedRecently();
  if (monetagFirst) {
    const early = await monetag(ads, login);
    if (early) return { result: "ok", proof: { provider: "monetag", ymid: early } };
  }
  const tracker = trackEngagement();
  const g = only === "monetag" ? "unavailable" : await adsgram(ads);
  if (g === "skipped") {
    tracker.abort();
    return { result: "skipped" };
  }
  if (g === "shown") {
    markAdsgramPlayed();
    // Adsgram doesn't tell the server about taps, so the app watches for the player leaving to the ad.
    // The server pays at once: full with the tap (or when no tap is needed), else the admin's percent.
    await tracker.waitForVerification(needsClick);
    return { result: "ok", proof: { provider: "adsgram", clicked: tracker.isClicked() } };
  }
  tracker.abort();
  if (only === "adsgram") return g === "too_many" || g === "restart" ? { result: g } : lastAdsgramReason ? { result: "unavailable", reason: lastAdsgramReason } : { result: "unavailable" };
  const ymid = monetagFirst ? null : await monetag(ads, login);
  if (ymid) return { result: "ok", proof: { provider: "monetag", ymid } };
  // Monetag had nothing either: pass on Adsgram's own warning, if it gave one.
  if (g === "too_many" || g === "restart") return { result: g };
  return { result: "unavailable" };
}
