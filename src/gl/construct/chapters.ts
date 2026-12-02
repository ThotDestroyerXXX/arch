/**
 * The constructions, as drafting recipes. Geometry comes from ARCH_DIMS (the same
 * numbers the hero shader uses) and timing from src/construct/schedule.ts.
 * Plane: x right, y up, floor at y = 0; z = 0 is the elevation plane.
 */
import { ARCH_DIMS, CORRIDOR } from '../archProfiles'
import { CHAPTERS, FINALE, INTRO, at, within } from '../../construct/schedule'
import { Sketch } from './strokes'
import type { V3 } from './strokes'

const PI = Math.PI
const FRAME = { a: CORRIDOR.outerHalfWidth, h: CORRIDOR.outerHeight }
const FAR = 16

export interface Drawing {
  sketch: Sketch
  /** Where the cursor-compass measures from. */
  compass: V3
  /** Field ring centres (A, B) in plane units. */
  rings: [V3, V3]
}

function frame(s: Sketch, w: readonly [number, number], o: { mode?: 'line' | 'final'; width?: number } = {}): Sketch {
  const [t0, t1] = w
  const d = (t1 - t0) / 3
  const { a, h } = FRAME
  return s
    .line([-a, 0, 0], [-a, h, 0], [t0, t0 + d * 1.4], o)
    .line([-a, h, 0], [a, h, 0], [t0 + d, t0 + d * 2.4], o)
    .line([a, h, 0], [a, 0, 0], [t0 + d * 1.6, t1], o)
}

/** The four inner profiles (jambs + arch), fully drawn over the window. */
function profiles(s: Sketch, w: readonly [number, number], stagger: number, o: { mode?: 'line' | 'final' | 'aid'; width?: number; fade?: readonly [number, number, number] } = {}): Sketch {
  const { roman: r, gothic: g, parabolic: p, brutalist: b } = ARCH_DIMS
  const span = w[1] - w[0]
  const win = (i: number): [number, number] => [w[0] + stagger * span * i, w[0] + stagger * span * i + span * (1 - 3 * stagger)]
  // Roman
  s.line([-r.a, 0, 0], [-r.a, r.spring, 0], win(0), o)
    .arc([0, r.spring, 0], r.a, PI, 0, win(0), o)
    .line([r.a, r.spring, 0], [r.a, 0, 0], win(0), o)
  // Gothic: two arcs of radius = span about the opposite springing points
  s.line([-g.a, 0, 0], [-g.a, g.spring, 0], win(1), o)
    .arc([g.a, g.spring, 0], 2 * g.a, PI, (2 * PI) / 3, win(1), o)
    .arc([-g.a, g.spring, 0], 2 * g.a, PI / 3, 0, win(1), o)
    .line([g.a, g.spring, 0], [g.a, 0, 0], win(1), o)
  // Parabolic: quadratic Bézier with control point at twice the rise
  s.quad([-p.a, 0, 0], [0, 2 * p.rise, 0], [p.a, 0, 0], win(2), o)
  // Brutalist
  s.line([-b.a, 0, 0], [-b.a, b.spring, 0], win(3), o)
    .line([-b.a, b.spring, 0], [b.a, b.spring, 0], win(3), o)
    .line([b.a, b.spring, 0], [b.a, 0, 0], win(3), o)
  return s
}

/** Release overlay: what the collapsed corridor becomes, then unravels into the springing line. */
export function buildIntro(): Drawing {
  const s = new Sketch()
  const fade: [number, number, number] = [INTRO.start + 0.012, INTRO.end - 0.008, 0]
  profiles(s, [-1, -1], 0, { fade })
  frame(s, [-1, -1], {})
  // Fade the frame with the profiles.
  s.strokes.forEach((st) => (st.fade = fade))
  s.line([-FAR, 0, 0], [FAR, 0, 0], [INTRO.start + 0.01, INTRO.end], { mode: 'aid' })
  return { sketch: s, compass: [0, 0, 0], rings: [[0, 2.2, 0], [0, 2.2, 0]] }
}

