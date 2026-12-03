/**
 * Where everything in Section A–A is, and where the camera looks, at any point of the
 * About pin. Pure: the WebGL layer calls it each frame; the DOM (HUD, rail, cards) and the
 * validation script call it to know what should be on screen.
 */
import type { Box, Margins } from '../gl/ortho'
import { B, EXPLODE, PORTAL_BEAT, PULL, ROUTE, SLAM_AT, SLICE, STOP, beatAt, clamp01, duskAt, ease, lin, smooth, stopAt, sub } from './schedule'
import { DATUM_Y, EARTH_X, FRONT, PILE_TIP, PORTAL, ROOF, SECTION_BOX, STOREYS, storeyBox, worldY } from './layout'

/** The section view (a section-axonometric: mostly frontal, a little from above, right). */
export const SEC = { yaw: 0.34, pitch: 0.15 }
/** The exploded view: isometric. */
export const ISO = { yaw: Math.PI / 4, pitch: Math.atan(1 / Math.SQRT2) }
/** Tour: each storey is seen from where its miniature reads best. */
const TOUR = [
  { yaw: 0.64, pitch: 0.18 },
  { yaw: 0.2, pitch: 0.12 },
  { yaw: 0.3, pitch: 0.12 },
  { yaw: 0.14, pitch: 0.1 },
  { yaw: 0.24, pitch: 0.12 },
]
const PORTAL_POSE = { yaw: 0.05, pitch: 0.05 }

/** Usable part of the screen (fractions). Overview: HUD on top, rail right, caption below. */
export const M_SECTION_LAND: Margins = { l: 0.05, r: 0.1, t: 0.14, b: 0.13 }
export const M_SECTION_PORT: Margins = { l: 0.05, r: 0.05, t: 0.2, b: 0.3 }
/** Tour: the card takes the left (landscape) or the bottom (portrait). */
export const M_STOP_LAND: Margins = { l: 0.37, r: 0.1, t: 0.15, b: 0.1 }
export const M_STOP_PORT: Margins = { l: 0.05, r: 0.05, t: 0.22, b: 0.5 }
/** Foundations: the colophon card is wider. */
export const M_FOUND_LAND: Margins = { l: 0.42, r: 0.1, t: 0.15, b: 0.1 }
export const M_FOUND_PORT: Margins = { l: 0.05, r: 0.05, t: 0.2, b: 0.55 }

/** Plan cut range: below the pile tips → over the roof. */
const CLIMB_FROM = worldY(PILE_TIP) - 1.5
const CLIMB_TO = worldY(ROOF) + 1.5
/** Section cut fully open / swept: world x past either side of the earth. */
export const CUT_OPEN = EARTH_X + 3
export const CUT_CLOSED = -EARTH_X - 3

/** Archive: the 24 arches on one ground line (Index modules × ARCHIVE_S). */
export const ARCHIVE_S = 1.15
export const ARCHIVE_PITCH = 1.44 * ARCHIVE_S + 0.22
export function archiveX(i: number): number {
  return (i - (COUNT_ARCHES - 1) / 2) * ARCHIVE_PITCH
}
const COUNT_ARCHES = 24

/** Extra room left of the building for the level datums and the dimension chain. */
const MARKS_X = EARTH_X + 4.2

export interface Pose {
  /** Box to frame (world), or the Index's plan box (the layer supplies it). */
  box: Box
  plan: boolean
  m: Margins
}

