import { describe, expect, it } from "vitest";
import { adCooldownMs, afterBonus, afterPlayBonus, bonusBlocked, normalizeSpin, parseSpinState, playBonusBlocked, fmtCountdown } from "./spin";

const cfg = (() => {
  const c = normalizeSpin({});
  c.enabled = true;
  c.minGapSeconds = 0;
  c.adReward = { ...c.adReward, enabled: true, dailyLimit: 0, adsgramCooldownSeconds: 300 };
  c.playBonus = { ...c.playBonus, enabled: true, dailyAds: 0 };
  return c;
})();
const game = (Object.keys(cfg.games) as Array<keyof typeof cfg.games>).find((g) => cfg.games[g].enabled)!;
cfg.games[game].dailyLimit = 5;

describe("shared ad cooldown", () => {
  const day = "2026-12-29";
  const t0 = 1_000_000_000_000;
  it("blocks both ad spots after a Watch ads ad", () => {
    const s = afterBonus(parseSpinState({}), day, t0);
    expect(adCooldownMs(cfg, s, t0 + 10_000)).toBe(290_000);
    expect(bonusBlocked(cfg, s, day, t0 + 10_000, true)).toMatch(/4:50/);
    expect(playBonusBlocked(cfg, s, game, day, true, t0 + 10_000)).toMatch(/cooldown/);
    expect(bonusBlocked(cfg, s, day, t0 + 300_000, true)).toBeNull();
  });
  it("blocks both ad spots after a Game bonus ad", () => {
    const s = afterPlayBonus(cfg, parseSpinState({}), game, day, 3, t0);
    expect(bonusBlocked(cfg, s, day, t0 + 1000, true)).toMatch(/cooldown/);
    expect(playBonusBlocked(cfg, s, game, day, true, t0 + 1000)).toMatch(/cooldown/);
  });
  it("is off at 0", () => {
    const c = { ...cfg, adReward: { ...cfg.adReward, adsgramCooldownSeconds: 0 } };
    expect(adCooldownMs(c, afterBonus(parseSpinState({}), day, t0), t0)).toBe(0);
  });
  it("formats", () => {
    expect(fmtCountdown(45_000)).toBe("45s");
    expect(fmtCountdown(299_100)).toBe("5:00");
  });
});
