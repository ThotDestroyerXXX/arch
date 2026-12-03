/**
 * Where every arch stands, and where the camera looks, at any point of the Index pin.
 * Pure: the WebGL layer calls it each frame, the validation script calls it to predict
 * what should be on screen. Units: modules at fit scale, metres at true scale.
 */
import { ARCHES, COUNT } from './content'
import { B, DROP, FOLD, GATHER, RISE, SCALE, TILE, buildOf, clamp01, ease, lin, smooth } from './schedule'
import { EXTENT, PROFILES } from '../gl/index/profiles'

/** Grid pitch (x across a row, z between rows) and the plan frame around each cell. */
export const PX = 2.3
export const PZ = 2.6
/** Work's plan panels are 11 m squares at 12 m: the same proportion here. */
export const FRAME = (PX * 11) / 12
/** Work metres → Index modules at the hand-off (12 m panel pitch ↔ PX). */
export const WORK_K = PX / 12
/** Elevation plate rows (catalogue Elev view): vertical pitch. */
export const EY = EXTENT.y + 0.55
/** Strip gap at fit scale (modules) and at true scale (metres). */
const GAP_FIT = 0.2
const GAP_TRUE = 4
/** The four Work studies, in the order of Work's 2 × 2 sheet (TL, TR, BL, BR). */
export const STARRED = [0, 6, 12, 18]

/** Usable part of the screen for the sheet (fractions): HUD on top, copy and controls below. */
export const MARGIN_LAND = { l: 0.05, r: 0.05, t: 0.13, b: 0.2 }
export const MARGIN_PORT = { l: 0.05, r: 0.05, t: 0.13, b: 0.27 }
/** In the catalogue hold the controls take the bottom (two rows; four on phones). */
export const MARGIN_LAND_HOLD = { l: 0.05, r: 0.05, t: 0.13, b: 0.24 }
export const MARGIN_PORT_HOLD = { l: 0.05, r: 0.05, t: 0.13, b: 0.34 }
/** Dialog: the model keeps the part of the screen the panel leaves. */
export const MARGIN_DIALOG_LAND = { l: 0.04, r: 0.4, t: 0.12, b: 0.1 }
export const MARGIN_DIALOG_PORT = { l: 0.06, r: 0.06, t: 0.08, b: 0.62 }
export const ISO_PITCH = Math.atan(1 / Math.SQRT2) // 35.26°
export const ISO_YAW = Math.PI / 4

export interface Cat {
  slot: number[]
  from: number[]
  fly: number[]
  sink: number[]
  count: number
  plan: number
  elev: number
  scale: number
}

export interface Placement {
  /** World position of the arch's origin (ground, centre of the span) and its scale. */
  x: number
  y: number
  z: number
  s: number
}

export interface TypeFrame {
  to: Placement
  from: Placement
  /** Reshuffle phase 0 → 1. */
  fly: number
  build: number
  sink: number
  /** Plan drawing (frame + footprint) 0 → 1. */
  plan: number
  /** Dimension lines 0 → 1. */
  dims: number
  /** Drawn at all (frames, labels, hit target). */
  shown: boolean
}

export interface CameraFrame {
  yaw: number
  pitch: number
  /** Fit: world-space box to frame. */
  box: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }
  /** 0 → 1 weight of the hand-off pose (Work's plan, pixel for pixel). */
  handoff: number
  /** Truck: 0 → 1 weight of the close window, and its centre x. */
  truck: number
  truckX: number
  truckH: number
}

export interface IndexFrame {
  types: TypeFrame[]
  cam: CameraFrame
  /** Same-scale amount 0 → 1 (HUD). */
  trueness: number
  /** Catalogue weight 0 → 1 (the hold). */
  catalogue: number
  /** The sheet is read on the ground (plan / axo grid), 0 → 1. */
  groundness: number
}

const blank = (): Placement => ({ x: 0, y: 0, z: 0, s: 1 })