export interface AboutFrame {
  p: number
  yaw: number
  pitch: number
  /** Camera: pose a blended into pose b by w (target linear, half height geometric). */
  a: Pose
  b: Pose
  w: number
  /** Screen-space jolt after the slam (fraction of the half height). */
  shake: number
  /** Per storey (0–4) and the earth (5): offset xyz, and presence (earth). */
  storey: Array<{ x: number; y: number; z: number; w: number }>
  /** Explode amount 0 → 1 (tags). */
  explode: number
  /** Index hand-off: the sheet's grid, the cell frames, the footprints. */
  grid: number
  frames: number
  footprints: number
  /** Arches: grid → line (zip), out of the ground (rise: 1 − sink). */
  zip: number
  rise: number
  /** Plan cut (world y): the building exists below it. */
  planCut: number
  /** A–A: section plane (world x; open left of it), its line, the dashed outline. */
  cut: number
  cutLine: number
  outline: number
  /** Overlay channels: route, datums per storey, dimensions per storey, ground line. */
  route: number
  datums: number[]
  dims: number[]
  site: number
  /** Night 0 → 1. */
  dusk: number
  /** Portal: infill drops (0 → 1), glow. */
  open: number
  glow: number
  /** Descent stop (−1 outside), its local progress, the storey framed. */
  stop: number
  stopT: number
  /** HUD. */
  op: string
}

const box = (): Box => ({ x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0 })

export function createFrame(): AboutFrame {
  return {
    p: 0,
    yaw: 0,
    pitch: Math.PI / 2,
    a: { box: box(), plan: true, m: M_SECTION_LAND },
    b: { box: box(), plan: false, m: M_SECTION_LAND },
    w: 0,
    shake: 0,
    storey: Array.from({ length: 6 }, () => ({ x: 0, y: 0, z: 0, w: 1 })),
    explode: 0,
    grid: 1,
    frames: 1,
    footprints: 1,
    zip: 0,
    rise: 0,
    planCut: CLIMB_FROM,
    cut: CUT_CLOSED,
    cutLine: 0,
    outline: 0,
    route: 0,
    datums: [0, 0, 0, 0, 0],
    dims: [0, 0, 0, 0, 0],
    site: 0,
    dusk: 0,
    open: 0,
    glow: 0,
    stop: -1,
    stopT: 0,
    op: 'Plan',
  }
}

function copyBox(src: Box, out: Box): Box {
  out.x0 = src.x0
  out.x1 = src.x1
  out.y0 = src.y0
  out.y1 = src.y1
  out.z0 = src.z0
  out.z1 = src.z1
  return out
}

/** The whole section with its datums. */
function sectionBox(out: Box): Box {
  copyBox(SECTION_BOX, out)
  out.x0 = -MARKS_X
  return out
}

/** Tour framing: the storeys are long and low, so the camera crops them to a central run. */
const STOP_X = [
  [-16, 18],
  [-19, 19],
  [-13.5, 13.5],
  [-19.5, 19.5],
  [-15, 15],
]

/** A storey, with a margin, cropped to its central run (the shaft is framed whole). */
function stopBox(i: number, out: Box): Box {
  copyBox(storeyBox(i), out)
  out.x0 = STOP_X[i][0]
  out.x1 = STOP_X[i][1]
  const padY = i === 2 ? 0.8 : 0.9
  out.y0 -= padY
  out.y1 += padY
  out.z0 = -FRONT
  out.z1 = FRONT
  if (i === 4) out.y0 -= 2.2 // the pile caps
  return out
}

function portalBox(out: Box): Box {
  const y = worldY(STOREYS[4].floor)
  out.x0 = PORTAL.x - 6.5
  out.x1 = PORTAL.x + 6.5
  out.y0 = y - 0.6
  out.y1 = y + PORTAL.spring + PORTAL.a + 1.6
  out.z0 = -FRONT
  out.z1 = -FRONT + 1
  return out
}

