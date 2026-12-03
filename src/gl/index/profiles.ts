/**
 * The 24 arch types as one kit: every type is the same 18 stones (15 in the ring, two
 * piers, a plinth), so sorting, morphing and rebuilding are uniform operations on the GPU.
 * Each stone is a quad prism: four corners in the elevation plane, extruded in depth.
 *
 * Local frame (modules): clear span 1 from x = −0.5 to 0.5, ground y = 0, face toward +z.
 * Ring stones run from the left springing to the right one; corners are counter-clockwise:
 * intrados start → intrados end → extrados end → extrados start.
 *
 * Pure numbers (no three.js): shared by the layer, the dialog and the validation script.
 */
import { ARCHES } from '../../index/content'

export type V2 = [number, number]
export type Quad = [V2, V2, V2, V2]

export const STONES = 18
export const RING = 15
export const PIER_L = 15
export const PIER_R = 16
export const PLINTH = 17

export const PLINTH_H = 0.06
const PIER_W = 0.16
const RING_T = 0.12

/** Stone flags (bit field, stored as a float in the stone texture). */
export const FLAG = {
  /** The arch's one signal element (keystone, capstone, lintel). */
  key: 1,
  /** Joint faces hidden: a monolith drawn in pieces (lintels, slabs). */
  hideStart: 2,
  hideEnd: 4,
  pier: 8,
  plinth: 16,
} as const

export interface Stone {
  c: Quad
  /** Build order within the arch, 0 → 1 (springers first, key last). */
  order: number
  flags: number
}

/** A compass arc of the construction (springing frame offset applied). */
export interface Arc {
  c: V2
  r: number
  a0: number
  a1: number
}

export interface Construction {
  centres: V2[]
  arcs: Arc[]
  /** Non-circular intrados or guide curves, as polylines. */
  curves: V2[][]
  /** Straight guide lines (springing, axes, directrix, chord…). */
  lines: Array<[V2, V2]>
  /** Dashed guides (hanging chain, moment diagram…). */
  dashed: V2[][]
}

export interface Profile {
  index: number
  id: string
  stones: Stone[]
  /** Extrusion depth (z), modules. */
  depth: number
  /** Springing heights, left and right. */
  springL: number
  springR: number
  /** Highest point of the intrados (the crown). */
  crown: V2
  /** Measured rise ÷ span (for the content check). */
  rise: number
  keystone: number
  /** Intrados polyline, left springing → right springing (33 points). */
  intrados: V2[]
  /** Bounds of the elevation (x0, x1, y1); y0 = 0. */
  bounds: { x0: number; x1: number; y1: number }
  construction: Construction
}

// ── Small vector helpers ──

const add = (a: V2, b: V2): V2 => [a[0] + b[0], a[1] + b[1]]
const sub = (a: V2, b: V2): V2 => [a[0] - b[0], a[1] - b[1]]
const mul = (a: V2, k: number): V2 => [a[0] * k, a[1] * k]
const len = (a: V2): number => Math.hypot(a[0], a[1])
const norm = (a: V2): V2 => {
  const l = len(a) || 1
  return [a[0] / l, a[1] / l]
}
const mirror = (a: V2): V2 => [-a[0], a[1]]
const polar = (c: V2, r: number, a: number): V2 => [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]

function bisect(f: (x: number) => number, lo: number, hi: number, it = 60): number {
  let flo = f(lo)
  for (let i = 0; i < it; i++) {
    const mid = (lo + hi) / 2
    const fm = f(mid)
    if (fm === 0) return mid
    if (fm > 0 === flo > 0) {
      lo = mid
      flo = fm
    } else hi = mid
  }
  return (lo + hi) / 2
}

/** A parametric intrados piece: point and outward joint direction at u ∈ [0, 1]. */
interface Piece {
  at: (u: number) => V2
  /** Outward joint direction; defaults to the curve's outward normal. */
  joint?: (u: number) => V2
}

function arcPiece(c: V2, r: number, a0: number, a1: number, concave = false): Piece {
  return {
    at: (u) => polar(c, r, a0 + (a1 - a0) * u),
    joint: (u) => {
      const a = a0 + (a1 - a0) * u
      const d: V2 = [Math.cos(a), Math.sin(a)]
      return concave ? mul(d, -1) : d
    },
  }
}

/** Outward normal of a curve traversed left → right over the top. */
function normalOf(p: Piece, u: number): V2 {
  const e = 1e-4
  const a = p.at(Math.max(0, u - e))
  const b = p.at(Math.min(1, u + e))
  const t = norm(sub(b, a))
  return [-t[1], t[0]]
}

interface Chain {
  pieces: Piece[]
  lengths: number[]
  total: number
}

function chain(pieces: Piece[]): Chain {
  const lengths = pieces.map((p) => {
    let l = 0
    let prev = p.at(0)
    for (let i = 1; i <= 200; i++) {
      const q = p.at(i / 200)
      l += len(sub(q, prev))
      prev = q
    }
    return l
  })
  return { pieces, lengths, total: lengths.reduce((a, b) => a + b, 0) }
}

