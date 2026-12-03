/**
 * The Index drawings, one group per arch, in the arch's local frame (modules; ground y = 0,
 * face toward +z). Two sketches:
 * - ground (depth-tested, on the sheet): channel 0 = footprint, 1 = the cell's frame;
 * - overlay (drawn over the stones): channel 1 = timber centring, 2 = dimension lines,
 *   3 = construction (centres, compass arcs, guides).
 * Times are channel progress 0 → 1; the layer drives each channel per arch.
 */
import { Sketch } from '../construct/strokes'
import type { V3 } from '../construct/strokes'
import { FRAME } from '../../index/layout'
import { EXTENT, PLINTH_H, PROFILES } from './profiles'
import type { Profile, V2 } from './profiles'

const G = 0.004

function rect(s: Sketch, x0: number, z0: number, x1: number, z1: number, w: readonly [number, number], o: Parameters<Sketch['line']>[3] = {}) {
  const span = w[1] - w[0]
  const seg = (i: number): readonly [number, number] => [w[0] + span * 0.25 * i, w[0] + span * (0.25 * i + 0.4)]
  s.line([x0, G, z0], [x1, G, z0], seg(0), o)
  s.line([x1, G, z0], [x1, G, z1], seg(1), o)
  s.line([x1, G, z1], [x0, G, z1], seg(2), o)
  s.line([x0, G, z1], [x0, G, z0], seg(3), o)
}

/** Smooth polyline as quadratic pieces through the midpoints (few strokes, no kinks). */
function curve(s: Sketch, pts: V2[], z: number, w: readonly [number, number], o: Parameters<Sketch['line']>[3] = {}) {
  if (pts.length < 3) {
    if (pts.length === 2) s.line([pts[0][0], pts[0][1], z], [pts[1][0], pts[1][1], z], w, o)
    return
  }
  // Resample to at most 13 points.
  const step = Math.max(1, Math.floor((pts.length - 1) / 12))
  const q: V2[] = []
  for (let i = 0; i < pts.length; i += step) q.push(pts[i])
  if (q[q.length - 1] !== pts[pts.length - 1]) q.push(pts[pts.length - 1])
  const n = q.length - 2
  const span = w[1] - w[0]
  const mid = (a: V2, b: V2): V2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  for (let i = 0; i < n; i++) {
    const a = i === 0 ? q[0] : mid(q[i], q[i + 1])
    const c = q[i + 1]
    const b = i === n - 1 ? q[n + 1] : mid(q[i + 1], q[i + 2])
    const t0 = w[0] + (span * i) / n
    s.quad([a[0], a[1], z], [c[0], c[1], z], [b[0], b[1], z], [t0, t0 + span / n + 1e-4], o)
  }
}

/** A polyline as straight segments (stepped corbels, chains of struts). */
function poly(s: Sketch, pts: V2[], z: number, w: readonly [number, number], o: Parameters<Sketch['line']>[3] = {}) {
  const span = w[1] - w[0]
  const n = pts.length - 1
  for (let i = 0; i < n; i++) {
    const t0 = w[0] + (span * i) / n
    s.line([pts[i][0], pts[i][1], z], [pts[i + 1][0], pts[i + 1][1], z], [t0, t0 + span / n + 1e-4], o)
  }
}

function frame(s: Sketch): void {
  const h = FRAME / 2
  rect(s, -h, -h, h, h, [0, 0.45], { mode: 'aid' })
}

function footprint(s: Sketch, p: Profile): void {
  const d = p.depth / 2
  const b = p.bounds
  rect(s, b.x0, -d - 0.06, b.x1, d + 0.06, [0.15, 0.55], { mode: 'aid' })
  // Piers (or the ring's feet), solid; the opening under the arch, dashed (overhead).
  const pl = p.stones[15].c
  const pr = p.stones[16].c
  rect(s, pl[0][0], -d, pl[1][0], d, [0.3, 0.7])
  rect(s, pr[0][0], -d, pr[1][0], d, [0.35, 0.75])
  s.line([-0.5, G, -d], [0.5, G, -d], [0.55, 0.95], { dash: 9 })
  s.line([-0.5, G, d], [0.5, G, d], [0.6, 1], { dash: 9 })
}

function centring(s: Sketch, p: Profile): void {
  const z = p.depth / 2 + 0.02
  // Timber centring under the intrados, then struts down to the springing line.
  curve(s, p.intrados, z, [0, 0.6], { mode: 'aid', width: 1.5 })
  const y0 = Math.min(p.springL, p.springR)
  s.line([-0.5, y0, z], [0.5, y0, z], [0.1, 0.5], { mode: 'aid' })
  const n = p.intrados.length
  for (let j = 1; j <= 5; j++) {
    const q = p.intrados[Math.round((j / 6) * (n - 1))]
    s.line([q[0], y0, z], [q[0], q[1], z], [0.45 + j * 0.08, 0.6 + j * 0.08], { mode: 'aid' })
  }
}

