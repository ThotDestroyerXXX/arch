/**
 * Timing for "How to draw an arch", in main-pin progress units (0 → 1, six screens).
 * Pure data: shared by the WebGL drawings (src/gl/construct) and the DOM (HUD, text,
 * rail), so the numbers on screen always match the line being drawn.
 */
import { ARCH_DIMS } from '../gl/archProfiles'

export type ChapterId = 'roman' | 'gothic' | 'parabolic' | 'brutalist'

export interface Step {
  op: string
  /** Local window within the chapter, 0 → 1. */
  u0: number
  u1: number
}

export interface Chapter {
  id: ChapterId
  index: number
  start: number
  end: number
  steps: Step[]
}

export const INTRO = { start: 0, end: 0.08 }
export const FINALE = { start: 0.92, end: 1 }
/** Lights back on inside the finale. */
export const INVERT = { start: 0.955, end: 0.995 }

export const CHAPTERS: Chapter[] = [
  {
    id: 'roman',
    index: 0,
    start: 0.08,
    end: 0.3,
    steps: [
      { op: 'Set out', u0: 0, u1: 0.12 },
      { op: 'Jambs', u0: 0.06, u1: 0.18 },
      { op: 'Bisect', u0: 0.16, u1: 0.36 },
      { op: 'Strike arc', u0: 0.34, u1: 0.58 },
      { op: 'Extrados', u0: 0.56, u1: 0.7 },
      { op: 'Voussoirs', u0: 0.66, u1: 0.86 },
      { op: 'Frame', u0: 0.82, u1: 0.98 },
    ],
  },
  {
    id: 'gothic',
    index: 1,
    start: 0.3,
    end: 0.52,
    steps: [
      { op: 'Set out', u0: 0, u1: 0.12 },
      { op: 'Compass A', u0: 0.1, u1: 0.3 },
      { op: 'Compass B', u0: 0.22, u1: 0.42 },
      { op: 'Pointed arcs', u0: 0.42, u1: 0.64 },
      { op: 'Triangle', u0: 0.62, u1: 0.8 },
      { op: 'Frame', u0: 0.8, u1: 0.98 },
    ],
  },
  {
    id: 'parabolic',
    index: 2,
    start: 0.52,
    end: 0.74,
    steps: [
      { op: 'Tangents', u0: 0, u1: 0.14 },
      { op: 'Divide', u0: 0.12, u1: 0.26 },
      { op: 'String', u0: 0.24, u1: 0.6 },
      { op: 'Parabola', u0: 0.58, u1: 0.74 },
      { op: 'Focus', u0: 0.72, u1: 0.88 },
      { op: 'Frame', u0: 0.86, u1: 0.98 },
    ],
  },
  {
    id: 'brutalist',
    index: 3,
    start: 0.74,
    end: 0.92,
    steps: [
      { op: 'Grid', u0: 0, u1: 0.22 },
      { op: 'Warp', u0: 0.18, u1: 0.44 },
      { op: 'Square', u0: 0.42, u1: 0.54 },
      { op: 'Posts', u0: 0.54, u1: 0.7 },
      { op: 'Lintel', u0: 0.68, u1: 0.82 },
      { op: 'Elevation', u0: 0.82, u1: 0.98 },
    ],
  },
]

/** String-art lines in the parabolic construction (drawn and counted). */
export const STRING_LINES = 48

export const TOTAL_STEPS = CHAPTERS.reduce((n, c) => n + c.steps.length, 0)

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x
}

export function smooth(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0))
  return t * t * (3 - 2 * t)
}

/** Global progress of a chapter-local time. */
export function at(ch: Chapter, u: number): number {
  return ch.start + (ch.end - ch.start) * u
}

/** Global [t0, t1] of a step. */
export function stepTimes(ch: Chapter, step: number): [number, number] {
  const s = ch.steps[step]
  return [at(ch, s.u0), at(ch, s.u1)]
}

/** Sub-window inside a step: f0..f1 of that step's span. */
export function within(ch: Chapter, step: number, f0: number, f1: number): [number, number] {
  const [t0, t1] = stepTimes(ch, step)
  return [t0 + (t1 - t0) * f0, t0 + (t1 - t0) * f1]
}

export function local(ch: Chapter, p: number): number {
  return clamp01((p - ch.start) / (ch.end - ch.start))
}

/** Chapter whose window contains p (the last one wins at a shared boundary); null in intro/finale. */
export function chapterAt(p: number): Chapter | null {
  for (let i = CHAPTERS.length - 1; i >= 0; i--) {
    const c = CHAPTERS[i]
    if (p >= c.start && p < c.end) return c
  }
  return null
}

/** Global step number (1-based) and op name at p. */
export function stepAt(p: number, out: { n: number; op: string }): { n: number; op: string } {
  out.n = 0
  out.op = p < INTRO.end ? 'Release' : 'Overlay'
  let n = 0
  for (const c of CHAPTERS) {
    for (const s of c.steps) {
      n++
      if (p >= at(c, s.u0)) {
        out.n = n
        out.op = s.op
      }
    }
  }
  if (p >= FINALE.start) out.op = p >= INVERT.start ? 'Print' : 'Overlay'
  return out
}

