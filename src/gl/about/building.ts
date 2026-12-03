/**
 * Section A–A as geometry: the massing (one instanced block draw), the route, the level
 * marks and the A–A line (one grouped stroke set). Built once from src/about/layout.ts.
 *
 * Massing blocks carry their storey in aAnim.y (the layer moves storeys apart through
 * uStorey[]) and their kind in aAnim.w (see KIND): structure is cut at the front face and
 * drawn as poché; the skin closes each storey until the section plane passes; the earth is
 * cut too, with its own hatch; the portal's infill drops out at the end.
 */
import { Sketch } from '../construct/strokes'
import type { V3 as SV3 } from '../construct/strokes'
import { box, makeBlock, wedge } from '../work/blocks'
import type { Block } from '../work/blocks'
import {
  BASE,
  DATUM_Y,
  EARTH_X,
  FRONT,
  HALF_W,
  PILE_TIP,
  PORTAL,
  ROOF,
  SHAFT_HALF_W,
  SLAB,
  STOREYS,
  WALL,
  worldY,
} from '../../about/layout'

export const KIND = { structure: 0, skin: 1, earth: 2, ring: 3, infill: 4, board: 5, glow: 6 } as const
/** Storey slots in uStorey[]: 0–4 the storeys, 5 the earth. */
export const EARTH = 5

/** Stroke groups of the overlay set. */
export const G = { site: 5, outline: 6, cut: 7 } as const
export const GROUPS = 8

/** Where the route runs: just inside the cut, in front of every miniature. */
export const ROUTE_Z = FRONT - 0.7

/** Strokes that leave again: drawn over channel 0 → 1, gone over 1.1 → 1.3. */
const FADE = [1.1, 1.3, 0] as const

