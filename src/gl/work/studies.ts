/**
 * The four studies, the iris and the plan sheet, built from the kit of parts
 * (blocks.ts) and the construction strokes (../construct/strokes.ts). Pure geometry:
 * no three.js objects here, so the numbers on the page can be checked against it.
 *
 * Dimensions come from ARCH_DIMS (sections 1–2): the aqueduct uses the Roman arch at
 * 1:1, the nave the Gothic arch at ×3, the gate the brutalist opening at 1:1.
 */
import { ARCH_DIMS } from '../archProfiles'
import { Sketch } from '../construct/strokes'
import type { StyleOpts, V3 as SV3 } from '../construct/strokes'
import { AQUEDUCT_BAYS, GATE_LIFTS, PIT, SHAFT_R, W, floorY } from '../../work/schedule'
import {
  Q_ID,
  add,
  box,
  makeBlock,
  norm,
  qAxis,
  qRotate,
  qYaw,
  rng,
  volumeOf,
  wedge,
  worldCentre,
} from './blocks'
import type { Block, Quat, Shape, V3 } from './blocks'

const PI = Math.PI
/** Strokes drawn from the start (x-ray line work, always complete). */
const ALWAYS: readonly [number, number] = [-2, -1.99]
/** Flat on the ground: local xy → world x/−z, local z → world +y. */
const FLAT: Quat = qAxis([1, 0, 0], -PI / 2)

export interface Frame {
  pos: V3
  yaw: number
}

// ───────────────────────────── Iris ─────────────────────────────

export const IRIS_PIECES = 16

/** The ground opens: 16 sector slabs that hinge down at the shaft rim. */
export function buildIris(): { blocks: Block[]; lines: Sketch } {
  const blocks: Block[] = []
  const n = IRIS_PIECES
  for (let i = 0; i < n; i++) {
    const t0 = (i / n) * 2 * PI
    const t1 = ((i + 1) / n) * 2 * PI
    const mid = (t0 + t1) / 2
    // Nearest the springing line (θ = 0, π) opens first.
    blocks.push(
      makeBlock(wedge(0, SHAFT_R, 0.8, t0, t1), [0, -0.4, 0], FLAT, {
        order: Math.abs(Math.sin(mid)),
        seed: (i * 0.618) % 1,
      }),
    )
  }

  // Drawn on the page first, in the plane of the ground (the mesh lies flat).
  const lines = new Sketch()
  const fade = [W.Iris[0] + 0.004, W.Iris[0] + 0.014, 0] as const
  lines.line([-80, 0, 0], [80, 0, 0], [0.0, 0.009], { width: 1.5, fade })
  lines.arc([0, 0, 0], SHAFT_R, 0, 2 * PI, [0.003, 0.012], { fade })
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * PI
    if (i === 0 || i === n / 2) continue // on the springing line
    const t = 0.005 + (i / n) * 0.006
    lines.line([0, 0, 0], [Math.cos(a) * SHAFT_R, Math.sin(a) * SHAFT_R, 0], [t, t + 0.004], { fade })
  }
  return { blocks, lines }
}

// ───────────────────────────── ST-01 Aqueduct (Roman) ─────────────────────────────

export const AQUEDUCT = {
  frame: { pos: [-5, floorY(0), -9] as V3, yaw: 0.5 },
  pitch: 3.0,
  depth: 1.6,
  ring: 0.42,
  voussoirs: 11,
  upper: { a: 0.5, ring: 0.22, voussoirs: 7, depth: 1.2, spring: 5.25, deck: 4.15 },
  height: 6.85,
} as const