/** Point and outward joint at arc-length fraction f of a chain of pieces. */
function chainAt(ch: Chain, f: number): { p: V2; j: V2 } {
  let s = Math.min(Math.max(f, 0), 1) * ch.total
  for (let i = 0; i < ch.pieces.length; i++) {
    const L = ch.lengths[i]
    if (s <= L + 1e-9 || i === ch.pieces.length - 1) {
      const piece = ch.pieces[i]
      // Arc length within one piece: invert by sampling (pieces are smooth).
      let acc = 0
      let prev = piece.at(0)
      let u = 1
      for (let k = 1; k <= 400; k++) {
        const q = piece.at(k / 400)
        const d = len(sub(q, prev))
        if (acc + d >= s) {
          u = (k - 1 + (s - acc) / Math.max(d, 1e-12)) / 400
          break
        }
        acc += d
        prev = q
      }
      const p = piece.at(u)
      const j = piece.joint ? piece.joint(u) : normalOf(piece, u)
      return { p, j: norm(j) }
    }
    s -= L
  }
  const last = ch.pieces[ch.pieces.length - 1]
  return { p: last.at(1), j: norm(last.joint ? last.joint(1) : normalOf(last, 1)) }
}

/** Joints at the given arc-length fractions; outer point = inner + thickness · joint. */
function jointsOn(ch: Chain, fractions: number[], thick: (p: V2) => number): Array<[V2, V2]> {
  return fractions.map((f) => {
    const { p, j } = chainAt(ch, f)
    return [p, add(p, mul(j, thick(p)))]
  })
}

/** n + 1 fractions with a narrower keystone (stone `key` gets weight w). */
function fractions(n: number, key = -1, w = 0.75): number[] {
  const weights = Array.from({ length: n }, (_, i) => (i === key ? w : 1))
  const total = weights.reduce((a, b) => a + b, 0)
  const out = [0]
  let acc = 0
  for (const x of weights) {
    acc += x
    out.push(acc / total)
  }
  return out
}

function ringFromJoints(js: Array<[V2, V2]>): Quad[] {
  const out: Quad[] = []
  for (let k = 0; k < js.length - 1; k++) out.push([js[k][0], js[k + 1][0], js[k + 1][1], js[k][1]])
  return out
}

/**
 * Pointed ring: 7 stones on each half and a wedge keystone at the apex (its intrados
 * corners both on the point), so the point stays sharp. `half` runs springing → apex.
 */
function pointedRing(half: Chain, thick: (p: V2) => number, splits?: number[], apexJoint?: V2): Quad[] {
  const f = splits ?? fractions(7)
  const left = jointsOn(half, f, thick)
  if (apexJoint) left[7][1] = add(left[7][0], mul(norm(apexJoint), thick(left[7][0])))
  const right = left.map(([a, b]) => [mirror(a), mirror(b)] as [V2, V2]).reverse()
  const quads = ringFromJoints(left)
  const apex = left[7][0]
  quads.push([apex, apex, right[0][1], left[7][1]])
  return quads.concat(ringFromJoints(right))
}

function emptyConstruction(): Construction {
  return { centres: [], arcs: [], curves: [], lines: [], dashed: [] }
}

function sample(f: (u: number) => V2, n = 48): V2[] {
  return Array.from({ length: n + 1 }, (_, i) => f(i / n))
}

// ── The generators (springing frame: springing line y = 0) ──

interface Gen {
  ring: Quad[]
  /** Pier heights below the springing (left, right). */
  pier: number
  /** Right springing above the left one (rampant). */
  rightUp?: number
  ringOrder?: number[]
  flags?: number[]
  depth?: number
  /** Rise of the opening when it is not the ring's crown (relieving: the lintel). */
  openRise?: number
  construction: Construction
}

const T = RING_T
const flat = (p: V2) => (p ? T : T)

function semicircular(): Gen {
  const ch = chain([arcPiece([0, 0], 0.5, Math.PI, 0)])
  const ring = ringFromJoints(jointsOn(ch, fractions(15, 7), flat))
  const c = emptyConstruction()
  c.centres.push([0, 0])
  c.arcs.push({ c: [0, 0], r: 0.5, a0: Math.PI, a1: 0 })
  return { ring, pier: 0.42, construction: c }
}

function segmental(rise: number): Gen {
  const R = (0.25 + rise * rise) / (2 * rise)
  const C: V2 = [0, rise - R]
  const half = Math.asin(0.5 / R)
  const ch = chain([arcPiece(C, R, Math.PI / 2 + half, Math.PI / 2 - half)])
  const ring = ringFromJoints(jointsOn(ch, fractions(15, 7), flat))
  const c = emptyConstruction()
  c.centres.push(C)
  c.arcs.push({ c: C, r: R, a0: Math.PI / 2 + half, a1: Math.PI / 2 - half })
  c.lines.push([C, [-0.5, 0]], [C, [0.5, 0]])
  return { ring, pier: 0.42, construction: c }
}

function stilted(rise: number): Gen {
  const L = rise - 0.5
  const ch = chain([arcPiece([0, L], 0.5, Math.PI, 0)])
  const vous = ringFromJoints(jointsOn(ch, fractions(13, 6), flat))
  const legL: Quad = [[-0.5, 0], [-0.5, L], [-0.5 - T, L], [-0.5 - T, 0]]
  const legR: Quad = [[0.5, L], [0.5, 0], [0.5 + T, 0], [0.5 + T, L]]
  const c = emptyConstruction()
  c.centres.push([0, L])
  c.arcs.push({ c: [0, L], r: 0.5, a0: Math.PI, a1: 0 })
  c.lines.push([[-0.62, L], [0.62, L]])
  return { ring: [legL, ...vous, legR], pier: 0.42, construction: c }
}

