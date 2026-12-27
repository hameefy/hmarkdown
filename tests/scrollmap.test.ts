import { describe, expect, it } from "vitest";
import { buildKnots, interpolate, type Knot } from "../src/editor/scrollmap";

/** A small reproducible generator (mulberry32). */
function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("synchronised scrolling map", () => {
  it("is increasing, fixes both ends and is inverted by the reverse direction", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = random(seed);
      const xMax = 1 + 500 * r(), yMax = 1 + 20000 * r();
      // Unordered, repeated and out-of-range anchors, as footnotes and raw HTML can give.
      const anchors: Knot[] = Array.from({ length: 40 }, () => [1.2 * xMax * r(), 1.2 * yMax * r()]);
      anchors.sort((a, b) => a[0] - b[0]);
      const k = buildKnots(anchors, xMax, yMax);
      expect(interpolate(k, 0)).toBe(0);
      expect(interpolate(k, xMax)).toBeCloseTo(yMax, 6);
      let previous = -1;
      for (let i = 0; i <= 50; i++) {
        const x = (xMax * i) / 50;
        const y = interpolate(k, x);
        expect(y).toBeGreaterThan(previous);
        expect(interpolate(k, y, 1)).toBeCloseTo(x, 6);
        previous = y;
      }
    }
  });

  it("passes through the anchors", () => {
    const k = buildKnots([[10, 300], [20, 350]], 40, 1000);
    expect(interpolate(k, 10)).toBe(300);
    expect(interpolate(k, 15)).toBe(325);
    expect(interpolate(k, 350, 1)).toBe(20);
  });

  it("copes with a pane that cannot scroll", () => {
    expect(interpolate(buildKnots([], 0, 500), 0)).toBe(0);
    expect(interpolate(buildKnots([], 30, 0), 30)).toBe(0);
    expect(interpolate(buildKnots([], 0, 0), 5)).toBe(0);
  });
});