/** Union of the storeys at their offsets (the exploded view), with the earth if present. */
function explodedBox(f: AboutFrame, out: Box): Box {
  out.x0 = out.y0 = out.z0 = Infinity
  out.x1 = out.y1 = out.z1 = -Infinity
  for (let i = 0; i < 5; i++) {
    const b = storeyBox(i)
    const o = f.storey[i]
    out.x0 = Math.min(out.x0, b.x0 + o.x)
    out.x1 = Math.max(out.x1, b.x1 + o.x)
    out.y0 = Math.min(out.y0, b.y0 + o.y)
    out.y1 = Math.max(out.y1, b.y1 + o.y)
    out.z0 = Math.min(out.z0, b.z0 + o.z)
    out.z1 = Math.max(out.z1, b.z1 + o.z)
  }
  // The earth's share of the frame shrinks as it falls away.
  const e = f.storey[5].w
  const s = sectionBox(tmp)
  out.x0 = Math.min(out.x0, s.x0 * e + out.x0 * (1 - e))
  out.x1 = Math.max(out.x1, s.x1 * e + out.x1 * (1 - e))
  out.y0 = Math.min(out.y0, s.y0 * e + out.y0 * (1 - e))
  return out
}
const tmp = box()

function stopPose(i: number, portrait: boolean, out: Pose): Pose {
  stopBox(i, out.box)
  out.plan = false
  out.m = i === 4 ? (portrait ? M_FOUND_PORT : M_FOUND_LAND) : portrait ? M_STOP_PORT : M_STOP_LAND
  return out
}

function sectionPose(portrait: boolean, out: Pose): Pose {
  sectionBox(out.box)
  // Portrait: the building itself, a little earth either side (the datums sit off-screen).
  if (portrait) {
    out.box.x0 = -27
    out.box.x1 = 27
  }
  out.plan = false
  out.m = portrait ? M_SECTION_PORT : M_SECTION_LAND
  return out
}

/**
 * Full frame at pin progress p (p ≤ 0: the release, the Index's plan pose). `portrait`
 * picks the margins. Writes into `f`.
 */