function horseshoe(rise: number): Gen {
  const cy = (rise * rise - 0.25) / (2 * rise)
  const R = rise - cy
  const b = Math.atan2(cy, 0.5)
  const a0 = Math.PI + b
  const a1 = -b
  const ch = chain([arcPiece([0, cy], R, a0, a1)])
  const js = jointsOn(ch, fractions(15, 7), flat)
  // Bed joints on the imposts stay level.
  js[0][1] = [-0.5 - T - 0.04, 0]
  js[15][1] = [0.5 + T + 0.04, 0]
  const c = emptyConstruction()
  c.centres.push([0, cy])
  c.arcs.push({ c: [0, cy], r: R, a0, a1 })
  c.lines.push([[-0.62, cy], [0.62, cy]])
  return { ring: ringFromJoints(js), pier: 0.42, construction: c }
}

function threeCentred(rise: number): Gen {
  const R1 = 0.2
  const phi = Math.PI / 2 - 2 * Math.atan((rise - R1) / (0.5 - R1))
  const D = (0.5 - R1) / Math.cos(phi)
  const R2 = R1 + D
  const C1: V2 = [-0.5 + R1, 0]
  const C3: V2 = [0.5 - R1, 0]
  const C2: V2 = [0, -D * Math.sin(phi)]
  const ch = chain([
    arcPiece(C1, R1, Math.PI, Math.PI - phi),
    arcPiece(C2, R2, Math.PI - phi, phi),
    arcPiece(C3, R1, phi, 0),
  ])
  const ring = ringFromJoints(jointsOn(ch, fractions(15, 7), flat))
  const c = emptyConstruction()
  c.centres.push(C1, C2, C3)
  c.arcs.push({ c: C1, r: R1, a0: Math.PI, a1: Math.PI - phi }, { c: C2, r: R2, a0: Math.PI - phi, a1: phi }, { c: C3, r: R1, a0: phi, a1: 0 })
  c.lines.push([C2, polar(C2, R2, Math.PI - phi)], [C2, polar(C2, R2, phi)])
  return { ring, pier: 0.42, construction: c }
}

function multifoil(rise: number): Gen {
  // Five lobes inside a semicircle of radius `rise`; cusps at the springings on radius 0.5.
  const lobes = 5
  const d = Math.PI / (2 * lobes)
  const Rb = rise
  // Lobe centre radius Rc and lobe radius ρ = Rb − Rc, with the end cusps on radius 0.5.
  const Rc = bisect((rc) => {
    const rho = Rb - rc
    const s = rho * rho - rc * rc * Math.sin(d) ** 2
    return rc * Math.cos(d) + Math.sqrt(Math.max(s, 0)) - 0.5
  }, 0.05, Rb - 0.05)
  const rho = Rb - Rc
  const centreOf = (j: number): V2 => polar([0, 0], Rc, Math.PI - (j + 0.5) * (Math.PI / lobes))
  const at = (theta: number): V2 => {
    const j = Math.min(lobes - 1, Math.max(0, Math.floor((Math.PI - theta) / (Math.PI / lobes))))
    const c = centreOf(j)
    const u: V2 = [Math.cos(theta), Math.sin(theta)]
    const uc = u[0] * c[0] + u[1] * c[1]
    const s = uc + Math.sqrt(Math.max(rho * rho - (c[0] * c[0] + c[1] * c[1]) + uc * uc, 0))
    return mul(u, s)
  }
  const js: Array<[V2, V2]> = []
  for (let k = 0; k <= 15; k++) {
    const theta = Math.PI * (1 - k / 15)
    const u: V2 = [Math.cos(theta), Math.sin(theta)]
    js.push([at(theta), mul(u, Rb + T)])
  }
  const c = emptyConstruction()
  c.centres.push([0, 0])
  for (let j = 0; j < lobes; j++) {
    const cj = centreOf(j)
    c.centres.push(cj)
    const p0 = at(Math.PI - j * (Math.PI / lobes) - 1e-6)
    const p1 = at(Math.PI - (j + 1) * (Math.PI / lobes) + 1e-6)
    let a0 = Math.atan2(p0[1] - cj[1], p0[0] - cj[0])
    let a1 = Math.atan2(p1[1] - cj[1], p1[0] - cj[0])
    if (a1 > a0) a1 -= 2 * Math.PI
    if (a0 - a1 > 2 * Math.PI) a0 -= 2 * Math.PI
    c.arcs.push({ c: cj, r: rho, a0, a1 })
  }
  c.dashed.push(sample((u) => polar([0, 0], Rc, Math.PI * (1 - u))))
  return { ring: ringFromJoints(js), pier: 0.42, construction: c }
}