export function buildRoman(): Drawing {
  const ch = CHAPTERS[0]
  const w = (step: number, f0 = 0, f1 = 1) => within(ch, step, f0, f1)
  const { a, spring: h } = ARCH_DIMS.roman
  const O: V3 = [0, h, 0]
  const A: V3 = [-a, h, 0]
  const B: V3 = [a, h, 0]
  const ext = 1.65
  const aidFade: [number, number, number] = [...w(4, 0, 0.6), 0.28]

  const s = new Sketch()
  // 0 · Set out: ground and springing line
  s.line([-FAR, 0, 0], [FAR, 0, 0], w(0, 0, 0.7), { mode: 'aid' })
    .line([-FAR, h, 0], [FAR, h, 0], w(0, 0.25, 1), { mode: 'aid', dash: 70 })
  // 1 · Jambs
  s.line([-a, 0, 0], A, w(1), { width: 1.5 })
    .line([a, 0, 0], B, w(1), { width: 1.5 })
    .point([-a, 0, 0], w(1)[1])
    .point([a, 0, 0], w(1)[1])
    .point(A, w(1)[1])
    .point(B, w(1)[1])
  // 2 · Bisect the span: equal arcs from both springing points; the line through their
  //     intersections is the perpendicular bisector, and it finds the centre.
  const rb = 1.6
  const k = Math.sqrt(rb * rb - a * a)
  const phi = Math.atan2(k, a) + 0.28
  s.radius(A, rb, -phi, phi, w(2, 0, 0.42))
    .arc(A, rb, -phi, phi, w(2, 0, 0.42), { mode: 'aid', fade: aidFade })
    .radius(B, rb, PI + phi, PI - phi, w(2, 0.3, 0.72))
    .arc(B, rb, PI + phi, PI - phi, w(2, 0.3, 0.72), { mode: 'aid', fade: aidFade })
    .point([0, h + k, 0], w(2, 0.72)[0])
    .point([0, h - k, 0], w(2, 0.72)[0])
    .line([0, h - k - 0.55, 0], [0, h + k + 0.55, 0], w(2, 0.72, 1), { mode: 'aid', dash: 24, fade: aidFade })
    .point(O, w(2)[1], 5)
  // 3 · Strike the arc: one centre, radius = half the span
  s.radius(O, a, PI, 0, w(3)).arc(O, a, PI, 0, w(3), { mode: 'final' })
  // 4 · Extrados
  s.arc(O, ext, PI, 0, w(4))
  // 5 · Voussoirs: eleven stones, twelve joints; the keystone's joints in signal
  const n = 11
  for (let j = 0; j <= n; j++) {
    const ang = PI * (1 - j / n)
    const t0 = w(5, (j / n) * 0.7)[0]
    const dir: V3 = [Math.cos(ang), Math.sin(ang), 0]
    const key = j === 5 || j === 6
    s.line([O[0] + dir[0] * a, O[1] + dir[1] * a, 0], [O[0] + dir[0] * ext, O[1] + dir[1] * ext, 0], [t0, t0 + 0.012], {
      mode: key ? 'final' : 'line',
      width: key ? 1.5 : 1,
    })
  }
  s.point([0, h + ext, 0], w(5)[1], 5)
  // 6 · Frame
  frame(s, w(6))
  return { sketch: s, compass: O, rings: [O, O] }
}