export function createFrame(): IndexFrame {
  return {
    types: Array.from({ length: COUNT }, () => ({
      to: blank(),
      from: blank(),
      fly: 1,
      build: 0,
      sink: 0,
      plan: 0,
      dims: 0,
      shown: false,
    })),
    cam: { yaw: 0, pitch: Math.PI / 2, box: { x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0 }, handoff: 0, truck: 0, truckX: 0, truckH: 1 },
    trueness: 0,
    catalogue: 0,
    groundness: 1,
  }
}

// ── Layouts (slot space → world) ──

export function gridDims(portrait: boolean): { cols: number; rows: number } {
  return portrait ? { cols: 4, rows: 6 } : { cols: 6, rows: 4 }
}

/** Grid cell of a slot. Portrait sheets run families down the columns. */
export function cellOf(slot: number, portrait: boolean): { col: number; row: number } {
  return portrait ? { col: Math.floor(slot / 6), row: slot % 6 } : { col: slot % 6, row: Math.floor(slot / 6) }
}

function grid(slot: number, portrait: boolean, out: Placement): Placement {
  const { cols, rows } = gridDims(portrait)
  const { col, row } = cellOf(slot, portrait)
  out.x = (col - (cols - 1) / 2) * PX
  out.y = 0
  out.z = (row - (rows - 1) / 2) * PZ
  out.s = 1
  return out
}

/** Elevation plate: one ground line per grid row, stacked on the picture plane. */
function plate(slot: number, portrait: boolean, out: Placement): Placement {
  const { cols, rows } = gridDims(portrait)
  const { col, row } = cellOf(slot, portrait)
  out.x = (col - (cols - 1) / 2) * (EXTENT.x * 2 + GAP_FIT)
  out.y = (rows - 1 - row) * EY
  out.z = 0
  out.s = 1
  return out
}

/** Hand-off: the four studies on Work's 2 × 2 sheet. */
function handoff(i: number, out: Placement): Placement {
  const k = STARRED.indexOf(i)
  out.x = (k % 2 === 0 ? -0.5 : 0.5) * PX
  out.y = 0
  out.z = (k < 2 ? -0.5 : 0.5) * PX
  out.s = 1
  return out
}

const order: number[] = []
const scaleOf: number[] = new Array(COUNT).fill(1)
const stripX: number[] = new Array(COUNT).fill(0)

/**
 * One ground line, visible types in slot order. t: 0 fit (one module each) → 1 true
 * size (metres), interpolated in log space so the growth reads as a steady zoom.
 */
function layoutStrip(cat: Cat, t: number): { x0: number; x1: number } {
  order.length = 0
  for (let i = 0; i < COUNT; i++) if (cat.slot[i] >= 0) order.push(i)
  order.sort((a, b) => cat.slot[a] - cat.slot[b])
  const gap = GAP_FIT * Math.pow(GAP_TRUE / GAP_FIT, t)
  let x = 0
  for (let n = 0; n < order.length; n++) {
    const i = order[n]
    const s = Math.pow(ARCHES[i].span, t)
    scaleOf[i] = s
    const b = PROFILES[i].bounds
    x += -b.x0 * s
    stripX[i] = x
    x += b.x1 * s + gap
  }
  const total = x - gap
  for (const i of order) stripX[i] -= total / 2
  // Filtered-out types keep their last position (they're under the ground).
  return { x0: -total / 2, x1: total / 2 }
}

function lerpP(a: Placement, b: Placement, t: number, out: Placement): Placement {
  out.x = a.x + (b.x - a.x) * t
  out.y = a.y + (b.y - a.y) * t
  out.z = a.z + (b.z - a.z) * t
  out.s = a.s * Math.pow(b.s / a.s, t)
  return out
}

const A = blank()
const Bp = blank()
const C = blank()