/** Spandrel coursing: one block per pier span per course, cut to the extrados. */
function coursing(
  out: Block[],
  centres: number[],
  pierHalf: number,
  spring: number,
  rOut: number,
  courses: Array<[number, number]>,
  depth: number,
  order: (i: number) => number,
  sub: number,
): void {
  for (const [y0, y1] of courses) {
    const dy = y1 - spring
    const w = dy >= rOut ? 0 : Math.sqrt(rOut * rOut - dy * dy)
    // Between neighbouring arches, plus the two ends.
    for (let k = 0; k <= centres.length; k++) {
      const left = k === 0 ? centres[0] - (centres[1] - centres[0]) / 2 - pierHalf : centres[k - 1] + w
      const right = k === centres.length ? centres[k - 1] + (centres[1] - centres[0]) / 2 + pierHalf : centres[k] - w
      if (right - left < 0.02) continue
      const bay = Math.min(k, centres.length - 1)
      out.push(
        makeBlock(box([right - left, y1 - y0, depth - 0.02]), [(left + right) / 2, (y0 + y1) / 2, 0], Q_ID, {
          order: order(bay) + sub,
        }),
      )
    }
  }
}

export function buildAqueduct(): { blocks: Block[]; xray: Sketch } {
  const A = AQUEDUCT
  const { a, spring } = ARCH_DIMS.roman
  const rIn = a
  const rOut = a + A.ring
  const N = AQUEDUCT_BAYS
  const pierW = A.pitch - 2 * a
  const blocks: Block[] = []
  const rand = rng(11)
  const order = (bay: number) => (bay / N) * 0.85
  const centres = Array.from({ length: N }, (_, i) => i * A.pitch)

  // Piers, two courses each.
  for (let k = 0; k <= N; k++) {
    const x = (k - 0.5) * A.pitch
    const bay = Math.min(k, N - 1)
    for (const [y0, y1] of [
      [0, 1],
      [1, spring],
    ]) {
      blocks.push(makeBlock(box([pierW, y1 - y0, A.depth]), [x, (y0 + y1) / 2, 0], Q_ID, { order: order(bay) }))
    }
  }

  // Arch rings: 11 voussoirs, one centre on the springing line.
  centres.forEach((cx, i) => {
    for (let j = 0; j < A.voussoirs; j++) {
      const t0 = PI * (1 - (j + 1) / A.voussoirs)
      const t1 = PI * (1 - j / A.voussoirs)
      const key = j === (A.voussoirs - 1) / 2
      blocks.push(
        makeBlock(wedge(rIn, rOut, A.depth, t0, t1), [cx, spring, 0], Q_ID, {
          order: order(i) + 0.01 + j * 0.0012,
          flag: key && i === 0 ? 1 : 0,
        }),
      )
    }
  })

  // Spandrels up to the deck.
  const deck = 3.9
  const courses: Array<[number, number]> = []
  for (let y = spring; y < deck - 1e-6; y += (deck - spring) / 5) courses.push([y, y + (deck - spring) / 5])
  coursing(blocks, centres, pierW / 2, spring, rOut, courses, A.depth, order, 0.02)

  // String course.
  centres.forEach((cx, i) => {
    blocks.push(makeBlock(box([A.pitch, A.upper.deck - deck, A.depth + 0.2]), [cx, (deck + A.upper.deck) / 2, 0], Q_ID, { order: order(i) + 0.03 }))
  })

  // Upper tier: two small arches per bay.
  const U = A.upper
  const upperCentres: number[] = []
  centres.forEach((cx) => upperCentres.push(cx - A.pitch / 4, cx + A.pitch / 4))
  const uPitch = A.pitch / 2
  const uPierW = uPitch - 2 * U.a
  const uOrder = (j: number) => order(Math.floor(j / 2))
  for (let k = 0; k <= upperCentres.length; k++) {
    const x = upperCentres[0] + (k - 0.5) * uPitch
    blocks.push(
      makeBlock(box([uPierW, U.spring - U.deck, U.depth]), [x, (U.deck + U.spring) / 2, 0], Q_ID, {
        order: uOrder(Math.min(k, upperCentres.length - 1)) + 0.04,
      }),
    )
  }
  upperCentres.forEach((cx, j) => {
    for (let v = 0; v < U.voussoirs; v++) {
      const t0 = PI * (1 - (v + 1) / U.voussoirs)
      const t1 = PI * (1 - v / U.voussoirs)
      blocks.push(makeBlock(wedge(U.a, U.a + U.ring, U.depth, t0, t1), [cx, U.spring, 0], Q_ID, { order: uOrder(j) + 0.05 }))
    }
  })
  const uTop = 5.97
  coursing(blocks, upperCentres, uPierW / 2, U.spring, U.a + U.ring, [[U.spring, 5.61], [5.61, uTop]], U.depth, (j) => uOrder(j), 0.055)

  // Water channel on top.
  centres.forEach((cx, i) => {
    const o = order(i) + 0.06
    blocks.push(makeBlock(box([A.pitch, 6.25 - uTop, U.depth + 0.1]), [cx, (uTop + 6.25) / 2, 0], Q_ID, { order: o }))
    for (const s of [-1, 1]) {
      blocks.push(makeBlock(box([A.pitch, A.height - 6.25, 0.22]), [cx, (6.25 + A.height) / 2, s * (U.depth / 2 - 0.11)], Q_ID, { order: o }))
    }
  })

  blocks.forEach((b) => (b.seed = rand()))

  // ── X-ray: the timber centring each arch was turned on, and the hidden joints ──
  const xray = new Sketch()
  centres.forEach((cx) => {
    xray.arc([cx, spring, 0], rIn, 0, PI, ALWAYS, { width: 1.5 })
    xray.arc([cx, spring, 0], rIn - 0.16, 0, PI, ALWAYS)
    for (let s = 1; s <= 5; s++) {
      const t = (s / 6) * PI
      xray.line([cx + Math.cos(t) * 0.18, spring + Math.sin(t) * 0.18, 0], [cx + Math.cos(t) * (rIn - 0.16), spring + Math.sin(t) * (rIn - 0.16), 0], ALWAYS)
    }
    xray.line([cx - rIn, spring, 0], [cx + rIn, spring, 0], ALWAYS)
    for (const s of [-1, 1]) xray.line([cx + s * 0.75, spring, 0], [cx + s * 0.75, 0, 0], ALWAYS, { dash: 10 })
    for (let j = 1; j < A.voussoirs; j++) {
      const t = PI * (1 - j / A.voussoirs)
      xray.line([cx + Math.cos(t) * rIn, spring + Math.sin(t) * rIn, 0], [cx + Math.cos(t) * (rOut + 0.5), spring + Math.sin(t) * (rOut + 0.5), 0], ALWAYS, { mode: 'aid' })
    }
  })
  upperCentres.forEach((cx) => {
    xray.arc([cx, U.spring, 0], U.a, 0, PI, ALWAYS)
    xray.line([cx - U.a, U.spring, 0], [cx + U.a, U.spring, 0], ALWAYS)
  })
  return { blocks, xray }
}