export function buildGothic(): Drawing {
  const ch = CHAPTERS[1]
  const w = (step: number, f0 = 0, f1 = 1) => within(ch, step, f0, f1)
  const { a, spring: h, rise } = ARCH_DIMS.gothic
  const R = 2 * a
  const A: V3 = [-a, h, 0]
  const B: V3 = [a, h, 0]
  const apex: V3 = [0, h + rise, 0]
  const aidFade: [number, number, number] = [...w(4, 0.2, 0.8), 0.14]

  const s = new Sketch()
  // 0 · Set out
  s.line([-FAR, h, 0], [FAR, h, 0], w(0, 0, 0.8), { mode: 'aid', dash: 70 })
    .line([-a, 0, 0], A, w(0, 0.3, 1), { width: 1.5 })
    .line([a, 0, 0], B, w(0, 0.3, 1), { width: 1.5 })
    .point(A, w(0)[1])
    .point(B, w(0)[1])
  // 1 · Compass on A, radius = span: a full circle
  s.radius(A, R, 0, 2 * PI, w(1)).arc(A, R, 0, 2 * PI, w(1), { fade: aidFade })
  // 2 · Compass on B
  s.radius(B, R, PI, 3 * PI, w(2)).arc(B, R, PI, 3 * PI, w(2), { fade: aidFade })
    .point(apex, w(2)[1], 5)
    .point([0, h - rise, 0], w(2)[1])
  // 3 · The pointed arch: each side is struck from the opposite springing point
  s.arc(B, R, PI, (2 * PI) / 3, w(3, 0, 0.6), { mode: 'final' })
    .arc(A, R, 0, PI / 3, w(3, 0.4, 1), { mode: 'final' })
  // 4 · Equilateral triangle and its 60° angle
  s.line(A, B, w(4, 0, 0.4), { mode: 'aid' })
    .line(A, apex, w(4, 0.2, 0.6), { mode: 'aid' })
    .line(B, apex, w(4, 0.3, 0.7), { mode: 'aid' })
    .arc(A, 0.38, 0, PI / 3, w(4, 0.6, 1), { mode: 'final', width: 1.5 })
  // 5 · Frame
  frame(s, w(5))
  return { sketch: s, compass: A, rings: [A, B] }
}

export function buildParabolic(lines: number): Drawing {
  const ch = CHAPTERS[2]
  const w = (step: number, f0 = 0, f1 = 1) => within(ch, step, f0, f1)
  const { a, rise: H } = ARCH_DIMS.parabolic
  const P0: V3 = [-a, 0, 0]
  const P1: V3 = [0, 2 * H, 0]
  const P2: V3 = [a, 0, 0]
  const lerp = (p: V3, q: V3, t: number): V3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, 0]
  const f = (a * a) / (4 * H)
  const F: V3 = [0, H - f, 0]
  const aidFade: [number, number, number] = [...w(4, 0, 0.5), 0.35]

  const s = new Sketch()
  // 0 · Two tangents meeting at twice the rise
  s.line([-FAR, 0, 0], [FAR, 0, 0], w(0, 0, 0.6), { mode: 'aid' })
    .line(P0, P1, w(0, 0.1, 1), { mode: 'aid' })
    .line(P2, P1, w(0, 0.2, 1), { mode: 'aid' })
    .point(P0, w(0)[0])
    .point(P2, w(0)[0])
  // 1 · Divide both tangents evenly
  for (let i = 1; i < 8; i++) {
    const t = w(1, (i / 8) * 0.8)[0]
    s.point(lerp(P0, P1, i / 8), t, 3).point(lerp(P1, P2, i / 8), t, 3)
  }
  // 2 · String: join point i on one tangent to point i on the other
  for (let i = 1; i < lines; i++) {
    const t = i / lines
    const [t0] = w(2, t * 0.75)
    s.line(lerp(P0, P1, t), lerp(P1, P2, t), [t0, t0 + 0.012], { mode: 'aid', fade: aidFade })
  }
  // 3 · Their envelope is the parabola
  s.quad(P0, P1, P2, w(3), { mode: 'final' }).point([0, H, 0], w(3)[1], 5)
  // 4 · Focus and directrix: every point is as far from one as from the other
  s.point(F, w(4, 0, 0.2)[0], 5).line([-FAR, H + f, 0], [FAR, H + f, 0], w(4, 0, 0.5), { mode: 'aid', dash: 70 })
  for (const x of [-0.95, -0.55, 0.75]) {
    const y = H * (1 - (x * x) / (a * a))
    const [t0] = w(4, 0.4 + (x + 1) * 0.2)
    s.line([x, y, 0], F, [t0, t0 + 0.01], { mode: 'aid' }).line([x, y, 0], [x, H + f, 0], [t0, t0 + 0.01], { mode: 'aid' })
  }
  // 5 · Frame
  frame(s, w(5))
  return { sketch: s, compass: F, rings: [P0, P2] }
}