/** Placement of type i in slot `slot` for the current beat (no reshuffle). */
function place(i: number, slot: number, p: number, cat: Cat, portrait: boolean, f: IndexFrame, out: Placement): Placement {
  grid(slot, portrait, A)
  if (p < B.tile[1]) {
    // Tile: the four studies slide out of Work's 2 × 2 sheet to their cells.
    if (STARRED.includes(i)) {
      // The pair that moves furthest goes second, so the four never cross: landscape,
      // the right column waits for the left; portrait, the bottom row for the top.
      const k = STARRED.indexOf(i)
      const late = portrait ? k >= 2 : k % 2 === 1
      const t = lin(TILE.slide, p)
      const e = late ? smooth(0.42, 1, t) : smooth(0.12, 0.7, t)
      return lerpP(handoff(i, Bp), A, e, out)
    }
    return Object.assign(out, A)
  }
  if (p < B.drop[0]) return Object.assign(out, A)
  // Strip: x from the strip layout at the current trueness.
  Bp.x = stripX[i]
  Bp.y = 0
  Bp.z = 0
  Bp.s = scaleOf[i]
  if (p < B.gather[0]) return lerpP(A, Bp, ease(DROP.zip, p), out)
  if (p < B.hold[0] - 0.006 || p > B.hold[1] + 0.004) {
    if (p < B.fold[0]) return lerpP(Bp, A, ease(GATHER.fold, p), out)
    return Object.assign(out, A)
  }
  // Hold: the catalogue drives it (elevation plate rows, same-scale strip).
  if (cat.elev > 0) lerpP(A, plate(slot, portrait, C), cat.elev, A)
  if (f.trueness > 0) lerpP(A, Bp, cat.scale, A)
  return Object.assign(out, A)
}

/**
 * Full frame at progress p. `portrait` picks the 4 × 6 sheet. Writes into `f`.
 */
