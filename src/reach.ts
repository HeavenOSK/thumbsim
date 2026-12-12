import { t as translate } from './i18n.ts'

// Coordinates run from the top left to the bottom right of the active display.
export type Point = { x: number; y: number }
export type Setup = {
  device: 'mini' | 'standard' | 'max'
  side: 'left' | 'right'
  span: number // Thumb–index span on a flat surface, mm
  grip: number // Index finger height above the bottom of the case, mm
}
export type Status = 'easy' | 'stretch' | 'outside'
export type Assessment = { status: Status; actual: Point; margin: number }
type Device = {
  name: string
  width: number
  height: number
  depth: number
  screenW: number
  screenH: number
}

// Nominal rectangular display area, centred in the case. Rounded corners
// and cutouts (and case accessories) are not modelled.
function phone(
  name: string,
  width: number,
  height: number,
  depth: number,
  pxWidth: number,
  pxHeight: number,
  ppi: number,
): Device {
  return {
    name,
    width,
    height,
    depth,
    screenW: (pxWidth * 25.4) / ppi,
    screenH: (pxHeight * 25.4) / ppi,
  }
}

// https://support.apple.com/ja-jp/{111873,121029,121032}
export const devices: Record<Setup['device'], Device> = {
  mini: phone('iPhone 13 mini', 64.2, 131.5, 7.65, 1080, 2340, 476),
  standard: phone('iPhone 16', 71.6, 147.6, 7.8, 1179, 2556, 460),
  max: phone('iPhone 16 Pro Max', 77.6, 163, 8.25, 1320, 2868, 460),
}

// Test conditions, not population percentiles.
export const spans = [170, 180, 190, 200, 210]
export const indexDepth = 56
export const easyInset = 16 // Heuristic buffer, not a measured comfort threshold.

// Bergstrom-Lehtovirta & Oulasvirta, CHI '14, eq. 5.
// https://www.netlab.tkk.fi/~oulasvir/pubs/paper2117.pdf
// Straight index finger perpendicular to the side, mirrored for the left hand.
// Use screen mm from the gripping edge towards the far edge (u) and down
// the screen (v). The maximum reach curve is u = peak - a (v - vertex)^2.
const a = 0.013
function model({ device, span, grip }: Setup) {
  const { width, height, screenW, screenH } = devices[device]
  const peak = span - 0.743 * indexDepth - 64.655 - (width - screenW) / 2
  const vertex = height - grip + 15.996 - (height - screenH) / 2
  return { peak, vertex, screenW, screenH }
}

// A negative-to-positive crossing (or the closest endpoint).
function bisect(low: number, high: number, f: (t: number) => number) {
  for (let i = 0; i < 36; i++) {
    const mid = (low + high) / 2
    if (f(mid) < 0) low = mid
    else high = mid
  }
  return (low + high) / 2
}

// Intentionally unclipped, so a caller can distinguish an entirely covered
// row from one outside the reach envelope.
export function boundary(setup: Setup, y: number, easy = false): number {
  const { screenW, screenH, peak, vertex } = model(setup)
  const v = Math.abs(y * screenH - vertex)
  let u = peak - a * v * v
  if (easy) {
    // Move along the normal, preserving a constant margin even on steep slopes.
    const t = bisect(
      v,
      v + easyInset,
      (t) => t - v - (easyInset * (2 * a * t)) / Math.sqrt(1 + (2 * a * t) ** 2),
    )
    u = peak - a * t * t - easyInset / Math.sqrt(1 + (2 * a * t) ** 2)
  }
  return setup.side === 'right' ? 1 - u / screenW : u / screenW
}

export function assess(setup: Setup, target: Point): Assessment {
  const { screenW, screenH, peak, vertex } = model(setup)
  const right = setup.side === 'right'
  const u = (right ? 1 - target.x : target.x) * screenW
  const offset = target.y * screenH - vertex
  const v = Math.abs(offset)
  const outside = u > peak - a * v * v + 1e-8

  // Minimise squared distance to the parabola on the same side of its
  // vertex. For unreachable taps, stop at the gripping edge of the display.
  const atEdge = Math.sqrt(peak / a)
  const t = bisect(
    0,
    outside ? atEdge : Math.max(v, atEdge),
    (t) => t - v + 2 * a * t * (u - peak + a * t * t),
  )
  const reach = peak - a * t * t
  const distance = Math.hypot(u - reach, v - t)
  if (!outside) {
    return { status: distance + 1e-8 >= easyInset ? 'easy' : 'stretch', actual: target, margin: distance }
  }
  const actual = {
    x: right ? 1 - reach / screenW : reach / screenW,
    y: (vertex + Math.sign(offset) * t) / screenH,
  }
  return { status: 'outside', actual, margin: -distance }
}

export function assessPath(setup: Setup, path: Point[]): Assessment & { target: Point } {
  const first = path[0]
  if (!first)
    throw new RangeError(
      translate('操作には少なくとも1点が必要です。', 'An interaction needs at least one point.'),
    )
  // Both reach regions are convex. For a polyline, the worst margin is at
  // one of its vertices, including intermediate waypoints of a drag.
  let worst = { ...assess(setup, first), target: first }
  for (const target of path.slice(1)) {
    const result = assess(setup, target)
    if (result.margin < worst.margin) worst = { ...result, target }
  }
  return worst
}
