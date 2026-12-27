// Synchronised scrolling as a monotone, piecewise-linear change of variable.
//
// The editor position is measured in source lines (λ, fractional) and the
// preview position in pixels (y). Block elements of the preview give knots
// (λ_i, y_i). Adding the end points (0, 0) and (λ_max, y_max) and keeping only
// strictly increasing knots inside that box gives an increasing bijection
// φ: [0, λ_max] → [0, y_max]; the reverse direction uses φ⁻¹. So the two panes
// reach the top and the bottom together and scrolling back and forth cannot drift.

export type Knot = readonly [number, number];

export function buildKnots(anchors: Knot[], xMax: number, yMax: number): Knot[] {
  const knots: Knot[] = [[0, 0]];
  for (const [x, y] of anchors) {
    const [px, py] = knots[knots.length - 1];
    if (x > px && y > py && x < xMax && y < yMax) knots.push([x, y]);
  }
  knots.push([Math.max(xMax, 0), Math.max(yMax, 0)]);
  return knots;
}

/** φ(v) for from = 0, φ⁻¹(v) for from = 1. Values outside the range are clamped. */
export function interpolate(knots: Knot[], v: number, from: 0 | 1 = 0): number {
  const to = from === 0 ? 1 : 0;
  const last = knots.length - 1;
  if (v <= knots[0][from]) return knots[0][to];
  if (v >= knots[last][from]) return knots[last][to];
  let lo = 0, hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (knots[mid][from] <= v) lo = mid; else hi = mid;
  }
  const a = knots[lo], b = knots[hi];
  const span = b[from] - a[from];
  return span > 0 ? a[to] + ((v - a[from]) / span) * (b[to] - a[to]) : a[to];
}
