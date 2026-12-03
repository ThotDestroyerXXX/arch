/**
 * Timing for "About", Section A–A: main-pin progress units (0 → 1, nine screens).
 * Pure data shared by the WebGL layer (src/gl/about), the DOM (HUD, rail, cards), the
 * sound and the validation script.
 */
import { clamp01, ease, lin, smooth, sub } from '../index/schedule'

export { clamp01, ease, lin, smooth, sub }

export interface Beat {
  id: string
  /** HUD op name. */
  op: string
  start: number
  end: number
}

export const BEATS: Beat[] = [
  { id: 'pull', op: 'Pull-out', start: 0, end: 0.12 },
  { id: 'slice', op: 'Section', start: 0.12, end: 0.22 },
  { id: 'explode', op: 'Exploded', start: 0.22, end: 0.33 },
  { id: 'route', op: 'Route', start: 0.33, end: 0.41 },
  { id: 'hold', op: 'Section A–A', start: 0.41, end: 0.48 },
  { id: 'tour', op: 'Descent', start: 0.48, end: 0.9 },
  { id: 'portal', op: 'Portal', start: 0.9, end: 1.0001 },
]

type BeatId = 'pull' | 'slice' | 'explode' | 'route' | 'hold' | 'tour' | 'portal'
export const B = Object.fromEntries(BEATS.map((b) => [b.id, [b.start, b.end] as const])) as Record<BeatId, readonly [number, number]>

/** The overview is interactive (cut, drawers, fly-back) inside this window. */
export const HOLD: readonly [number, number] = [B.hold[0] - 0.004, B.hold[1] + 0.004]
/** Scroll position used for #about-l0N links from outside the pin, and the hold snap. */
export const HOLD_AT = B.hold[0] + (B.hold[1] - B.hold[0]) * 0.45

export function beatAt(p: number): Beat {
  for (let i = BEATS.length - 1; i >= 0; i--) if (p >= BEATS[i].start) return BEATS[i]
  return BEATS[0]
}

export function inHold(p: number): boolean {
  return p >= HOLD[0] && p <= HOLD[1]
}

/** Pull-out: the Index's plan sheet becomes the archive, the building grows around it. */
export const PULL = {
  /** The heading is read over the Index's sheet, then leaves. */
  head: sub(B.pull, 0.18, 0.38),
  /** Cell frames and footprints leave; the arches zip onto one line and rise. */
  frames: sub(B.pull, 0.08, 0.3),
  zip: sub(B.pull, 0.12, 0.5),
  rise: sub(B.pull, 0.3, 0.72),
  /** Plan → section: the camera tips down while the plan cut climbs the building. */
  tilt: sub(B.pull, 0.3, 0.82),
  /** The camera pulls back ("powers of ten") a little behind the tilt. */
  back: sub(B.pull, 0.34, 0.88),
  climb: sub(B.pull, 0.5, 1),
}

/** Slice: the A–A plane sweeps left → right; past it every storey is cut open. */
export const SLICE = {
  line: sub(B.slice, 0, 0.16),
  sweep: sub(B.slice, 0.1, 0.9),
  /** The dashed outline of the hidden building fades as it is revealed. */
  outline: sub(B.slice, 0.6, 1),
}

/** Exploded axonometric: storeys lift apart, hang, then slam back. */
export const EXPLODE = {
  turn: sub(B.explode, 0, 0.32),
  apart: sub(B.explode, 0.05, 0.42),
  slam: sub(B.explode, 0.66, 0.8),
  back: sub(B.explode, 0.72, 1),
}
/** The instant the storeys hit (sound, shake). */
export const SLAM_AT = EXPLODE.slam[1]

/** Route: the orange line draws through the building. */
export const ROUTE = {
  draw: sub(B.route, 0.04, 0.96),
}

/** Descent: five stops, L01 → L05; each frames its storey and shows its card. */
export const STOP = (B.tour[1] - B.tour[0]) / 5
export function stopWindow(i: number): readonly [number, number] {
  return [B.tour[0] + STOP * i, B.tour[0] + STOP * (i + 1)]
}
/** Inside a stop: the camera arrives, the card reads, then moves on. */
export const CARD_IN = 0.18
export const CARD_OUT = 0.86

/** Portal: the foundation portal's infill drops out and it opens. */
export const PORTAL_BEAT = {
  settle: sub(B.portal, 0, 0.4),
  open: sub(B.portal, 0.3, 0.85),
}

/** Dusk at each storey of the descent (bone → ink); 1 by the portal. */
const DUSK_STOP = [0.3, 0.42, 0.72, 0.88, 0.96]

/** Dusk (0 day → 1 night) at pin progress p. */
export function duskAt(p: number): number {
  if (p < B.slice[0]) return 0
  if (p < B.tour[0]) return 0.18 * ease(B.slice, p) + 0.1 * ease([B.route[0], B.hold[0]], p)
  if (p < B.portal[0]) {
    const f = (p - B.tour[0]) / STOP
    const i = Math.min(4, Math.floor(f))
    const k = smooth(0, 0.35, f - i)
    const from = i === 0 ? 0.28 : DUSK_STOP[i - 1]
    return from + (DUSK_STOP[i] - from) * k
  }
  return DUSK_STOP[4] + (1 - DUSK_STOP[4]) * ease(PORTAL_BEAT.settle, p)
}

/**
 * Dusk → the weight of night in a mix done in linear light (the Stage's ground, the
 * massing). Linear mixing reads light for most of the way; this makes the darkening
 * perceptually even.
 */
export function nightOf(dusk: number): number {
  return 1 - Math.pow(1 - clamp01(dusk), 2.2)
}

/** Tour stop (0–4) at p, its local progress 0 → 1, or −1 outside the descent. */
export function stopAt(p: number): { i: number; t: number } {
  if (p < B.tour[0] || p >= B.tour[1]) return { i: -1, t: 0 }
  const f = (p - B.tour[0]) / STOP
  const i = Math.min(4, Math.floor(f))
  return { i, t: clamp01(f - i) }
}

/** The card of stop i is on screen. */
export function cardOn(p: number, i: number): boolean {
  const s = stopAt(p)
  return s.i === i && s.t >= CARD_IN && s.t <= CARD_OUT
}

/** Stop (or the portal's foundations card) shown at p: −1 for none. */
export function cardAt(p: number): number {
  const s = stopAt(p)
  if (s.i >= 0) return s.t >= CARD_IN && s.t <= CARD_OUT ? s.i : -1
  return p >= PORTAL_BEAT.settle[1] ? 4 : -1
}