// ───────────────────────────── ST-02 Nave (Gothic ×3) ─────────────────────────────

const NAVE_SCALE = 3
export const NAVE = {
  bays: 5,
  /** Half span (the Gothic arch's a, ×3). */
  b: ARCH_DIMS.gothic.a * NAVE_SCALE,
  spring: ARCH_DIMS.gothic.spring * NAVE_SCALE,
  rise: ARCH_DIMS.gothic.rise * NAVE_SCALE,
  /** First transverse rib. */
  z0: -6,
  rib: { radial: 0.35, depth: 0.3, pieces: 6 },
  web: { thick: 0.14, strips: 8 },
} as const

/** One half of a pointed arch in a vertical plane, as voussoirs. */
function pointedHalf(
  out: Block[],
  origin: V3,
  yaw: number,
  half: number,
  rise: number,
  side: 1 | -1,
  shape: { radial: number; depth: number; pieces: number },
  extra: Partial<Block> = {},
): void {
  // Centre on the springing line: x_c = (b² − h²) / 2b, on the opposite side.
  const xc = (half * half - rise * rise) / (2 * half)
  const R = half - xc
  const apex = Math.acos(-xc / R)
  const q = qYaw(yaw)
  const centre = add(origin, qRotate(q, [side * xc, 0, 0]))
  for (let i = 0; i < shape.pieces; i++) {
    let t0 = (apex * i) / shape.pieces
    let t1 = (apex * (i + 1)) / shape.pieces
    if (side < 0) [t0, t1] = [PI - t1, PI - t0]
    out.push(makeBlock(wedge(R - shape.radial / 2, R + shape.radial / 2, shape.depth, t0, t1), centre, q, { ...extra, order: (i + 0.5) / shape.pieces }))
  }
}

