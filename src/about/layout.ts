/**
 * Section A–A: ARCH drawn as one building, five storeys deep. Pure data shared by the
 * WebGL layer (src/gl/about), the DOM (levels, cards) and the validation script.
 *
 * Units are metres; one metre is one Index module, so the archive's arches stand at the
 * Index's own scale. Levels are relative to ▽ ±0.00, the corridor floor at ground level;
 * world y = level + DATUM_Y puts the archive floor on the Index's sheet (y = 0), which is
 * where the hand-off happens. The section is cut at z = FRONT, seen from +z.
 */

/** World y of ▽ ±0.00. */
export const DATUM_Y = 28
export const SLAB = 0.4
export const WALL = 0.45
/** Inner half width of the full-width storeys, and of the shaft. */
export const HALF_W = 24
export const SHAFT_HALF_W = 12
/** Building depth: z ∈ [−FRONT, FRONT]; the section plane is the front face. */
export const DEPTH = 10
export const FRONT = DEPTH / 2
/** Earth around the building, beyond its walls (each side) and below the piles. */
export const EARTH_X = 34
export const PILE_TIP = -40

export interface Storey {
  code: string
  name: string
  /** Level of the finished floor and of the ceiling (underside of the slab above). */
  floor: number
  top: number
  halfW: number
  /** L03 only: the four floors of the shaft, top (ST-01) to bottom (ST-04). */
  floors?: number[]
}

const H = { corridor: 5.2, office: 4.8, floor: 4.4, archive: 3.2, foundations: 4.8 }

function build(): Storey[] {
  const out: Storey[] = []
  // L01 sits on ±0.00; every storey below hangs one slab under the floor above.
  let floor = 0
  out.push({ code: 'L01', name: 'Corridor', floor, top: floor + H.corridor, halfW: HALF_W })
  let top = floor - SLAB
  floor = top - H.office
  out.push({ code: 'L02', name: 'Drawing office', floor, top, halfW: HALF_W })
  const floors: number[] = []
  let shaftTop = floor - SLAB
  top = shaftTop
  for (let i = 0; i < 4; i++) {
    floor = top - H.floor
    floors.push(floor)
    top = floor - SLAB
  }
  out.push({ code: 'L03', name: 'Shaft', floor, top: shaftTop, halfW: SHAFT_HALF_W, floors })
  shaftTop = floor - SLAB
  floor = shaftTop - H.archive
  out.push({ code: 'L04', name: 'Archive', floor, top: shaftTop, halfW: HALF_W })
  top = floor - SLAB
  floor = top - H.foundations
  out.push({ code: 'L05', name: 'Foundations', floor, top, halfW: HALF_W })
  return out
}

export const STOREYS: Storey[] = build()
export const COUNT = STOREYS.length

/** Roof level (top of the roof slab) and the base slab under the foundations. */
export const ROOF = STOREYS[0].top + SLAB
export const BASE = STOREYS[4].floor - 0.6

/** World y of a level. */
export const worldY = (level: number): number => level + DATUM_Y

/** "▽ ±0.00", "▽ −5.20". */
export function formatLevel(level: number): string {
  const v = Math.abs(level) < 0.005 ? 0 : level
  return `▽ ${v === 0 ? '±' : v < 0 ? '−' : '+'}${Math.abs(v).toFixed(2)}`
}

/** Level of each storey as the cards print it (L03 spans its four floors). */
export function storeyLevel(i: number): string {
  const s = STOREYS[i]
  if (s.floors) return `${formatLevel(s.floors[0])} → ${formatLevel(s.floors[3])}`
  return formatLevel(s.floor)
}

/** The whole section in world space (with the earth margin), for the overview camera. */
export const SECTION_BOX = {
  x0: -EARTH_X,
  x1: EARTH_X,
  y0: worldY(PILE_TIP) - 1,
  y1: worldY(ROOF) + 1.2,
  z0: -FRONT,
  z1: FRONT,
}

/** A storey's box in world space (inner faces, with its slabs). */
export function storeyBox(i: number): { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number } {
  const s = STOREYS[i]
  return {
    x0: -s.halfW - WALL,
    x1: s.halfW + WALL,
    y0: worldY(s.floor - SLAB),
    y1: worldY(s.top + (i === 0 ? SLAB : 0)),
    z0: -FRONT,
    z1: FRONT,
  }
}

/** Foundation portal: a semicircular-headed opening in the back wall of L05. */
export const PORTAL = {
  x: 0,
  /** Half span, springing height above the L05 floor, ring depth. */
  a: 1.7,
  spring: 2.2,
  ring: 0.55,
}