/** Two-centred pointed arch of the given rise (equilateral, lancet, drop). */
function pointed(rise: number): Gen {
  const R = rise * rise + 0.25
  const CL: V2 = [-0.5 + R, 0]
  const aA = Math.atan2(rise, 0.5 - R)
  const half = chain([arcPiece(CL, R, Math.PI, aA)])
  const ring = pointedRing(half, flat)
  const c = emptyConstruction()
  const CR = mirror(CL)
  c.centres.push(CL, CR)
  c.arcs.push({ c: CL, r: R, a0: Math.PI, a1: aA }, { c: CR, r: R, a0: Math.PI - aA, a1: 0 })
  c.lines.push([CL, [0, rise]], [CR, [0, rise]])
  return { ring, pier: 0.42, construction: c }
}

function tudor(rise: number): Gen {
  const R1 = 0.2
  const C1: V2 = [-0.5 + R1, 0]
  const phi = (2 * Math.PI) / 3
  const u: V2 = [Math.cos(phi), Math.sin(phi)]
  const geo = (R2: number) => {
    const C2 = add(C1, mul(u, R1 - R2))
    const y = C2[1] + Math.sqrt(Math.max(R2 * R2 - C2[0] * C2[0], 0))
    return { C2, y }
  }
  const R2 = bisect((r) => geo(r).y - rise, 0.9 * (0.5 - R1) / Math.abs(u[0]) + R1, 6)
  const { C2 } = geo(R2)
  const aA = Math.atan2(rise - C2[1], -C2[0])
  const half = chain([arcPiece(C1, R1, Math.PI, phi), arcPiece(C2, R2, phi, aA)])
  const ring = pointedRing(half, flat)
  const c = emptyConstruction()
  c.centres.push(C1, C2, mirror(C1), mirror(C2))
  c.arcs.push(
    { c: C1, r: R1, a0: Math.PI, a1: phi },
    { c: C2, r: R2, a0: phi, a1: aA },
    { c: mirror(C2), r: R2, a0: Math.PI - aA, a1: Math.PI - phi },
    { c: mirror(C1), r: R1, a0: Math.PI - phi, a1: 0 },
  )
  c.lines.push([C2, polar(C2, R2, phi)], [mirror(C2), polar(mirror(C2), R2, Math.PI - phi)])
  return { ring, pier: 0.42, construction: c }
}

function ogee(rise: number): Gen {
  const R1 = 0.42
  const C1: V2 = [-0.08, 0]
  const phi = (2 * Math.PI) / 3
  const u: V2 = [Math.cos(phi), Math.sin(phi)]
  const geo = (R2: number) => {
    const C2 = add(C1, mul(u, R1 + R2))
    const cx = -C2[0] / R2
    if (Math.abs(cx) > 1) return { C2, y: -1, psi: 0 }
    const psi = -Math.acos(cx)
    return { C2, y: C2[1] + R2 * Math.sin(psi), psi }
  }
  const lo = (-C1[0] - u[0] * R1) / (1 + u[0]) + 1e-4
  const R2 = bisect((r) => geo(r).y - rise, lo, 3)
  const { C2, psi } = geo(R2)
  // Lower arc convex (centre inside), upper arc concave (centre outside).
  const half = chain([arcPiece(C1, R1, Math.PI, phi), arcPiece(C2, R2, phi + Math.PI, 2 * Math.PI + psi, true)])
  const thick = (p: V2) => (p[1] > 0.6 * rise ? T * 0.9 : T)
  // The point carries a finial-like key: its joints lean up, not out.
  const ring = pointedRing(half, thick, undefined, [-0.42, 1])
  const c = emptyConstruction()
  c.centres.push(C1, C2, mirror(C1), mirror(C2))
  c.arcs.push(
    { c: C1, r: R1, a0: Math.PI, a1: phi },
    { c: C2, r: R2, a0: phi + Math.PI, a1: 2 * Math.PI + psi },
    { c: mirror(C2), r: R2, a0: Math.PI - psi - 2 * Math.PI, a1: -phi },
    { c: mirror(C1), r: R1, a0: Math.PI - phi, a1: 0 },
  )
  c.lines.push([C1, C2], [mirror(C1), mirror(C2)])
  return { ring, pier: 0.42, construction: c }
}