export function frameAt(p: number, portrait: boolean, f: AboutFrame): AboutFrame {
  f.p = p
  f.op = p <= 0 ? 'Plan' : beatAt(p).op

  // ── Hand-off and pull-out ──
  f.grid = 1 - ease(sub(B.pull, 0.08, 0.34), p)
  f.frames = 1 - ease(PULL.frames, p)
  f.footprints = 1 - ease(sub(B.pull, 0.34, 0.56), p)
  f.zip = ease(PULL.zip, p)
  f.rise = ease(PULL.rise, p)
  const climb = ease(PULL.climb, p)
  f.planCut = p >= B.pull[1] ? 1e4 : CLIMB_FROM + (CLIMB_TO - CLIMB_FROM) * climb
  for (let i = 0; i < 5; i++) {
    const st = STOREYS[i]
    const y = worldY(st.floor)
    f.datums[i] = clamp01((f.planCut - y) / 3)
    f.dims[i] = clamp01((f.planCut - worldY(st.top)) / 2)
  }
  f.site = clamp01((f.planCut - DATUM_Y) / 2)

  // ── Slice ──
  const sweep = ease(SLICE.sweep, p)
  f.cut = p < B.slice[0] ? CUT_CLOSED : CUT_CLOSED + (CUT_OPEN - CUT_CLOSED) * sweep
  // Draw 0 → 1, fade 1.1 → 1.3 (stroke fade windows in building.ts).
  f.cutLine = p < B.slice[0] ? 0 : lin(SLICE.line, p) + 0.3 * lin(sub(B.slice, 0.86, 1), p)
  f.outline = p < B.slice[0] ? 0 : lin(SLICE.line, p) + 0.3 * lin(SLICE.outline, p)

  // ── Explode ──
  const apart = ease(EXPLODE.apart, p)
  const slam = lin(EXPLODE.slam, p)
  const together = slam * slam * slam
  const ex = apart * (1 - together)
  f.explode = ex
  for (let i = 0; i < 5; i++) {
    const o = f.storey[i]
    o.x = 0
    o.y = ex * (2 - i) * 7.5
    o.z = ex * (i % 2 === 0 ? 1.2 : -1.2)
    o.w = 1
  }
  const earth = f.storey[5]
  const gone = ease(sub(B.explode, 0.02, 0.3), p) * (1 - ease(sub(B.explode, 0.8, 1), p))
  earth.x = 0
  earth.y = -gone * 6
  earth.z = -gone * 10
  earth.w = 1 - gone
  f.shake = p > SLAM_AT && p < SLAM_AT + 0.01 ? Math.sin(((p - SLAM_AT) / 0.01) * Math.PI * 4) * (1 - (p - SLAM_AT) / 0.01) * 0.012 : 0

  // ── Route ──
  f.route = p < B.route[0] ? 0 : lin(ROUTE.draw, p) + 0.3 * lin(sub(PORTAL_BEAT.open, 0, 0.5), p)

  // ── Night, portal ──
  f.dusk = duskAt(p)
  f.open = ease(PORTAL_BEAT.open, p)
  f.glow = smooth(0.08, 0.6, f.open)

  // ── Camera ──
  const s = stopAt(p)
  f.stop = s.i
  f.stopT = s.t
  let yaw: number
  let pitch: number
  f.shake = f.shake || 0
  if (p < B.slice[0]) {
    // Plan → section, pulled back from the archive to the whole building.
    const t = ease(PULL.tilt, p)
    yaw = SEC.yaw * t
    pitch = Math.PI / 2 + (SEC.pitch - Math.PI / 2) * t
    f.a.plan = true
    f.a.m = portrait ? M_SECTION_PORT : M_SECTION_LAND
    sectionPose(portrait, f.b)
    // The pull is slower than the tilt at first ("powers of ten"), then catches up.
    f.w = ease(PULL.back, p)
  } else if (p < B.route[0]) {
    // Section, then the exploded axonometric and back.
    const turn = ease(EXPLODE.turn, p) * (1 - ease(EXPLODE.back, p))
    yaw = SEC.yaw + (ISO.yaw - SEC.yaw) * turn
    pitch = SEC.pitch + (ISO.pitch - SEC.pitch) * turn
    sectionPose(portrait, f.a)
    sectionPose(portrait, f.b)
    if (p >= B.explode[0]) explodedBox(f, f.b.box)
    f.w = p >= B.explode[0] ? 1 : 0
  } else if (s.i < 0 && p < B.tour[0]) {
    // Route and the overview hold.
    yaw = SEC.yaw
    pitch = SEC.pitch
    sectionPose(portrait, f.a)
    sectionPose(portrait, f.b)
    f.w = 0
  } else if (s.i >= 0) {
    // Descent: from the overview (or the last storey) to this storey, with a slow drift.
    const k = ease([0, 0.32], s.t)
    const from = s.i === 0 ? SEC : TOUR[s.i - 1]
    const to = TOUR[s.i]
    yaw = from.yaw + (to.yaw - from.yaw) * k + (s.t - 0.5) * 0.05
    pitch = from.pitch + (to.pitch - from.pitch) * k
    if (s.i === 0) sectionPose(portrait, f.a)
    else stopPose(s.i - 1, portrait, f.a)
    stopPose(s.i, portrait, f.b)
    f.w = k
  } else {
    // Portal: in on the foundation portal.
    const k = ease(PORTAL_BEAT.settle, p)
    const from = TOUR[4]
    yaw = from.yaw + (PORTAL_POSE.yaw - from.yaw) * k
    pitch = from.pitch + (PORTAL_POSE.pitch - from.pitch) * k
    stopPose(4, portrait, f.a)
    portalBox(f.b.box)
    f.b.plan = false
    f.b.m = portrait ? M_FOUND_PORT : M_FOUND_LAND
    f.w = k
  }
  f.yaw = yaw
  f.pitch = pitch
  return f
}

/** The storey the camera is about (HUD, rail): the archive in plan, the stop, else −1. */
export function storeyAt(p: number): number {
  if (p < PULL.tilt[0]) return 3
  const s = stopAt(p)
  if (s.i >= 0) return s.i
  return p >= B.portal[0] ? 4 : -1
}

/** Progress at the start of stop i's reading window (rail links, fly-back targets). */
export function stopAtProgress(i: number): number {
  return B.tour[0] + STOP * (i + 0.5)
}

export { CLIMB_FROM, CLIMB_TO }