export function frameAt(p: number, cat: Cat, portrait: boolean, f: IndexFrame): IndexFrame {
  const { cols, rows } = gridDims(portrait)

  // Catalogue weight: fully on inside the hold, off in the scripted beats.
  const catW = smooth(B.gather[1] - 0.012, B.gather[1], p) * (1 - smooth(B.fold[0], B.fold[0] + 0.012, p))
  f.catalogue = catW

  // Trueness of the strip: scripted grow (scale beat), shrink (gather), or the catalogue.
  let t = 0
  if (p >= B.scale[0] && p < B.gather[0]) t = ease(SCALE.grow, p)
  else if (p >= B.gather[0] && p < B.hold[0]) t = 1 - ease(GATHER.shrink, p)
  t = Math.max(t, cat.scale * catW)
  f.trueness = t
  const strip = layoutStrip(cat, t)

  // Groundness: the sheet is read on the ground (plan / axo grid) rather than on the
  // picture plane (elevation strip, plate rows) or at true scale.
  let groundness = 1
  if (p >= B.drop[0] && p < B.gather[0]) groundness = 1 - ease(DROP.turn, p)
  else if (p >= B.gather[0]) groundness = p < B.hold[0] ? ease(GATHER.tilt, p) : 1
  groundness *= (1 - catW * cat.elev) * (1 - t)
  f.groundness = groundness

  for (let i = 0; i < COUNT; i++) {
    const ty = f.types[i]
    const slot = cat.slot[i]
    const visible = slot >= 0
    const s = visible ? slot : cat.from[i] >= 0 ? cat.from[i] : i
    place(i, s, p, cat, portrait, f, ty.to)
    const fs = cat.fly[i] < 1 && cat.from[i] >= 0 ? cat.from[i] : s
    if (fs !== s) place(i, fs, p, cat, portrait, f, ty.from)
    else Object.assign(ty.from, ty.to)
    ty.fly = fs !== s ? cat.fly[i] : 1

    // Build wave across the sheet (diagonal), then everything stays built until the fold.
    const { col, row } = cellOf(s, portrait)
    const diag = (col + row) / (cols + rows - 2)
    ty.build = p < B.rise[0] ? 0 : buildOf(p, diag)
    // Fold: sink back into the footprints along the same diagonal, last built first.
    const fold = clamp01((lin(FOLD.sink, p) - (1 - diag) * 0.5) / 0.5)
    ty.sink = Math.max(cat.sink[i], fold * fold * (3 - 2 * fold))

    // Plan drawing: the studies come with the hand-off; the rest tile outward.
    const starred = STARRED.includes(i)
    const spread = portrait ? row / (rows - 1) : col / (cols - 1)
    const appear = starred ? 1 : clamp01((lin(TILE.cells, p) - spread * 0.65) / 0.35)
    ty.plan = appear * groundness * (1 - cat.sink[i])
    // Dimension lines: the elevation strip (until it grows), the catalogue's plate rows.
    const stripDims = p >= B.drop[0] && p < B.gather[0] ? ease(DROP.dims, p) * (1 - ease([SCALE.grow[0], SCALE.grow[0] + 0.03], p)) : 0
    // (Not at true scale: dimension offsets would grow with the arch.)
    ty.dims = Math.min(1, stripDims + catW * cat.elev * (1 - cat.scale)) * (1 - cat.sink[i])
    ty.shown = visible || cat.sink[i] < 1
  }

  // ── Camera ──
  const cam = f.cam
  const tilt = ease(RISE.tilt, p)
  let pitch = Math.PI / 2 + (ISO_PITCH - Math.PI / 2) * tilt
  let yaw = ISO_YAW * tilt
  if (p >= B.drop[0]) {
    const turn = ease(DROP.turn, p)
    pitch = ISO_PITCH * (1 - turn)
    yaw = ISO_YAW * (1 - turn)
  }
  if (p >= B.gather[0]) {
    const g = ease(GATHER.tilt, p)
    pitch = ISO_PITCH * g
    yaw = ISO_YAW * g
  }
  if (p >= B.fold[0]) {
    const g = ease(FOLD.turn, p)
    pitch = ISO_PITCH + (Math.PI / 2 - ISO_PITCH) * g
    yaw = ISO_YAW * (1 - g)
  }
  // Catalogue view: plan / elevation blends over the axo default.
  if (catW > 0) {
    const wp = cat.plan * catW
    const we = cat.elev * catW
    pitch = pitch + (Math.PI / 2 - pitch) * wp
    pitch = pitch * (1 - we)
    yaw = yaw * (1 - wp) * (1 - we)
  }
  cam.pitch = pitch
  cam.yaw = yaw

  // Box: every shown type's extent at its placement. On the ground the plan frame bounds
  // the cell; on the picture plane, the elevation. Grid cells use the tallest arch so the
  // camera doesn't re-fit while they build or after a sort.
  const box = cam.box
  box.x0 = box.z0 = box.y0 = Infinity
  box.x1 = box.z1 = box.y1 = -Infinity
  for (let i = 0; i < COUNT; i++) {
    if (cat.slot[i] < 0) continue
    const pl = f.types[i].to
    const b = PROFILES[i].bounds
    const hx = Math.max(b.x1, -b.x0) * pl.s
    const fx = Math.max(hx, (FRAME / 2) * groundness)
    const fz = Math.max((PROFILES[i].depth / 2 + 0.06) * pl.s, (FRAME / 2) * groundness)
    box.x0 = Math.min(box.x0, pl.x - fx)
    box.x1 = Math.max(box.x1, pl.x + fx)
    box.z0 = Math.min(box.z0, pl.z - fz)
    box.z1 = Math.max(box.z1, pl.z + fz)
    box.y0 = Math.min(box.y0, pl.y)
    box.y1 = Math.max(box.y1, pl.y + (b.y1 + (EXTENT.y - b.y1) * groundness) * pl.s)
  }
  if (!Number.isFinite(box.x0)) Object.assign(box, { x0: -1, x1: 1, y0: 0, y1: 1, z0: -1, z1: 1 })

  // Hand-off pose (Work's plan), released ahead of the slide so the camera has pulled
  // back before the studies reach the edge cells.
  cam.handoff = p < B.tile[1] ? 1 - smooth(0, 0.6, lin(TILE.slide, p)) : 0

  // Truck: in close along the strip and out again.
  const tr = p >= B.scale[0] && p < B.scale[1] ? lin(SCALE.truck, p) : 0
  cam.truck = tr > 0 && tr < 1 ? Math.sin(Math.PI * tr) ** 0.6 : 0
  cam.truckX = strip.x0 + (strip.x1 - strip.x0) * smooth(0.12, 0.88, tr)
  cam.truckH = EXTENT.y * 1.25
  return f
}

