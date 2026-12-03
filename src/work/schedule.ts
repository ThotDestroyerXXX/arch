/**
 * Timing for "Work", the descent: main-pin progress units (0 → 1, seven screens).
 * Pure data shared by the WebGL layer (src/gl/work), the DOM (HUD, text, rail), the
 * sound and the validation script, so every readout matches what is being built.
 *
 * World layout (metres): the ground plane is y = 0; floor k (0–3) is y = −24·(k+1);
 * the shaft runs down the y axis.
 */

export const FLOOR_GAP = 24
/** Eye height above a floor. */
export const EYE = 1.7
/** Shaft radius (iris, paving disc, wall cylinder). */
export const SHAFT_R = 7.2
/** Half side of the square openings in floors 2 and 3 (net, pit). */
export const PIT = 4.5
/** Height of each hall before the shaft wall resumes above it. */
export const HALL_H = 12

export function floorY(i: number): number {
  return -FLOOR_GAP * (i + 1)
}

export interface Phase {
  op: string
  start: number
  end: number
}

/** Operations, in order: the HUD reads the current one. */
export const PHASES: Phase[] = [
  { op: 'Set out', start: 0, end: 0.014 },
  { op: 'Iris', start: 0.014, end: 0.045 },
  { op: 'Fall', start: 0.045, end: 0.075 },
  { op: 'Stamp', start: 0.075, end: 0.185 },
  { op: 'Lens', start: 0.185, end: 0.255 },
  { op: 'Crack', start: 0.255, end: 0.267 },
  { op: 'Shatter', start: 0.267, end: 0.298 },
  { op: 'Re-stack', start: 0.298, end: 0.33 },
  { op: 'Spring', start: 0.33, end: 0.37 },
  { op: 'Vault', start: 0.37, end: 0.42 },
  { op: 'Explode', start: 0.42, end: 0.485 },
  { op: 'Net', start: 0.485, end: 0.503 },
  { op: 'Sag', start: 0.503, end: 0.522 },
  { op: 'Invert', start: 0.522, end: 0.56 },
  { op: 'Breathe', start: 0.56, end: 0.6 },
  { op: 'Spin', start: 0.6, end: 0.7 },
  { op: 'Drop', start: 0.7, end: 0.735 },
  { op: 'Slam', start: 0.735, end: 0.765 },
  { op: 'Formwork', start: 0.765, end: 0.805 },
  { op: 'Pour', start: 0.805, end: 0.835 },
  { op: 'Strike', start: 0.835, end: 0.85 },
  { op: 'Cut', start: 0.85, end: 0.875 },
  { op: 'Rebar', start: 0.875, end: 0.93 },
  { op: 'Rise', start: 0.93, end: 0.96 },
  { op: 'Plan', start: 0.96, end: 1.0001 },
]

/** Each phase's window, by name. */
export const W = Object.fromEntries(PHASES.map((p) => [p.op, [p.start, p.end] as const])) as Record<
  string,
  readonly [number, number]
>

export type Mechanic = 'lens' | 'explode' | 'spin' | 'rebar'

export interface Floor {
  id: string
  index: number
  /** Hold: built, text in, pointer mechanic live. */
  hold: readonly [number, number]
  mechanic: Mechanic
}

export const FLOORS: Floor[] = [
  { id: 'st-01', index: 0, hold: W.Lens, mechanic: 'lens' },
  { id: 'st-02', index: 1, hold: W.Explode, mechanic: 'explode' },
  { id: 'st-03', index: 2, hold: W.Spin, mechanic: 'spin' },
  { id: 'st-04', index: 3, hold: W.Rebar, mechanic: 'rebar' },
]

/** Floor the camera is on (0–3); −1 above ground, 4 on the plan. */
const FLOOR_BOUNDS = [0.045, 0.285, 0.54, 0.72, 0.96]
export function floorAt(p: number): number {
  let f = -1
  for (const b of FLOOR_BOUNDS) if (p >= b) f++
  return f
}

/** Floor whose hold window contains p, or −1. */
export function holdAt(p: number): number {
  for (const f of FLOORS) if (p >= f.hold[0] && p <= f.hold[1]) return f.index
  return -1
}

