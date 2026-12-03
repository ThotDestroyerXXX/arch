/**
 * Timing for "Index", the parallèle: main-pin progress units (0 → 1, eight screens).
 * Pure data shared by the WebGL layer (src/gl/index), the DOM (HUD, labels, controls),
 * the sound and the validation script.
 *
 * World layout (modules): every arch is drawn at a clear span of 1 module on the ground
 * plane y = 0, its face toward +z. Same scale swaps modules for metres.
 */

export interface Beat {
  id: string
  /** HUD op name. */
  op: string
  start: number
  end: number
}

export const BEATS: Beat[] = [
  { id: 'tile', op: 'Tile', start: 0, end: 0.12 },
  { id: 'rise', op: 'Rise', start: 0.12, end: 0.38 },
  { id: 'drop', op: 'Elevation', start: 0.38, end: 0.55 },
  { id: 'scale', op: 'Same scale', start: 0.55, end: 0.72 },
  { id: 'gather', op: 'Gather', start: 0.72, end: 0.82 },
  { id: 'hold', op: 'Catalogue', start: 0.82, end: 0.92 },
  { id: 'fold', op: 'Fold', start: 0.92, end: 1.0001 },
]

export const B = Object.fromEntries(BEATS.map((b) => [b.id, [b.start, b.end] as const])) as Record<
  'tile' | 'rise' | 'drop' | 'scale' | 'gather' | 'hold' | 'fold',
  readonly [number, number]
>

/** The catalogue is live (controls enabled) inside this window. */
export const HOLD: readonly [number, number] = [B.hold[0] - 0.006, B.hold[1] + 0.004]

/** Scroll position used for #index/a-NN deep links and the hold snap. */
export const HOLD_AT = B.hold[0] + (B.hold[1] - B.hold[0]) * 0.4

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x
}

export function smooth(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0))
  return t * t * (3 - 2 * t)
}

/** Linear 0 → 1 across a window. */
export function lin(w: readonly [number, number], p: number): number {
  return clamp01((p - w[0]) / (w[1] - w[0]))
}

/** Smooth 0 → 1 across a window. */
export function ease(w: readonly [number, number], p: number): number {
  return smooth(w[0], w[1], p)
}

/** Sub-window of a beat: fractions f0 → f1 of it. */
export function sub(w: readonly [number, number], f0: number, f1: number): readonly [number, number] {
  return [w[0] + (w[1] - w[0]) * f0, w[0] + (w[1] - w[0]) * f1]
}

export function beatAt(p: number): Beat {
  for (let i = BEATS.length - 1; i >= 0; i--) if (p >= BEATS[i].start) return BEATS[i]
  return BEATS[0]
}

export function inHold(p: number): boolean {
  return p >= HOLD[0] && p <= HOLD[1]
}

// ── Sub-windows shared by the layer, the DOM and the sound ──

/** Tile: the 2 × 2 hand-off sheet unfolds into the full grid. */
export const TILE = {
  /** The heading is read over Work's sheet, then leaves. */
  head: sub(B.tile, 0.2, 0.4),
  /** The four studies slide to their grid cells (the camera pulls back with them)… */
  slide: sub(B.tile, 0.3, 0.64),
  /** …then the other 20 cells draw in, outward. */
  cells: sub(B.tile, 0.6, 0.98),
}

/** Rise: the camera tilts to isometric while a diagonal wave builds the arches. */
export const RISE = {
  tilt: sub(B.rise, 0, 0.7),
  /** Build wave: the first arch starts at 0.04, the last finishes at 0.96 of the beat. */
  wave: sub(B.rise, 0.04, 0.96),
  /** Fraction of the wave window one arch takes to build. */
  each: 0.42,
}

/** Drop: yaw → 0, pitch → 0; the rows zip onto one ground line. */
export const DROP = {
  turn: sub(B.drop, 0, 0.55),
  zip: sub(B.drop, 0.3, 0.85),
  dims: sub(B.drop, 0.55, 1),
}

/** Same scale: truck along the strip, then every arch grows to its true size. */
export const SCALE = {
  truck: sub(B.scale, 0, 0.42),
  grow: sub(B.scale, 0.4, 0.92),
}

/** Gather: back to fit, the strip folds back into the grid, the camera tilts to axo. */
export const GATHER = {
  shrink: sub(B.gather, 0, 0.4),
  fold: sub(B.gather, 0.2, 0.9),
  tilt: sub(B.gather, 0.25, 1),
}

/** Fold: the arches sink into their footprints (the rise reversed), camera overhead. */
export const FOLD = {
  sink: sub(B.fold, 0, 0.7),
  turn: sub(B.fold, 0.1, 0.85),
}

/** Build of one arch (0 → 1) on the rise wave; `delay` 0 → 1 across the sheet. */
export function buildOf(p: number, delay: number): number {
  const w = lin(RISE.wave, p)
  return clamp01((w - delay * (1 - RISE.each)) / RISE.each)
}