export function buildNave(): { ribs: Block[]; fabric: Block[] } {
  const { b, spring, rise, bays, z0 } = NAVE
  const Y = floorY(1) + spring
  const len = 2 * b
  const ribs: Block[] = []
  const fabric: Block[] = []

  const bayCentre = (j: number) => z0 - len * (j + 0.5)
  const both = (origin: V3, yaw: number, half: number, flag = 0) => {
    pointedHalf(ribs, origin, yaw, half, rise, 1, NAVE.rib, { flag })
    pointedHalf(ribs, origin, yaw, half, rise, -1, NAVE.rib, { flag })
  }

  // Transverse ribs across the nave.
  for (let j = 0; j <= bays; j++) both([0, Y, z0 - len * j], 0, b)
  for (let j = 0; j < bays; j++) {
    const zc = bayCentre(j)
    // Wall ribs (formerets) along both walls.
    for (const x of [-b, b]) both([x, Y, zc], PI / 2, b)
    // Diagonals: the first bay's boss stones are the floor's orange element.
    const diag = Math.hypot(b, b)
    const before = ribs.length
    both([0, Y, zc], PI / 4, diag)
    both([0, Y, zc], (3 * PI) / 4, diag)
    if (j === 0) {
      for (let i = before; i < ribs.length; i++) if (ribs[i].order > 0.9) ribs[i].flag = 1
    }
  }

  // Webs: two barrels per bay, each cut back to the groins (|x| = |dz|).
  const R = len // pointed arch radius = span
  const xc = -b
  const strip = b / NAVE.web.strips
  const webShape = (outer: number, side: 1 | -1): Shape | null => {
    const c = Math.min(1, (outer - xc) / R)
    const tMin = Math.acos(c)
    const tMax = PI / 3
    if (tMax - tMin < 0.01) return null
    const [t0, t1] = side > 0 ? [tMin, tMax] : [PI - tMax, PI - tMin]
    return wedge(R, R + NAVE.web.thick, strip - 0.015, t0, t1)
  }
  for (let j = 0; j < bays; j++) {
    const zc = bayCentre(j)
    for (let k = 0; k < NAVE.web.strips; k++) {
      const outer = (k + 1) * strip
      for (const s of [-1, 1] as const) {
        const off = s * (k + 0.5) * strip
        for (const side of [1, -1] as const) {
          const order = 0.6 * (j / (bays - 1)) + 0.4 * (1 - k / (NAVE.web.strips - 1))
          // Barrel across the nave (profile in x–y), cut where |x| > |dz|.
          const across = webShape(outer, side)
          if (across) fabric.push(makeBlock(across, [side * xc, Y, zc + off], Q_ID, { group: 1, order }))
          // Barrel along the nave (profile in z–y), cut where |dz| > |x|.
          const along = webShape(outer, side)
          if (along) fabric.push(makeBlock(along, add([off, Y, zc], qRotate(qYaw(PI / 2), [side * xc, 0, 0])), qYaw(PI / 2), { group: 1, order }))
        }
      }
    }
  }

  // Piers at every springing, with base and capital.
  for (let j = 0; j <= bays; j++) {
    for (const x of [-b, b]) {
      const z = z0 - len * j
      const fy = floorY(1)
      const order = j / bays
      fabric.push(makeBlock(box([0.9, spring, 0.9]), [x, fy + spring / 2, z], Q_ID, { group: 0, order }))
      fabric.push(makeBlock(box([1.3, 0.35, 1.3]), [x, fy + 0.175, z], Q_ID, { group: 0, order }))
      fabric.push(makeBlock(box([1.25, 0.3, 1.25]), [x, fy + spring - 0.15, z], Q_ID, { group: 0, order }))
    }
  }

  // Explode directions: away from each bay's centre, biased upward.
  const explode = (bl: Block) => {
    const c = worldCentre(bl)
    const j = Math.min(bays - 1, Math.max(0, Math.round((z0 - c[2]) / len - 0.5)))
    const centre: V3 = [0, Y + rise * 0.4, bayCentre(j)]
    bl.dir = norm([c[0] - centre[0], (c[1] - centre[1]) * 1.4 + 0.6, (c[2] - centre[2]) * 0.6])
  }
  const rand = rng(23)
  ribs.forEach((bl) => {
    explode(bl)
    bl.seed = rand()
  })
  fabric.forEach((bl) => {
    explode(bl)
    bl.seed = rand()
  })

  // Shatter: every rib stone starts as a piece of the floor-1 paving disc.
  const slots: Array<{ pos: V3; quat: Quat; shape: Shape }> = []
  const ring = SHAFT_R / 10
  let remaining = ribs.length
  for (let r = 0; r < 10 && remaining > 0; r++) {
    const n = r < 9 ? Math.min(6 * (r + 1), remaining) : remaining
    const offset = rand() * 2 * PI
    for (let i = 0; i < n; i++) {
      const t0 = offset + (i / n) * 2 * PI
      const t1 = offset + ((i + 1) / n) * 2 * PI
      slots.push({ pos: [0, floorY(0) - 0.15, 0], quat: FLAT, shape: wedge(r * ring, (r + 1) * ring, 0.3, t0, t1) })
    }
    remaining -= n
  }
  // Deterministic shuffle: stones fly every which way.
  for (let i = slots.length - 1; i > 0; i--) {
    const k = Math.floor(rand() * (i + 1))
    ;[slots[i], slots[k]] = [slots[k], slots[i]]
  }
  ribs.forEach((bl, i) => (bl.alt = slots[i]))

  return { ribs, fabric }
}