export function buildBrutalist(): Drawing {
  const ch = CHAPTERS[3]
  const w = (step: number, f0 = 0, f1 = 1) => within(ch, step, f0, f1)
  const { a, spring: head } = ARCH_DIMS.brutalist
  const G = 0.6
  const latticeFade: [number, number, number] = [...w(2, 0, 1), 0.22]
  const centre = [0, 2.4, -1.2]
  const xs = Array.from({ length: 11 }, (_, i) => -3 + i * G)
  const ys = Array.from({ length: 9 }, (_, i) => i * G)
  const zs = Array.from({ length: 5 }, (_, i) => -i * G)
  const [g0, g1] = w(0)
  const delay = (p: V3) => {
    const d = Math.hypot(p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]) / 4.2
    const t0 = g0 + (g1 - g0) * 0.6 * Math.min(d, 1)
    return [t0, t0 + (g1 - g0) * 0.4] as const
  }

  const s = new Sketch()
  // 0 · The structural grid, as a 3D lattice
  for (const y of ys) for (const z of zs) s.line([-3, y, z], [3, y, z], delay([0, y, z]), { mode: 'aid', fade: latticeFade })
  for (const x of xs) for (const z of zs) s.line([x, 0, z], [x, 4.8, z], delay([x, 2.4, z]), { mode: 'aid', fade: latticeFade })
  for (const x of xs) for (const y of ys) s.line([x, y, 0], [x, y, -2.4], delay([x, y, -1.2]), { mode: 'aid', fade: latticeFade })
  // 3 · Posts, one grid cell wide, either side of the opening
  s.box([-a - G, 0, -G], [-a, head, 0], w(3, 0, 0.8)).box([a, 0, -G], [a + G, head, 0], w(3, 0.2, 1))
  // 4 · The lintel spans them
  s.box([-a - G, head, -G], [a + G, head + G, 0], w(4, 0, 0.8), { mode: 'final', width: 1.5 })
  const c: V3 = [-a, head, 0]
  s.line([c[0], c[1] - 0.25, 0], [c[0] + 0.25, c[1] - 0.25, 0], w(4, 0.7, 1), { mode: 'final', width: 1.2 })
    .line([c[0] + 0.25, c[1] - 0.25, 0], [c[0] + 0.25, c[1], 0], w(4, 0.7, 1), { mode: 'final', width: 1.2 })
    .point(c, w(4)[1], 5)
    .point([a, head, 0], w(4)[1], 5)
    .point([-a, 0, 0], w(3)[1])
    .point([a, 0, 0], w(3)[1])
  // 5 · Back to elevation: the ground line
  s.line([-FAR, 0, 0], [FAR, 0, 0], w(5, 0, 0.6), { mode: 'aid' })
  return { sketch: s, compass: c, rings: [[0, 2.4, 0], [0, 2.4, 0]] }
}

/** All four openings overlaid in one frame — the corridor's whole vocabulary. */
export function buildFinale(): Drawing {
  const s = new Sketch()
  const t0 = FINALE.start + 0.004
  profiles(s, [t0, at(CHAPTERS[3], 1) + 0.032], 0.12, { width: 1.5 })
  frame(s, [t0 + 0.012, t0 + 0.034], { mode: 'final', width: 1.5 })
  s.line([-FAR, 0, 0], [FAR, 0, 0], [t0, t0 + 0.02], { mode: 'aid' })
  return { sketch: s, compass: [0, ARCH_DIMS.roman.spring, 0], rings: [[0, 2.2, 0], [0, 2.2, 0]] }
}