function dims(s: Sketch, p: Profile): void {
  const z = p.depth / 2 + 0.03
  const b = p.bounds
  // Ground line of the plate, kept inside the plate cell (half width EXTENT.x + 0.1).
  const edge = EXTENT.x + 0.08
  s.line([Math.max(b.x0 - 0.12, -edge), 0, z], [Math.min(b.x1 + 0.12, edge), 0, z], [0, 0.35], { width: 1.5 })
  // Span: under the opening, with extension lines and slashed ticks.
  const yS = -0.14
  const y0 = Math.min(p.springL, p.springR)
  s.line([-0.5, y0, z], [-0.5, yS - 0.04, z], [0.15, 0.4], { mode: 'aid' })
  s.line([0.5, Math.min(y0, p.springR), z], [0.5, yS - 0.04, z], [0.15, 0.4], { mode: 'aid' })
  s.line([-0.5, yS, z], [0.5, yS, z], [0.3, 0.7])
  for (const x of [-0.5, 0.5]) s.line([x - 0.035, yS - 0.035, z], [x + 0.035, yS + 0.035, z], [0.65, 0.75], { width: 1.5 })
  // Rise: right of the arch, springing to crown.
  if (p.rise > 0.02) {
    const xR = Math.min(b.x1 + 0.1, EXTENT.x + 0.04)
    s.line([p.crown[0], p.crown[1], z], [xR + 0.04, p.crown[1], z], [0.4, 0.6], { mode: 'aid' })
    s.line([0.5, p.springL, z], [xR + 0.04, p.springL, z], [0.4, 0.6], { mode: 'aid' })
    s.line([xR, p.springL, z], [xR, p.crown[1], z], [0.55, 0.9])
    for (const y of [p.springL, p.crown[1]]) s.line([xR - 0.035, y - 0.035, z], [xR + 0.035, y + 0.035, z], [0.85, 0.95], { width: 1.5 })
  }
}

function construction(s: Sketch, p: Profile): void {
  const z = p.depth / 2 + 0.04
  const k = p.construction
  const y0 = Math.min(p.springL, p.springR)
  // Springing line first, then the centres (signal), then the compass at work.
  s.line([-0.68, y0, z], [0.68, y0, z], [0, 0.18], { mode: 'aid' })
  k.centres.forEach((c, i) => {
    const t = 0.08 + i * 0.03
    s.point([c[0], c[1], z] as V3, t, 4)
    s.line([c[0] - 0.05, c[1], z], [c[0] + 0.05, c[1], z], [t, t + 0.04], { mode: 'final', width: 1.5 })
    s.line([c[0], c[1] - 0.05, z], [c[0], c[1] + 0.05, z], [t + 0.02, t + 0.06], { mode: 'final', width: 1.5 })
  })
  k.lines.forEach(([a, b], i) => s.line([a[0], a[1], z], [b[0], b[1], z], [0.15 + i * 0.04, 0.45 + i * 0.04], { mode: 'aid' }))
  const na = Math.max(1, k.arcs.length)
  k.arcs.forEach((a, i) => {
    const t0 = 0.25 + (0.5 * i) / na
    const w: readonly [number, number] = [t0, t0 + 0.5 / na + 0.08]
    if (a.r < 3) s.radius([a.c[0], a.c[1], z], a.r, a.a0, a.a1, w)
    s.arc([a.c[0], a.c[1], z], a.r, a.a0, a.a1, w, { width: 1.5 })
  })
  k.curves.forEach((c, i) => (i < 2 && c.length > 20 ? curve : poly)(s, c, z, [0.3 + i * 0.1, 0.85], { width: 1.5 }))
  k.dashed.forEach((c, i) => curve(s, c, z, [0.5 + i * 0.08, 0.95], { dash: 14, mode: 'aid' }))
  // Springing points.
  s.point([-0.5, p.springL, z], 0.05, 3)
  s.point([0.5, p.springR, z], 0.05, 3)
  // Rise is measured from the plinth up: keep the plinth line as a datum.
  s.line([-0.7, PLINTH_H, z], [0.7, PLINTH_H, z], [0.02, 0.2], { mode: 'aid' })
}

export function buildDrawings(): { ground: Sketch; overlay: Sketch } {
  const ground = new Sketch()
  const overlay = new Sketch()
  PROFILES.forEach((p, i) => {
    ground.setGroup(i, 1)
    frame(ground)
    ground.setGroup(i, 0)
    footprint(ground, p)
    overlay.setGroup(i, 1)
    centring(overlay, p)
    overlay.setGroup(i, 2)
    dims(overlay, p)
    overlay.setGroup(i, 3)
    construction(overlay, p)
  })
  return { ground, overlay }
}
