// Ad helpers for TapStar Aviator: loading the Adsgram and Monetag SDKs, and seeing whether
// the player tapped inside an ad (they leave the app to open it).
import { installMonetagAlertGuard } from "@/lib/monetag-show";

const ADSGRAM_SCRIPT_URL = "https://sad.adsgram.ai/js/sad.min.js";
let adsgramScriptPromise: Promise<void> | null = null;

export function loadScript(src: string, attributes: Record<string, string> = {}): Promise<void> {
  // Monetag's SDK keeps the alert it finds when it loads; put our no-ads guard there first.
  if (src.includes("libtl.com")) installMonetagAlertGuard();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    Object.entries(attributes).forEach(([k, v]) => script.setAttribute(k, v));
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load script: ${src}`));
    document.head.appendChild(script);
  });
}

export function loadAdsgramSdk(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  const win = window as any;
  if (win.Adsgram && typeof win.Adsgram.init === "function") return Promise.resolve();
  if (adsgramScriptPromise) return adsgramScriptPromise;

  adsgramScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${ADSGRAM_SCRIPT_URL}"]`
    );
    existing?.remove();

    const script = document.createElement("script");
    script.src = ADSGRAM_SCRIPT_URL;
    script.async = true;

    let settled = false;
    const cleanup = () => {
      script.removeEventListener("load", onLoad);
      script.removeEventListener("error", onError);
      window.clearTimeout(timeoutId);
    };
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) {
        script.remove();
        adsgramScriptPromise = null;
        reject(error);
      } else {
        resolve();
      }
    };
    const onLoad = () => {
      if (win.Adsgram && typeof win.Adsgram.init === "function") {
        finish();
      } else {
        finish(new Error("Adsgram SDK loaded, but initializer is unavailable."));
      }
    };
    const onError = () => finish(new Error("Adsgram SDK could not be downloaded. Check your connection and try again."));
    const timeoutId = window.setTimeout(
      () => finish(new Error("Adsgram SDK loading timed out. Please try again.")),
      25000
    );

    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });
    document.head.appendChild(script);
  });

  return adsgramScriptPromise;
}

/** Loads Adsgram, trying a second time after a short pause (weak networks often fail once). */
export async function loadAdsgramSdkWithRetry(): Promise<void> {
  try {
    await loadAdsgramSdk();
  } catch {
    await new Promise((r) => setTimeout(r, 1500));
    await loadAdsgramSdk();
  }
}


export function trackEngagement() {
  const startedAt = Date.now();
  let clicked = false;

  const markClicked = () => {
    if (Date.now() - startedAt < 1200) return;
    clicked = true;
  };

  const onVisibilityChange = () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      markClicked();
    }
  };

  // Telegram tells the mini app when it goes to the background (the player left to open the ad).
  const tg = typeof window !== "undefined" ? (window as any).Telegram?.WebApp : undefined;
  const onTgDeactivated = () => markClicked();

  if (typeof window !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", markClicked);
    window.addEventListener("blur", onWindowBlur);
    try { tg?.onEvent?.("deactivated", onTgDeactivated); } catch { /* older Telegram */ }
  }

  function onWindowBlur() {
    // The ad's own frame takes focus while it plays, so only count a blur while the page is hidden.
    if (typeof document !== "undefined" && document.visibilityState === "hidden") markClicked();
  }

  const cleanup = () => {
    if (typeof window !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", markClicked);
      window.removeEventListener("blur", onWindowBlur);
      try { tg?.offEvent?.("deactivated", onTgDeactivated); } catch { /* older Telegram */ }
    }
  };

  return {
    isClicked() {
      return clicked;
    },
    async waitForVerification(needsClick: boolean, graceMs = 2800): Promise<{ clicked: boolean; durationMs: number }> {
      const initialDuration = Date.now() - startedAt;

      if (!needsClick || clicked) {
        cleanup();
        return { clicked: true, durationMs: initialDuration };
      }

      return new Promise((resolve) => {
        let done = false;

        const finishCheck = () => {
          if (done) return;
          done = true;
          cleanup();
          resolve({ clicked, durationMs: Date.now() - startedAt });
        };

        const onRedirectDetected = () => {
          if (typeof document !== "undefined" && document.visibilityState === "hidden") {
            clicked = true;
          }
        };

        const onUserReturn = () => {
          if (typeof document !== "undefined" && document.visibilityState === "visible" && clicked) {
            clearTimeout(timer);
            finishCheck();
          }
        };

        if (typeof window !== "undefined") {
          document.addEventListener("visibilitychange", onRedirectDetected);
          document.addEventListener("visibilitychange", onUserReturn);
        }

        const timer = setTimeout(() => {
          if (typeof window !== "undefined") {
            document.removeEventListener("visibilitychange", onRedirectDetected);
            document.removeEventListener("visibilitychange", onUserReturn);
          }
          finishCheck();
        }, graceMs);
      });
    },
    abort() {
      cleanup();
    },
  };
}