// ───────────────────────────── ST-03 Shell (Parabolic) ─────────────────────────────

/**
 * Four-point shell on a square: corners on the floor, free edges arching up. Every
 * section parallel to a side is a parabola:
 *   y = he(1 − X²) + he(1 − Z²) − c·he(1 − X²)(1 − Z²),  X = x/A, Z = z/A, c = 2 − H/he.
 * Hung upside down it is the chain net that becomes it.
 */
export const SHELL = {
  centre: [0, floorY(2), -16] as V3,
  netCentre: [0, floorY(1), 0] as V3,
  half: PIT,
  edgeRise: 2.2,
  rise: 4.8,
  thickness: 0.1,
  strings: 24,
} as const

export function shellHeight(x: number, z: number): number {
  const { half, edgeRise: he, rise } = SHELL
  const X = 1 - (x / half) ** 2
  const Z = 1 - (z / half) ** 2
  const c = 2 - rise / he
  return he * X + he * Z - c * he * X * Z
}

/** Mid-surface area by numeric integration (m²). */
export function shellArea(n = 200): number {
  const A = SHELL.half
  const h = (2 * A) / n
  let area = 0
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = -A + (i + 0.5) * h
      const z = -A + (j + 0.5) * h
      const dx = (shellHeight(x + 1e-4, z) - shellHeight(x - 1e-4, z)) / 2e-4
      const dz = (shellHeight(x, z + 1e-4) - shellHeight(x, z - 1e-4)) / 2e-4
      area += Math.sqrt(1 + dx * dx + dz * dz) * h * h
    }
  }
  return area
}

// ───────────────────────────── ST-04 Gate (Brutalist) ─────────────────────────────

export const GATE = {
  frame: { pos: [0, floorY(3), -10] as V3, yaw: 0 },
  podium: [9.6, 0.6, 8.4] as V3,
  post: 1.8,
  lintel: 2.4,
  depth: 1.8,
  lift: 0.55,
} as const

export const GATE_GROUP = { podium: 0, monolith: 1, frame: 2, plug: 3, pour: 4 } as const