function rnd(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

function slabBox(
  out: Block[],
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  group: number,
  kind: number,
  seed = 0,
  order = 0,
): void {
  out.push(
    makeBlock(box([x1 - x0, y1 - y0, z1 - z0]), [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], undefined, {
      group,
      flag: kind,
      seed,
      order,
    }),
  )
}

export function buildMassing(): Block[] {
  const b: Block[] = []
  const back0 = -FRONT - WALL
  const S = KIND.structure

  STOREYS.forEach((s, i) => {
    const hw = s.halfW
    const x0 = -hw - WALL
    const x1 = hw + WALL
    const y0 = worldY(s.floor)
    const y1 = worldY(s.top)
    const slabT = i === 4 ? s.floor - BASE : SLAB
    // Floor slab, back wall, side walls; the front is the cut (z = FRONT).
    slabBox(b, x0, x1, worldY(s.floor - slabT), y0, back0, FRONT, i, S, i * 7 + 1)
    slabBox(b, x0, x1, y0, y1, back0, -FRONT, i, S, i * 7 + 2)
    slabBox(b, x0, -hw, y0, y1, -FRONT, FRONT, i, S, i * 7 + 3)
    slabBox(b, hw, x1, y0, y1, -FRONT, FRONT, i, S, i * 7 + 4)
    // Skin: closes the storey (its slab included) until the section plane has passed.
    const skinTop = i === 0 ? ROOF : s.top
    slabBox(b, x0, x1, worldY(s.floor - slabT), worldY(skinTop), FRONT + 0.01 + i * 0.012, FRONT + 0.14 + i * 0.012, i, KIND.skin, i * 7 + 5)
  })

  // L01: roof slab.
  const l1 = STOREYS[0]
  slabBox(b, -HALF_W - WALL, HALF_W + WALL, worldY(l1.top), worldY(ROOF), back0, FRONT, 0, S, 6)

  // L03: the three upper floor slabs between the shaft's floors (the lowest is its floor).
  const l3 = STOREYS[2]
  for (let k = 0; k < 3; k++) {
    const f = l3.floors![k]
    slabBox(b, -SHAFT_HALF_W - WALL, SHAFT_HALF_W + WALL, worldY(f - SLAB), worldY(f), back0, FRONT, 2, S, 20 + k)
  }

  // L04: its ceiling either side of the shaft.
  const l4 = STOREYS[3]
  for (const sgn of [-1, 1]) {
    const xa = sgn * (SHAFT_HALF_W + WALL)
    const xb = sgn * (HALF_W + WALL)
    slabBox(b, Math.min(xa, xb), Math.max(xa, xb), worldY(l4.top), worldY(l4.top + SLAB), back0, FRONT, 3, S, 30 + sgn)
  }

  // L02: the drawing board on the back wall (ink).
  const l2 = STOREYS[1]
  slabBox(b, -HALF_W + 0.7, HALF_W - 0.7, worldY(l2.floor + 0.4), worldY(l2.top - 0.35), -FRONT, -FRONT + 0.05, 1, KIND.board, 40)

  // L05: piles under the base slab, with caps; their faces are cut at the front.
  const l5 = STOREYS[4]
  const pileX = [-21, -14, -7, 7, 14, 21]
  pileX.forEach((x, k) => {
    slabBox(b, x - 0.45, x + 0.45, worldY(PILE_TIP + 0.6), worldY(BASE - 0.7), FRONT - 1.4, FRONT + 0.006, 4, S, 50 + k)
    slabBox(b, x - 1.1, x + 1.1, worldY(BASE - 0.7), worldY(BASE), FRONT - 2.2, FRONT + 0.006, 4, S, 60 + k)
  })

  // L05: the foundation portal in the back wall: ring, jambs, its glow, and the infill.
  const cy = worldY(l5.floor + PORTAL.spring)
  const zr0 = -FRONT
  const zr1 = -FRONT + 0.5
  const n = 9
  for (let k = 0; k < n; k++) {
    const t0 = (Math.PI * k) / n
    const t1 = (Math.PI * (k + 1)) / n
    b.push(
      makeBlock(wedge(PORTAL.a, PORTAL.a + PORTAL.ring, zr1 - zr0, t0, t1), [PORTAL.x, cy, (zr0 + zr1) / 2], undefined, {
        group: 4,
        flag: KIND.ring,
        seed: 70 + k,
      }),
    )
  }
  for (const sgn of [-1, 1]) {
    const xa = PORTAL.x + sgn * PORTAL.a
    const xb = PORTAL.x + sgn * (PORTAL.a + PORTAL.ring)
    slabBox(b, Math.min(xa, xb), Math.max(xa, xb), worldY(l5.floor), cy, zr0, zr1, 4, KIND.ring, 80 + sgn)
  }
  // Glow: the opening itself, a sliver in front of the back wall.
  slabBox(b, PORTAL.x - PORTAL.a, PORTAL.x + PORTAL.a, worldY(l5.floor), cy, -FRONT, -FRONT + 0.02, 4, KIND.glow, 90)
  b.push(
    makeBlock(wedge(0.001, PORTAL.a, 0.02, 0, Math.PI), [PORTAL.x, cy, -FRONT + 0.01], undefined, { group: 4, flag: KIND.glow, seed: 91 }),
  )
  // Infill: coursed stones filling the opening; they drop out in a random order.
  const r = rnd(7)
  const course = 0.46
  const za = -FRONT + 0.03
  const zb = -FRONT + 0.44
  for (let y = 0; y < PORTAL.spring + PORTAL.a - 0.05; y += course) {
    const ym = y + course / 2
    const dy = ym - PORTAL.spring
    const half = dy <= 0 ? PORTAL.a : Math.sqrt(Math.max(0, PORTAL.a * PORTAL.a - dy * dy))
    if (half < 0.2) continue
    const w = 2 * half - 0.04
    const count = Math.max(1, Math.round(w / 0.62))
    const sw = w / count
    const off = (Math.round(y / course) % 2) * sw * 0.5
    for (let k = 0; k < count; k++) {
      let xa = PORTAL.x - half + 0.02 + k * sw + off
      let xb = xa + sw - 0.04
      xa = Math.max(xa, PORTAL.x - half + 0.02)
      xb = Math.min(xb, PORTAL.x + half - 0.02)
      if (xb - xa < 0.12) continue
      slabBox(b, xa, xb, worldY(l5.floor + y + 0.02), worldY(l5.floor + y + course - 0.02), za, zb, 4, KIND.infill, 100 + b.length, r())
    }
  }

  // Earth: around and under everything below ground; its front is cut too.
  const E = KIND.earth
  const ez0 = -FRONT - 8
  const yDeep = worldY(PILE_TIP)
  slabBox(b, -EARTH_X, -HALF_W - WALL, yDeep, DATUM_Y, ez0, FRONT, EARTH, E, 200)
  slabBox(b, HALF_W + WALL, EARTH_X, yDeep, DATUM_Y, ez0, FRONT, EARTH, E, 201)
  slabBox(b, -HALF_W - WALL, HALF_W + WALL, yDeep, worldY(BASE), ez0, FRONT, EARTH, E, 202)
  slabBox(b, -HALF_W - WALL, HALF_W + WALL, worldY(BASE), DATUM_Y - SLAB, ez0, back0, EARTH, E, 203)
  const shaftY0 = worldY(l4.top + SLAB)
  const shaftY1 = worldY(l2.floor - SLAB)
  slabBox(b, -HALF_W - WALL, -SHAFT_HALF_W - WALL, shaftY0, shaftY1, back0, FRONT, EARTH, E, 204)
  slabBox(b, SHAFT_HALF_W + WALL, HALF_W + WALL, shaftY0, shaftY1, back0, FRONT, EARTH, E, 205)
  return b
}

/** The route: a polyline through the building, each point tagged with its storey. */
export interface RoutePoint {
  p: SV3
  storey: number
}

export function routePoints(): RoutePoint[] {
  const z = ROUTE_Z
  const l = STOREYS
  const at = (lv: number) => worldY(lv + 1.1)
  const y1 = at(l[0].floor)
  const y2 = at(l[1].floor)
  const fy = l[2].floors!.map(at)
  const ya = at(l[3].floor) - 0.35
  const y5 = at(l[4].floor) - 0.6
  const pts: Array<[number, number, number]> = [
    // In from the left at ground level, along the corridor to its far portal…
    [-HALF_W - 6, y1, 0],
    [19, y1, 0],
    // …down the stair into the drawing office, back along the board…
    [22.5, y2, 1],
    [-14, y2, 1],
    // …down the shaft, floor by floor…
    [-9, fy[0], 2],
    [7, fy[0], 2],
    [10, fy[1], 2],
    [-7, fy[1], 2],
    [-10, fy[2], 2],
    [7, fy[2], 2],
    [10, fy[3], 2],
    [-7, fy[3], 2],
    // …into the archive, past the twenty-four…
    [-10.5, ya, 3],
    [20, ya, 3],
    // …and down to the foundations, to the portal.
    [22.5, y5, 4],
    [PORTAL.x, y5, 4],
  ]
  const out: RoutePoint[] = pts.map(([x, y, s]) => ({ p: [x, y, z], storey: s }))
  out.push({ p: [PORTAL.x, y5, -FRONT + 0.6], storey: 4 })
  return out
}

/**
 * Overlay drawing (grouped):
 * - storeys 0–4: ch 0 route, ch 1 level datums, ch 2 storey-height dimensions;
 * - site: the ground line; outline: the hidden building (dashed) before the cut;
 * - cut: the A–A line, moved by its group transform.
 */
export function buildOverlay(): { sketch: Sketch; routeLength: number } {
  const s = new Sketch()

  // Route: windows by cumulative length, so it draws at one speed.
  const pts = routePoints()
  let total = 0
  const lens: number[] = []
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1].p
    const c = pts[i].p
    const d = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2])
    lens.push(d)
    total += d
  }
  let acc = 0
  for (let i = 1; i < pts.length; i++) {
    const t0 = acc / total
    acc += lens[i - 1]
    const t1 = acc / total
    s.setGroup(pts[i - 1].storey, 0)
    s.line(pts[i - 1].p, pts[i].p, [t0, t1 + 1e-4], { mode: 'final', width: 2.5, fade: FADE })
  }

  // Level datums: a dashed leader from the building out past the earth, and a ▽.
  const xm = -EARTH_X - 1.6
  const datum = (storey: number, level: number, k: number) => {
    const y = worldY(level)
    const z = FRONT + 0.2
    s.setGroup(storey, 1)
    const t = 0.1 + k * 0.03
    s.line([-HALF_W - WALL, y, z], [xm + 0.35, y, z], [t, t + 0.5], { mode: 'aid', dash: 6 })
    s.line([xm - 0.35, y + 0.55, z], [xm + 0.35, y + 0.55, z], [t + 0.4, t + 0.55])
    s.line([xm - 0.35, y + 0.55, z], [xm, y, z], [t + 0.45, t + 0.6])
    s.line([xm, y, z], [xm + 0.35, y + 0.55, z], [t + 0.5, t + 0.65])
  }
  STOREYS.forEach((st, i) => {
    if (st.floors) st.floors.forEach((f, k) => datum(i, f, k))
    else datum(i, st.floor, 0)
  })

  // Storey heights: a dimension chain outside the datums.
  const xd = -EARTH_X - 3.4
  STOREYS.forEach((st, i) => {
    const z = FRONT + 0.2
    const ya = worldY(st.floor)
    const yb = worldY(st.top)
    s.setGroup(i, 2)
    s.line([xd, ya, z], [xd, yb, z], [0, 0.6])
    for (const y of [ya, yb]) s.line([xd - 0.3, y - 0.3, z], [xd + 0.3, y + 0.3, z], [0.5, 0.7], { width: 1.5 })
  })

  // Site: the ground line, either side of the corridor.
  s.setGroup(G.site, 0)
  const zf = FRONT + 0.15
  s.line([-EARTH_X, DATUM_Y, zf], [-HALF_W - WALL, DATUM_Y, zf], [0, 0.6], { width: 2 })
  s.line([HALF_W + WALL, DATUM_Y, zf], [EARTH_X, DATUM_Y, zf], [0.2, 0.8], { width: 2 })

  // Outline: the hidden building under the ground, dashed, as a section drawing shows it.
  s.setGroup(G.outline, 0)
  STOREYS.forEach((st, i) => {
    if (i === 0) return
    const x0 = -st.halfW - WALL
    const x1 = st.halfW + WALL
    const y0 = worldY(st.floor - (i === 4 ? st.floor - BASE : SLAB))
    const y1 = worldY(st.top)
    const z = FRONT + 0.25
    const t = 0.08 * i
    s.line([x0, y0, z], [x1, y0, z], [t, t + 0.5], { mode: 'aid', dash: 10, fade: FADE })
    s.line([x1, y0, z], [x1, y1, z], [t + 0.1, t + 0.55], { mode: 'aid', dash: 10, fade: FADE })
    s.line([x1, y1, z], [x0, y1, z], [t + 0.15, t + 0.6], { mode: 'aid', dash: 10, fade: FADE })
    s.line([x0, y1, z], [x0, y0, z], [t + 0.2, t + 0.65], { mode: 'aid', dash: 10, fade: FADE })
  })

  // Cut: the A–A plane seen edge-on, with its view arrows at both ends.
  s.setGroup(G.cut, 0)
  const zc = FRONT + 0.3
  const top = worldY(ROOF) + 3.2
  const bot = worldY(PILE_TIP) - 1.6
  s.line([0, bot, zc], [0, top, zc], [0, 0.8], { width: 1.5, fade: FADE })
  for (const y of [top, bot]) {
    s.line([0, y, zc], [0, y, zc - 2.2], [0.75, 0.9], { width: 1.5, fade: FADE })
    s.line([0, y, zc - 2.2], [0.35, y, zc - 1.6], [0.85, 1], { width: 1.5, fade: FADE })
    s.line([0, y, zc - 2.2], [-0.35, y, zc - 1.6], [0.85, 1], { width: 1.5, fade: FADE })
  }

  return { sketch: s, routeLength: total }
}

/** Datum anchors (world) for the DOM level labels: one per storey, at its floor. */
export function markAnchors(): SV3[] {
  return STOREYS.map((st) => [-EARTH_X - 1.6, worldY(st.floor), FRONT + 0.2] as SV3)
}

/** The cut line's ends (world, x = 0; the layer adds the cut). */
export const CUT_ENDS = { top: worldY(ROOF) + 3.2, bottom: worldY(PILE_TIP) - 1.6, z: FRONT + 0.3 }
