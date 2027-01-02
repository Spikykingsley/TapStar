import { describe, expect, it } from "vitest";
import { normalizeArena, sideMultiplier, ticketFromHex, chanceOf } from "./battle-arena";

describe("battle arena", () => {
  it("fills defaults and clamps bad values", () => {
    const a = normalizeArena({ pvp: { feePct: 90, countdownSeconds: 1, bots: { minStake: 500, maxStake: 100 } } });
    expect(a.pvp.feePct).toBe(50);
    expect(a.pvp.countdownSeconds).toBe(5);
    expect(a.pvp.bots.maxStake).toBe(500);
    expect(a.icefire.enabled).toBe(true);
  });
  it("pays the smaller side more", () => {
    expect(sideMultiplier(100, 400, 0)).toBe(5);
    expect(sideMultiplier(400, 100, 0)).toBe(1.25);
    expect(sideMultiplier(0, 100, 5)).toBe(0);
  });
  it("turns a hash into a ticket below 1", () => {
    expect(ticketFromHex("0000000000000")).toBe(0);
    expect(ticketFromHex("fffffffffffff")).toBeLessThan(1);
    expect(chanceOf(30, 100)).toBeCloseTo(0.3);
  });
});