function trefoil(rise: number): Gen {
  // Main equilateral arch (radius 1, centres on the springings) is the envelope.
  const R = rise * rise + 0.25
  const CL: V2 = [-0.5 + R, 0]
  const A: V2 = [0, rise]
  const rl = 0.25
  const Cl: V2 = [-0.5 + rl, 0]
  const rh = 0.6
  const Ch = add(A, mul(norm(sub(CL, A)), rh))
  // Cusp: intersection of the lobe and head circles (upper-left one).
  const d = len(sub(Ch, Cl))
  const a = (rl * rl - rh * rh + d * d) / (2 * d)
  const h = Math.sqrt(Math.max(rl * rl - a * a, 0))
  const e = norm(sub(Ch, Cl))
  const m = add(Cl, mul(e, a))
  const k1 = add(m, [-e[1] * h, e[0] * h])
  const k2 = add(m, [e[1] * h, -e[0] * h])
  const K = k1[1] > k2[1] ? k1 : k2
  const aK1 = Math.atan2(K[1] - Cl[1], K[0] - Cl[0])
  const aA = Math.atan2(A[1] - Ch[1], A[0] - Ch[0])
  // Clockwise from the cusp up to the apex.
  let aK2 = Math.atan2(K[1] - Ch[1], K[0] - Ch[0])
  while (aK2 < aA) aK2 += 2 * Math.PI
  const outer = (p: V2): V2 => add(CL, mul(norm(sub(p, CL)), R + T))
  const lobe = arcPiece(Cl, rl, Math.PI, aK1)
  const head = arcPiece(Ch, rh, aK2, aA)
  const withOuter = (pc: Piece): Piece => ({ at: pc.at, joint: (uu) => norm(sub(outer(pc.at(uu)), pc.at(uu))) })
  const half = chain([withOuter(lobe), withOuter(head)])
  const thick = (p: V2) => len(sub(outer(p), p))
  // Joint on the cusp: 3 stones on the lobe, 4 on the head.
  const fl = half.lengths[0] / half.total
  const splits = [0, fl / 3, (2 * fl) / 3, fl, fl + (1 - fl) / 4, fl + (1 - fl) / 2, fl + (3 * (1 - fl)) / 4, 1]
  const ring = pointedRing(half, thick, splits)
  const c = emptyConstruction()
  c.centres.push(Cl, Ch, mirror(Cl), mirror(Ch))
  c.arcs.push(
    { c: Cl, r: rl, a0: Math.PI, a1: aK1 },
    { c: Ch, r: rh, a0: aK2, a1: aA },
    { c: mirror(Ch), r: rh, a0: Math.PI - aA, a1: Math.PI - aK2 },
    { c: mirror(Cl), r: rl, a0: Math.PI - aK1, a1: 0 },
  )
  const aM = Math.atan2(rise, 0.5 - R)
  c.dashed.push(sample((uu) => polar(CL, R, Math.PI + (aM - Math.PI) * uu)), sample((uu) => mirror(polar(CL, R, Math.PI + (aM - Math.PI) * uu))))
  return { ring, pier: 0.42, construction: c }
}

function curveGen(at: (u: number) => V2, thick: (p: V2) => number = flat): { ring: Quad[]; ch: Chain } {
  const ch = chain([{ at }])
  return { ring: ringFromJoints(jointsOn(ch, fractions(15, 7), thick)), ch }
}

function parabolic(rise: number): Gen {
  const at = (u: number): V2 => {
    const x = u - 0.5
    return [x, rise * (1 - 4 * x * x)]
  }
  const { ring } = curveGen(at, () => 0.1)
  const p = 1 / (16 * rise)
  const c = emptyConstruction()
  c.centres.push([0, rise - p])
  c.curves.push(sample(at))
  c.lines.push([[-0.7, rise + p], [0.7, rise + p]], [[0, -0.02], [0, rise + p]])
  return { ring, pier: 0, depth: 0.26, construction: c }
}

function catenary(rise: number): Gen {
  const a = bisect((aa) => aa * (Math.cosh(0.5 / aa) - 1) - rise, 0.02, 10)
  const y = (x: number) => rise - a * (Math.cosh(x / a) - 1)
  const at = (u: number): V2 => [u - 0.5, y(u - 0.5)]
  const { ring } = curveGen(at)
  const c = emptyConstruction()
  c.curves.push(sample(at))
  // Hooke: the hanging chain, inverted.
  c.dashed.push(sample((u) => [u - 0.5, -y(u - 0.5) * 0.35]))
  c.lines.push([[-0.62, 0], [0.62, 0]])
  return { ring, pier: 0, construction: c }
}

function weightedCatenary(rise: number): Gen {
  // Gateway Arch centroid curve shape (NPS): y = h·(1 − (cosh(C·2x) − 1)/(cosh C − 1)), C = 3.0022.
  const C = 3.0022
  const y = (x: number) => rise * (1 - (Math.cosh(C * 2 * x) - 1) / (Math.cosh(C) - 1))
  const at = (u: number): V2 => [u - 0.5, y(u - 0.5)]
  // The section thins toward the crown.
  const { ring } = curveGen(at, (p) => 0.03 + 0.06 * (1 - Math.max(0, p[1]) / rise))
  const c = emptyConstruction()
  c.curves.push(sample(at))
  c.dashed.push(sample((u) => [u - 0.5, -y(u - 0.5) * 0.35]))
  c.lines.push([[-0.62, 0], [0.62, 0]])
  return { ring, pier: 0, depth: 0.14, construction: c }
}

function elliptical(rise: number): Gen {
  const at = (u: number): V2 => {
    const t = Math.PI * (1 - u)
    return [0.5 * Math.cos(t), rise * Math.sin(t)]
  }
  const { ring } = curveGen(at)
  const f = Math.sqrt(0.25 - rise * rise)
  const c = emptyConstruction()
  c.centres.push([-f, 0], [f, 0])
  c.curves.push(sample(at))
  const top = at(0.5)
  c.lines.push([[-0.62, 0], [0.62, 0]], [[-f, 0], top], [[f, 0], top])
  return { ring, pier: 0.42, construction: c }
}