// ── Visibility of each chapter's drawing: full in its window, a faint ghost while the
//    next one is drawn, gone after. The 3D brutalist chapter never ghosts. ──

const GHOST = 0.12

export function chapterAlpha(index: number, p: number): number {
  const c = CHAPTERS[index]
  const fadeIn = smooth(c.start - 0.015, c.start + 0.005, p)
  if (index === 3) return fadeIn * (1 - smooth(c.end - 0.01, c.end + 0.02, p))
  const toGhost = 1 - (1 - GHOST) * smooth(c.end - 0.005, c.end + 0.02, p)
  const next = CHAPTERS[index + 1]
  const gone = 1 - smooth(next.end - 0.02, next.end, p)
  // The parabola's ghost must be gone before the camera swings into 3D.
  const beforeOrbit = index === 2 ? 1 - smooth(CHAPTERS[3].start, CHAPTERS[3].start + 0.025, p) : 1
  return fadeIn * toGhost * gone * beforeOrbit
}

export function finaleAlpha(p: number): number {
  return smooth(FINALE.start - 0.01, FINALE.start + 0.01, p)
}

/** Brutalist camera: elevation → three-quarter view → back to elevation. 0 → 1 → 0. */
export function orbitAt(p: number): number {
  const c = CHAPTERS[3]
  return smooth(at(c, 0.08), at(c, 0.4), p) * (1 - smooth(at(c, 0.8), at(c, 0.97), p))
}

/** Parabolic chapter pulls back so the tangents' meeting point (twice the rise) stays in frame. */
export function zoomAt(p: number): number {
  const c = CHAPTERS[2]
  return smooth(at(c, 0), at(c, 0.1), p) * (1 - smooth(at(c, 0.88), at(c, 1), p))
}

/** Lattice warp intensity (twist/fold/shear), and its phase. */
export function warpAt(p: number): number {
  const c = CHAPTERS[3]
  return smooth(at(c, 0.16), at(c, 0.3), p) * (1 - smooth(at(c, 0.42), at(c, 0.54), p))
}

/** Chaos bursts at every hand-over: moiré fields flare and rotate fast. */
const BURSTS = [0.045, 0.3, 0.52, 0.74, 0.92]
export function burstAt(p: number): number {
  let b = 0
  for (const t of BURSTS) {
    const d = (p - t) / 0.018
    b += Math.exp(-d * d)
  }
  return Math.min(b, 1)
}

// ── Live numbers (chapter text + HUD), driven by the same windows as the drawing ──

export interface Readout {
  /** Values for the chapter's four <dl> slots, in DOM order. */
  values: [string, string, string, string]
  /** HUD compass reading. */
  r: number
  theta: number
}

const f2 = (n: number) => n.toFixed(2)

function grow(ch: Chapter, step: number, p: number): number {
  const [t0, t1] = stepTimes(ch, step)
  return smooth(t0, t1, p)
}

export function readoutAt(ch: Chapter, p: number, out: Readout): Readout {
  const d = ARCH_DIMS
  switch (ch.id) {
    case 'roman': {
      const span = 2 * d.roman.a * grow(ch, 1, p)
      const arc = grow(ch, 3, p)
      out.values = [f2(span), f2(d.roman.rise * arc), f2(d.roman.a * Math.min(1, arc * 8)), (180 * arc).toFixed(0)]
      out.r = d.roman.a * Math.min(1, arc * 8)
      out.theta = 180 * arc
      break
    }
    case 'gothic': {
      const span = 2 * d.gothic.a * grow(ch, 0, p)
      const arcs = grow(ch, 3, p)
      const tri = grow(ch, 4, p)
      const r = 2 * d.gothic.a * Math.min(1, grow(ch, 1, p) * 6)
      out.values = [f2(span), f2(d.gothic.rise * arcs), f2(r), (60 * tri).toFixed(0)]
      out.r = r
      out.theta = 60 * Math.max(arcs, tri)
      break
    }
    case 'parabolic': {
      const span = 2 * d.parabolic.a * grow(ch, 0, p)
      const lines = Math.round(STRING_LINES * grow(ch, 2, p))
      const curve = grow(ch, 3, p)
      const focal = (d.parabolic.a * d.parabolic.a) / (4 * d.parabolic.rise)
      const fGrow = grow(ch, 4, p)
      out.values = [f2(span), f2(d.parabolic.rise * curve), String(lines), f2(focal * fGrow)]
      out.r = focal * fGrow
      out.theta = (Math.atan2(2 * d.parabolic.rise, d.parabolic.a) * 180) / Math.PI * grow(ch, 0, p)
      break
    }
    case 'brutalist': {
      const grid = 0.6 * grow(ch, 0, p)
      const span = 2 * d.brutalist.a * grow(ch, 3, p)
      const head = d.brutalist.spring * grow(ch, 4, p)
      const right = 90 * grow(ch, 4, p)
      out.values = [f2(span), f2(head), f2(grid), right.toFixed(0)]
      out.r = d.brutalist.a * grow(ch, 4, p)
      out.theta = right
      break
    }
  }
  return out
}