export function phaseAt(p: number): Phase {
  for (let i = PHASES.length - 1; i >= 0; i--) if (p >= PHASES[i].start) return PHASES[i]
  return PHASES[0]
}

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

// ── Study build drivers (0 → 1), shared by the shaders and the readouts ──

export const AQUEDUCT_BAYS = 14
/** Aqueduct: one stamp sequence over the Stamp window. Bay i lands at landAt(i). */
export function stampAt(p: number): number {
  return lin(W.Stamp, p)
}
/** Stamp-local time at which bay i has landed (its drop starts 0.15 earlier). */
export function bayLandsAt(i: number): number {
  return (i / AQUEDUCT_BAYS) * 0.85 + 0.15
}

/** Nave: stones gather into ribs over Re-stack (they start converging late in the fall). */
export function gatherAt(p: number): number {
  return lin([W.Shatter[0] + 0.018, W['Re-stack'][1]], p)
}

/** Gate: formwork lifts, one per hard step. */
export const GATE_LIFTS = 9
export function liftsAt(p: number): number {
  return Math.min(GATE_LIFTS, Math.floor(lin(W.Formwork, p) * GATE_LIFTS + 1e-6))
}

/** The podium slab hits the floor. */
export const SLAM_IMPACT = 0.748

/** Live numbers for a study's data list: [count, load fraction 0 → 1]. */
export function buildAt(index: number, p: number): { count: number; built: number } {
  switch (index) {
    case 0: {
      const s = stampAt(p)
      let n = 0
      for (let i = 0; i < AQUEDUCT_BAYS; i++) if (s >= bayLandsAt(i)) n++
      return { count: n, built: n / AQUEDUCT_BAYS }
    }
    case 1: {
      const g = gatherAt(p)
      const fabric = lin([W.Spring[0], W.Vault[1] - 0.01], p)
      return { count: g, built: 0.5 * g + 0.5 * fabric }
    }
    case 2: {
      const shell = lin([W.Invert[0] + 0.01, W.Invert[1]], p)
      return { count: shell, built: shell }
    }
    default: {
      const pour = lin(W.Pour, p)
      return { count: liftsAt(p), built: 0.12 * smooth(SLAM_IMPACT - 0.01, SLAM_IMPACT, p) + 0.88 * pour }
    }
  }
}

/**
 * Sound and HUD markers: (progress, kind). The layer fires each one as the scroll
 * crosses it going forward.
 */
export type Sfx = 'thud' | 'shatter' | 'clack' | 'creak' | 'whoosh' | 'step' | 'slam' | 'pour' | 'cut' | 'land'

export function sfxMarkers(): Array<[number, Sfx]> {
  const out: Array<[number, Sfx]> = []
  const [s0, s1] = W.Stamp
  for (let i = 0; i < AQUEDUCT_BAYS; i++) out.push([s0 + (s1 - s0) * bayLandsAt(i), 'thud'])
  out.push([W.Shatter[0], 'shatter'])
  for (let i = 0; i < 6; i++) out.push([W['Re-stack'][0] + (W['Re-stack'][1] - W['Re-stack'][0]) * (i / 6), 'clack'])
  out.push([W.Net[0] + 0.004, 'creak'])
  out.push([W.Invert[0], 'whoosh'])
  for (let i = 1; i <= 6; i++) out.push([W.Drop[0] + (W.Drop[1] - W.Drop[0]) * (i / 6) - 0.001, 'step'])
  out.push([SLAM_IMPACT, 'slam'])
  for (let i = 0; i < GATE_LIFTS; i++) out.push([W.Formwork[0] + ((W.Formwork[1] - W.Formwork[0]) * i) / GATE_LIFTS, 'clack'])
  out.push([W.Pour[0], 'pour'])
  out.push([W.Strike[0], 'clack'])
  out.push([W.Cut[0] + 0.008, 'cut'])
  out.push([W.Plan[0] + 0.005, 'land'])
  return out.sort((a, b) => a[0] - b[0])
}