function cycloid(): Gen {
  const r = 1 / (2 * Math.PI)
  const at = (u: number): V2 => {
    const t = 2 * Math.PI * u
    return [(t - Math.sin(t)) * r - 0.5, (1 - Math.cos(t)) * r]
  }
  const { ring } = curveGen(at)
  const c = emptyConstruction()
  c.centres.push([0, r])
  c.curves.push(sample(at))
  c.arcs.push({ c: [0, r], r, a0: 0, a1: 2 * Math.PI }, { c: [-0.5 + Math.PI * r * 0.5, r], r, a0: 0, a1: 2 * Math.PI })
  c.lines.push([[-0.62, 0], [0.62, 0]])
  return { ring, pier: 0.42, construction: c }
}

function rampant(rise: number): Gen {
  // Two arcs meeting level at the crown; left springing low, right one higher.
  const R1 = rise
  const R2 = 1 - R1
  const h = R1 - R2
  const C1: V2 = [-0.5 + R1, 0]
  const C2: V2 = [0.5 - R2, h]
  const ch = chain([arcPiece(C1, R1, Math.PI, Math.PI / 2), arcPiece(C2, R2, Math.PI / 2, 0)])
  const ring = ringFromJoints(jointsOn(ch, fractions(15, 5), flat))
  const c = emptyConstruction()
  c.centres.push(C1, C2)
  c.arcs.push({ c: C1, r: R1, a0: Math.PI, a1: Math.PI / 2 }, { c: C2, r: R2, a0: Math.PI / 2, a1: 0 })
  c.lines.push([[-0.62, 0], [0.62, h]], [C1, [C1[0], R1]])
  return { ring, pier: 0.42, rightUp: h, construction: c }
}

function lintel(): Gen {
  const X = 0.5 + PIER_W
  const H = 0.16
  const ring: Quad[] = []
  for (let k = 0; k < 15; k++) {
    const x0 = -X + (2 * X * k) / 15
    const x1 = -X + (2 * X * (k + 1)) / 15
    ring.push([[x0, 0], [x1, 0], [x1, H], [x0, H]])
  }
  const flags = ring.map((_, k) => FLAG.key | (k > 0 ? FLAG.hideStart : 0) | (k < 14 ? FLAG.hideEnd : 0))
  const c = emptyConstruction()
  // Bending, not thrust: the moment diagram under the beam.
  c.dashed.push(sample((u) => [u - 0.5, -0.06 - 0.22 * (1 - 4 * (u - 0.5) ** 2)]))
  c.lines.push([[-0.5, -0.06], [0.5, -0.06]])
  return { ring, pier: 0.72, ringOrder: ring.map(() => 0.6), flags, construction: c }
}

function jack(): Gen {
  const d = 1.2
  const H = 0.2
  const k = 1 + H / d
  const ring: Quad[] = []
  for (let i = 0; i < 15; i++) {
    const x0 = -0.5 + i / 15
    const x1 = -0.5 + (i + 1) / 15
    ring.push([[x0, 0], [x1, 0], [x1 * k, H], [x0 * k, H]])
  }
  const c = emptyConstruction()
  c.centres.push([0, -d])
  for (let i = 0; i <= 15; i += 3) c.lines.push([[0, -d], [(-0.5 + i / 15) * k, H]])
  return { ring, pier: 0.72, construction: c }
}

function corbel(rise: number): Gen {
  const n = 7
  const hc = rise / n
  const s = 0.06
  const xo = -0.5 - PIER_W
  const ring: Quad[] = []
  for (let k = 0; k < n; k++) {
    const xi = -0.5 + (k + 1) * s
    ring.push([[xi, k * hc], [xi, (k + 1) * hc], [xo, (k + 1) * hc], [xo, k * hc]])
  }
  const cap = -0.5 + n * s - 0.06
  ring.push([[cap, rise], [-cap, rise], [-cap, rise + hc], [cap, rise + hc]])
  for (let k = n - 1; k >= 0; k--) {
    const xi = 0.5 - (k + 1) * s
    ring.push([[xi, (k + 1) * hc], [xi, k * hc], [-xo, k * hc], [-xo, (k + 1) * hc]])
  }
  const c = emptyConstruction()
  const steps: V2[] = [[-0.5, 0]]
  for (let k = 0; k < n; k++) steps.push([-0.5 + (k + 1) * s, k * hc], [-0.5 + (k + 1) * s, (k + 1) * hc])
  c.curves.push(steps, steps.map(mirror))
  c.dashed.push([[-0.5, 0], [0, rise + 0.32], [0.5, 0]])
  return { ring, pier: 0.42, flags: ring.map((_, k) => (k === n ? FLAG.key : 0)), construction: c }
}