export function buildGate(): { blocks: Block[]; formwork: Block[]; rebar: Sketch } {
  const { a, spring: head } = ARCH_DIMS.brutalist
  const G = GATE
  const base = G.podium[1]
  const width = 2 * a + 2 * G.post
  const top = base + head + G.lintel
  const blocks: Block[] = []
  const g = GATE_GROUP

  blocks.push(makeBlock(box(G.podium), [0, base / 2, 0], Q_ID, { group: g.podium }))
  // Cast as one monolith; the cut later reveals posts, lintel and the orange plug.
  blocks.push(makeBlock(box([width, top - base, G.depth]), [0, (base + top) / 2, 0], Q_ID, { group: g.monolith }))
  for (const s of [-1, 1]) {
    blocks.push(makeBlock(box([G.post, head, G.depth]), [s * (a + G.post / 2), base + head / 2, 0], Q_ID, { group: g.frame }))
  }
  blocks.push(makeBlock(box([width, G.lintel, G.depth]), [0, base + head + G.lintel / 2, 0], Q_ID, { group: g.frame }))
  blocks.push(makeBlock(box([2 * a, head, G.depth]), [0, base + head / 2, 0], Q_ID, { group: g.plug, flag: 1 }))
  // The wet surface of the pour (moved to the pour level in the shader).
  blocks.push(makeBlock(box([width - 0.02, 0.001, G.depth - 0.02]), [0, base, 0], Q_ID, { group: g.pour }))

  // Formwork: one lift of four panels per hard step.
  const formwork: Block[] = []
  const rand = rng(41)
  const t = 0.06
  for (let i = 0; i < GATE_LIFTS; i++) {
    const y = base + G.lift * (i + 0.5)
    const order = i / GATE_LIFTS
    for (const s of [-1, 1]) {
      formwork.push(makeBlock(box([width + 0.2, G.lift - 0.01, t]), [0, y, s * (G.depth / 2 + t / 2 + 0.02)], Q_ID, { order, dir: [0, 0.15, s], seed: rand() }))
      formwork.push(makeBlock(box([t, G.lift - 0.01, G.depth + 0.04]), [s * (width / 2 + t / 2 + 0.02), y, 0], Q_ID, { order, dir: [s, 0.15, 0], seed: rand() }))
    }
  }
  blocks.forEach((bl) => (bl.seed = rand()))

  // Rebar cage: bars and stirrups at 0.30 m, 0.10 m cover.
  const rebar = new Sketch()
  const c = 0.1
  const zs = [-G.depth / 2 + c, G.depth / 2 - c]
  for (const s of [-1, 1]) {
    const x0 = s * a
    const x1 = s * (a + G.post)
    const xs = [x0 + s * c, x1 - s * c]
    for (const x of xs) for (const z of zs) rebar.line([x, base + c, z], [x, top - c, z], ALWAYS, { width: 1.5 })
    for (let y = base + 0.15; y < top - 0.05; y += 0.3) {
      rebar.line([xs[0], y, zs[0]], [xs[1], y, zs[0]], ALWAYS)
      rebar.line([xs[1], y, zs[0]], [xs[1], y, zs[1]], ALWAYS)
      rebar.line([xs[1], y, zs[1]], [xs[0], y, zs[1]], ALWAYS)
      rebar.line([xs[0], y, zs[1]], [xs[0], y, zs[0]], ALWAYS)
    }
  }
  const ly = [base + head + c, top - c]
  for (const y of ly) for (const z of zs) rebar.line([-width / 2 + c, y, z], [width / 2 - c, y, z], ALWAYS, { width: 1.5 })
  for (let x = -a; x <= a + 1e-6; x += 0.3) {
    rebar.line([x, ly[0], zs[0]], [x, ly[1], zs[0]], ALWAYS)
    rebar.line([x, ly[1], zs[0]], [x, ly[1], zs[1]], ALWAYS)
    rebar.line([x, ly[1], zs[1]], [x, ly[0], zs[1]], ALWAYS)
    rebar.line([x, ly[0], zs[1]], [x, ly[0], zs[0]], ALWAYS)
  }
  return { blocks, formwork, rebar }
}