function shouldered(rise: number): Gen {
  const proj = 0.18
  const xo = -0.5 - PIER_W
  const X = 0.5 + PIER_W
  const H = 0.14
  const xAt = (y: number) => -0.5 + proj * Math.sin(Math.acos(Math.min(1, Math.max(-1, 1 - y / rise))))
  const ring: Quad[] = []
  for (let k = 0; k < 4; k++) {
    const y0 = (rise * k) / 4
    const y1 = (rise * (k + 1)) / 4
    ring.push([[xAt(y0), y0], [xAt(y1), y1], [xo, y1], [xo, y0]])
  }
  for (let k = 0; k < 7; k++) {
    const x0 = -X + (2 * X * k) / 7
    const x1 = -X + (2 * X * (k + 1)) / 7
    ring.push([[x0, rise], [x1, rise], [x1, rise + H], [x0, rise + H]])
  }
  for (let k = 3; k >= 0; k--) {
    const y0 = (rise * k) / 4
    const y1 = (rise * (k + 1)) / 4
    ring.push([[-xAt(y1), y1], [-xAt(y0), y0], [-xo, y0], [-xo, y1]])
  }
  const flags = ring.map((_, k) => (k >= 4 && k <= 10 ? FLAG.key | (k > 4 ? FLAG.hideStart : 0) | (k < 10 ? FLAG.hideEnd : 0) : 0))
  const ringOrder = ring.map((_, k) => (k < 4 ? k / 8 : k > 10 ? (14 - k) / 8 : 0.75))
  const c = emptyConstruction()
  const hollow = sample((u) => [xAt(rise * u), rise * u], 24)
  c.curves.push(hollow, hollow.map(mirror))
  c.lines.push([[-0.5 + proj, rise], [0.5 - proj, rise]])
  return { ring, pier: 0.72, ringOrder, flags, construction: c }
}

function triangular(rise: number): Gen {
  const A: V2 = [0, rise]
  const dir = norm(sub(A, [-0.5, 0]))
  const n: V2 = [-dir[1], dir[0]]
  const half = chain([{ at: (u) => add([-0.5, 0], mul(sub(A, [-0.5, 0]), u)), joint: () => n }])
  const ring = pointedRing(half, flat)
  const flags = ring.map((_, k) => {
    if (k === 7) return FLAG.key
    if (k < 7) return (k > 0 ? FLAG.hideStart : 0) | (k < 6 ? FLAG.hideEnd : 0)
    return (k > 8 ? FLAG.hideStart : 0) | (k < 14 ? FLAG.hideEnd : 0)
  })
  const c = emptyConstruction()
  c.lines.push([[-0.5, 0], A], [[0.5, 0], A], [A, [0, rise + T * 1.6]], [[-0.62, 0], [0.62, 0]])
  return { ring, pier: 0.55, flags, construction: c }
}

function relieving(): Gen {
  const X = 0.5 + PIER_W
  const H = 0.14
  const ring: Quad[] = []
  for (let k = 0; k < 4; k++) {
    const x0 = -X + (2 * X * k) / 4
    const x1 = -X + (2 * X * (k + 1)) / 4
    ring.push([[x0, 0], [x1, 0], [x1, H], [x0, H]])
  }
  const half = 0.62
  const r = 0.3
  const R = (half * half + r * r) / (2 * r)
  const C: V2 = [0, H + r - R]
  const b = Math.asin(half / R)
  const ch = chain([arcPiece(C, R, Math.PI / 2 + b, Math.PI / 2 - b)])
  const arch = ringFromJoints(jointsOn(ch, fractions(11, 5), () => 0.1))
  ring.push(...arch)
  const flags = ring.map((_, k) => (k < 4 ? (k > 0 ? FLAG.hideStart : 0) | (k < 3 ? FLAG.hideEnd : 0) : k === 9 ? FLAG.key : 0))
  const ringOrder = ring.map((_, k) => (k < 4 ? 0 : 0.2 + (0.8 * Math.min(k - 4, 14 - k)) / 5))
  const c = emptyConstruction()
  c.centres.push(C)
  c.arcs.push({ c: C, r: R, a0: Math.PI / 2 + b, a1: Math.PI / 2 - b })
  // Load path: from the crown down to the springings, around the opening.
  c.dashed.push([[0, H + r + 0.1], [-half, H]], [[0, H + r + 0.1], [half, H]])
  return { ring, pier: 0.6, ringOrder, flags, openRise: 0, construction: c }
}

function generate(i: number): Gen {
  const rise = ARCHES[i].rise
  switch (ARCHES[i].id) {
    case 'a-01':
      return semicircular()
    case 'a-02':
      return segmental(rise)
    case 'a-03':
      return stilted(rise)
    case 'a-04':
      return horseshoe(rise)
    case 'a-05':
      return threeCentred(rise)
    case 'a-06':
      return multifoil(rise)
    case 'a-07':
    case 'a-08':
    case 'a-09':
      return pointed(rise)
    case 'a-10':
      return tudor(rise)
    case 'a-11':
      return ogee(rise)
    case 'a-12':
      return trefoil(rise)
    case 'a-13':
      return parabolic(rise)
    case 'a-14':
      return catenary(rise)
    case 'a-15':
      return weightedCatenary(rise)
    case 'a-16':
      return elliptical(rise)
    case 'a-17':
      return cycloid()
    case 'a-18':
      return rampant(rise)
    case 'a-19':
      return lintel()
    case 'a-20':
      return jack()
    case 'a-21':
      return corbel(rise)
    case 'a-22':
      return shouldered(rise)
    case 'a-23':
      return triangular(rise)
    default:
      return relieving()
  }
}

function area(q: Quad): number {
  let s = 0
  for (let i = 0; i < 4; i++) {
    const a = q[i]
    const b = q[(i + 1) % 4]
    s += a[0] * b[1] - b[0] * a[1]
  }
  return s / 2
}

const DEPTH = 0.4