// ───────────────────────────── Plan sheet ─────────────────────────────

/** Panel centres on floor 4 (world x, z). ST-04 sits on the gate itself, at 1:1. */
export const PLAN = {
  panels: [
    [-12, -22],
    [0, -22],
    [-12, -10],
    [0, -10],
  ] as Array<[number, number]>,
  half: 5.5,
  /** Sheet centre and half size, for the camera. */
  centre: [-6, -16] as [number, number],
  extent: 12,
} as const

/**
 * The four footprints drawn as one sheet on the shaft floor. The sketch lies in the
 * world x/−z plane (mesh rotated flat), so a plan point (x, z) is drawn at (x, −z).
 */
export function buildPlan(): Sketch {
  const s = new Sketch()
  const [p0, p1] = W.Plan
  const span = p1 - p0
  const win = (i: number, f0: number, f1: number): readonly [number, number] => {
    // ST-04 first (the gate just flattened into it), then 01 → 03.
    const slot = i === 3 ? 0 : i + 1
    const start = p0 + span * (0.02 + slot * 0.12)
    return [start + span * 0.4 * f0, start + span * 0.4 * f1]
  }
  const P = (i: number, x: number, z: number): SV3 => [PLAN.panels[i][0] + x, -(PLAN.panels[i][1] + z), 0]
  const rect = (i: number, x0: number, z0: number, x1: number, z1: number, w: readonly [number, number], o: StyleOpts = {}) => {
    s.line(P(i, x0, z0), P(i, x1, z0), w, o)
    s.line(P(i, x1, z0), P(i, x1, z1), w, o)
    s.line(P(i, x1, z1), P(i, x0, z1), w, o)
    s.line(P(i, x0, z1), P(i, x0, z0), w, o)
  }

  // Sheet frames.
  for (let i = 0; i < 4; i++) rect(i, -PLAN.half, -PLAN.half, PLAN.half, PLAN.half, win(i, 0, 0.25), { mode: 'aid' })

  // ST-01: piers in a row, arches dashed above, the deck outline.
  {
    const A = AQUEDUCT
    const len = (AQUEDUCT_BAYS - 1) * A.pitch + A.pitch + 0.8
    const k = 10 / len
    const x0 = -((AQUEDUCT_BAYS - 1) * A.pitch) / 2
    const pw = (A.pitch - 2 * ARCH_DIMS.roman.a) / 2
    rect(0, -len / 2 * k, -A.depth / 2 * k - 0.1, len / 2 * k, A.depth / 2 * k + 0.1, win(0, 0.1, 0.4))
    for (let i = 0; i <= AQUEDUCT_BAYS; i++) {
      const x = (x0 + (i - 0.5) * A.pitch) * k
      rect(0, x - pw * k, -A.depth / 2 * k, x + pw * k, A.depth / 2 * k, win(0, 0.3 + i * 0.02, 0.5 + i * 0.02))
    }
    s.line(P(0, -len / 2 * k, 0), P(0, len / 2 * k, 0), win(0, 0.5, 0.9), { dash: 40, mode: 'aid' })
  }

  // ST-02: piers, transverse and diagonal ribs dashed (vault above).
  {
    const { b, bays, z0 } = NAVE
    const len = 2 * b * bays
    const k = 10 / (len + 1)
    // Nave runs along the sheet's x: plan z → sheet x.
    const X = (z: number) => (z - (z0 - len / 2)) * -k
    for (let j = 0; j <= bays; j++) {
      const z = z0 - 2 * b * j
      for (const x of [-b, b]) rect(1, X(z) - 0.15, x * k - 0.15, X(z) + 0.15, x * k + 0.15, win(1, 0.1 + j * 0.03, 0.3 + j * 0.03))
      s.line(P(1, X(z), -b * k), P(1, X(z), b * k), win(1, 0.3 + j * 0.03, 0.5 + j * 0.03), { dash: 12 })
    }
    for (let j = 0; j < bays; j++) {
      const za = z0 - 2 * b * j
      const zb = za - 2 * b
      s.line(P(1, X(za), -b * k), P(1, X(zb), b * k), win(1, 0.5, 0.8), { dash: 16 })
      s.line(P(1, X(za), b * k), P(1, X(zb), -b * k), win(1, 0.55, 0.85), { dash: 16 })
    }
    for (const x of [-b, b]) s.line(P(1, X(z0), x * k), P(1, X(z0 - len), x * k), win(1, 0.6, 0.9), { mode: 'aid' })
  }

  // ST-03: the square, four supports, contours of the shell.
  {
    const A = SHELL.half
    rect(2, -A, -A, A, A, win(2, 0.05, 0.3))
    for (const [x, z] of [[-A, -A], [A, -A], [A, A], [-A, A]]) rect(2, x - 0.25, z - 0.25, x + 0.25, z + 0.25, win(2, 0.2, 0.35))
    const levels = [1, 2, 3, 4]
    levels.forEach((level, li) => {
      const n = 48
      const pts: SV3[] = []
      for (let i = 0; i <= n; i++) {
        const t = (i / n) * 2 * PI
        // Bisection along the ray from the crown for the contour radius.
        let lo = 0
        let hi = A * Math.SQRT2
        const inside = (r: number) => {
          const x = Math.cos(t) * r
          const z = Math.sin(t) * r
          return Math.abs(x) <= A && Math.abs(z) <= A && shellHeight(x, z) >= level
        }
        for (let it = 0; it < 24; it++) {
          const mid = (lo + hi) / 2
          if (inside(mid)) lo = mid
          else hi = mid
        }
        pts.push(P(2, Math.cos(t) * lo, Math.sin(t) * lo))
      }
      for (let i = 0; i < n; i++) s.line(pts[i], pts[i + 1], win(2, 0.35 + li * 0.1, 0.55 + li * 0.1), { mode: li % 2 ? 'aid' : 'line' })
    })
  }

  // ST-04: podium, posts, the lintel over the opening dashed, the cut in signal.
  {
    const { a } = ARCH_DIMS.brutalist
    const G = GATE
    const w = a + G.post
    rect(3, -G.podium[0] / 2, -G.podium[2] / 2, G.podium[0] / 2, G.podium[2] / 2, win(3, 0, 0.3))
    for (const sgn of [-1, 1]) rect(3, sgn * a, -G.depth / 2, sgn * w, G.depth / 2, win(3, 0.2, 0.5))
    s.line(P(3, -a, -G.depth / 2), P(3, a, -G.depth / 2), win(3, 0.45, 0.6), { dash: 14 })
    s.line(P(3, -a, G.depth / 2), P(3, a, G.depth / 2), win(3, 0.5, 0.65), { dash: 14 })
    // The plug, punched out through the back, lies on the podium behind the gate.
    const back = G.depth / 2 + 0.6
    rect(3, -a, -back - ARCH_DIMS.brutalist.spring, a, -back, win(3, 0.6, 0.9), { mode: 'final' })
  }
  return s
}

// ───────────────────────────── Stats (the numbers on the page) ─────────────────────────────

const DENSITY = 24 // kN/m³, reinforced / mass concrete

export interface StudyStats {
  volume: number
  load: number
}

const stat = (volume: number): StudyStats => ({ volume, load: volume * DENSITY })
const sum = (blocks: Block[]) => blocks.reduce((v, b) => v + volumeOf(b), 0)

export function computeStats(): StudyStats[] {
  const aq = buildAqueduct().blocks
  const nave = buildNave()
  const gate = buildGate().blocks.filter((b) => b.group !== GATE_GROUP.monolith && b.group !== GATE_GROUP.pour)
  return [
    stat(sum(aq)),
    stat(sum(nave.ribs) + sum(nave.fabric)),
    stat(shellArea() * SHELL.thickness),
    stat(sum(gate)),
  ]
}