function build(i: number): Profile {
  const g = generate(i)
  const ys = PLINTH_H + g.pier
  const yr = ys + (g.rightUp ?? 0)
  const lift = (q: Quad): Quad => q.map((p) => [p[0], p[1] + ys]) as Quad
  const ring = g.ring.map(lift)
  if (ring.length !== RING) throw new Error(`[ARCH] ${ARCHES[i].code}: ${ring.length} ring stones`)

  // Crown: the ring stone whose intrados is highest (ties: nearest the axis). Keystone:
  // flagged by the generator, or that stone.
  let top = 0
  ring.forEach((q, k) => {
    const y = (q[0][1] + q[1][1]) / 2
    const x = Math.abs(q[0][0] + q[1][0]) / 2
    const t = ring[top]
    const ty = (t[0][1] + t[1][1]) / 2
    const tx = Math.abs(t[0][0] + t[1][0]) / 2
    if (y > ty + 1e-6 || (Math.abs(y - ty) <= 1e-6 && x < tx)) top = k
  })
  const crown: V2 = [(ring[top][0][0] + ring[top][1][0]) / 2, (ring[top][0][1] + ring[top][1][1]) / 2]
  let keystone = g.flags ? g.flags.findIndex((f) => f & FLAG.key) : -1
  if (keystone < 0) keystone = top

  const stones: Stone[] = ring.map((c, k) => {
    if (area(c) < -1e-9) console.warn(`[ARCH] ${ARCHES[i].code} stone ${k} is clockwise`)
    const order = g.ringOrder?.[k] ?? Math.min(k, 14 - k) / 7
    const flags = g.flags?.[k] ?? (k === keystone ? FLAG.key : 0)
    return { c, order, flags }
  })

  // Piers: under the springings, as wide as the ring stands on them.
  const plinthTop = PLINTH_H
  const pierL: Quad = [[-0.5 - PIER_W, plinthTop], [-0.5, plinthTop], [-0.5, ys], [-0.5 - PIER_W, ys]]
  const pierR: Quad = [[0.5, plinthTop], [0.5 + PIER_W, plinthTop], [0.5 + PIER_W, yr], [0.5, yr]]
  stones.push({ c: pierL, order: 0, flags: FLAG.pier }, { c: pierR, order: 0, flags: FLAG.pier })

  // Plinth: under everything.
  let x0 = -0.5 - PIER_W
  let x1 = 0.5 + PIER_W
  for (const q of ring) for (const p of q) {
    x0 = Math.min(x0, p[0])
    x1 = Math.max(x1, p[0])
  }
  const px0 = Math.min(x0, -0.5 - PIER_W) - 0.06
  const px1 = Math.max(x1, 0.5 + PIER_W) + 0.06
  stones.push({ c: [[px0, 0], [px1, 0], [px1, PLINTH_H], [px0, PLINTH_H]], order: 0, flags: FLAG.plinth })

  let y1 = 0
  for (const s of stones) for (const p of s.c) y1 = Math.max(y1, p[1])

  // Intrados polyline: inner corners of the ring.
  const intrados: V2[] = [ring[0][0]]
  for (const q of ring) intrados.push(q[1])

  const off = (p: V2): V2 => [p[0], p[1] + ys]
  const k = g.construction
  const construction: Construction = {
    centres: k.centres.map(off),
    arcs: k.arcs.map((a) => ({ ...a, c: off(a.c) })),
    curves: k.curves.map((c) => c.map(off)),
    lines: k.lines.map(([a, b]) => [off(a), off(b)] as [V2, V2]),
    dashed: k.dashed.map((c) => c.map(off)),
  }

  return {
    index: i,
    id: ARCHES[i].id,
    stones,
    depth: g.depth ?? DEPTH,
    springL: ys,
    springR: yr,
    crown: g.openRise !== undefined ? [0, ys + g.openRise] : crown,
    rise: g.openRise ?? crown[1] - ys,
    keystone,
    intrados,
    bounds: { x0: px0, x1: px1, y1 },
    construction,
  }
}

export const PROFILES: Profile[] = ARCHES.map((_, i) => build(i))

/** Largest elevation extents over all types (cell sizing). */
export const EXTENT = PROFILES.reduce(
  (e, p) => ({ x: Math.max(e.x, -p.bounds.x0, p.bounds.x1), y: Math.max(e.y, p.bounds.y1), z: Math.max(e.z, p.depth / 2 + 0.06) }),
  { x: 0, y: 0, z: 0 },
)

/** Stone texture: 24 rows × (18 stones × 3 texels), RGBA float. */
export const TEX_W = STONES * 3
export const TEX_H = PROFILES.length

export function stoneTexture(): Float32Array {
  const data = new Float32Array(TEX_W * TEX_H * 4)
  PROFILES.forEach((p, row) => {
    p.stones.forEach((s, k) => {
      const o = (row * TEX_W + k * 3) * 4
      const [c0, c1, c2, c3] = s.c
      data.set([c0[0], c0[1], c1[0], c1[1], c2[0], c2[1], c3[0], c3[1]], o)
      const depth = s.flags & FLAG.plinth ? p.depth + 0.12 : p.depth
      data.set([s.order, s.flags, depth, 0], o + 8)
    })
  })
  return data
}
