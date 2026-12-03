/**
 * The descent's camera: keyframes over pin progress (position, look-at target, field of
 * view), with three effects layered on top: the stepped elevator drop, the barrel roll of
 * the inversion and the shake of the slam. Pure numbers — the layer applies them.
 */
import { EYE, SLAM_IMPACT, W, floorY } from '../../work/schedule'
import { PLAN } from './studies'

type V3 = [number, number, number]
type Ease = 'io' | 'in' | 'out' | 'lin' | 'steps'

interface Key {
  p: number
  pos: V3
  look: V3
  fov: number
  /** Easing of the segment arriving at this key. */
  ease: Ease
  /** Plan keys: the height comes from the aspect (see poseAt). */
  plan?: number
}

const [Y1, Y2, Y3, Y4] = [floorY(0), floorY(1), floorY(2), floorY(3)]
const PLAN_C: V3 = [PLAN.centre[0], Y4, PLAN.centre[1]]
/** Height factor of the final plan key (p = 1). */
export const PLAN_END = 1.04

const KEYS: Key[] = [
  // Above the page, looking straight down at the iris.
  { p: 0, pos: [0, 16, 0], look: [0, 0, 0], fov: 50, ease: 'lin' },
  { p: W.Iris[1], pos: [0, 12.5, 0], look: [0, 0, 0], fov: 52, ease: 'io' },
  // Fall down the shaft, pitching up to the aqueduct.
  { p: W.Fall[0] + 0.019, pos: [0, Y1 + 8, 0.3], look: [0.5, Y1 + 0.5, -6], fov: 66, ease: 'in' },
  { p: W.Fall[1] + 0.004, pos: [-0.6, Y1 + EYE, 3.4], look: [5.5, Y1 + 3.4, -12], fov: 54, ease: 'out' },
  // Stamp: lateral dolly along the arcade.
  { p: W.Stamp[1], pos: [-3.2, Y1 + EYE, 3.6], look: [6.5, Y1 + 3.3, -13], fov: 52, ease: 'io' },
  { p: W.Lens[1], pos: [-3.6, Y1 + EYE, 3.9], look: [6.5, Y1 + 3.3, -13], fov: 52, ease: 'lin' },
  // Crack: look down at the paving under your feet.
  { p: W.Crack[1], pos: [0, Y1 + 3.6, 1.4], look: [0, Y1, -2.2], fov: 58, ease: 'io' },
  // Shatter: fall with the stones.
  { p: W.Shatter[1], pos: [0, Y2 + 6.5, 0.8], look: [0, Y2 + 2.5, -7], fov: 66, ease: 'in' },
  { p: W['Re-stack'][1], pos: [0, Y2 + EYE, 2.4], look: [0, Y2 + 4.6, -14], fov: 56, ease: 'out' },
  // Spring + vault: walk in and tilt up into the ribs.
  { p: W.Vault[1], pos: [0, Y2 + EYE, -0.4], look: [0, Y2 + 9.5, -13], fov: 60, ease: 'io' },
  { p: W.Explode[1], pos: [0, Y2 + EYE, -1.4], look: [0, Y2 + 9.8, -15], fov: 60, ease: 'lin' },
  // Net: look down; drop onto it as it sags.
  { p: W.Net[1], pos: [0, Y2 + 5, 0.6], look: [0, Y2, -0.4], fov: 58, ease: 'io' },
  { p: W.Sag[1], pos: [0, Y2 - 1.4, 0.4], look: [0, Y2 - 5, -0.6], fov: 62, ease: 'in' },
  // Invert: barrel roll down to the shell; land on the floor beyond the pit.
  { p: W.Invert[1], pos: [3.2, Y3 + EYE, -5.6], look: [0, Y3 + 2.5, -16], fov: 56, ease: 'io' },
  // Three-quarter view: the four corners touch down.
  { p: W.Breathe[1], pos: [7.2, Y3 + 2.5, -5.0], look: [-0.6, Y3 + 1.8, -16], fov: 54, ease: 'io' },
  { p: W.Spin[1], pos: [7.7, Y3 + 2.6, -5.3], look: [-0.6, Y3 + 1.8, -16], fov: 54, ease: 'lin' },
  // Step to the pit's edge, then the stepped drop to floor 4.
  { p: W.Drop[0] + 0.012, pos: [0, Y3 + EYE + 0.4, 3.2], look: [0, Y3 + 0.8, -4], fov: 56, ease: 'io' },
  { p: W.Drop[1], pos: [0, Y4 + 2.3, 3.2], look: [0, Y4 + 2.6, -10], fov: 54, ease: 'steps' },
  // Slam → formwork → pour → cut: hold the gate.
  { p: W.Cut[1], pos: [0, Y4 + 2.3, 3.4], look: [0, Y4 + 2.7, -10], fov: 52, ease: 'lin' },
  { p: W.Rebar[1], pos: [-1.6, Y4 + 2.1, 3], look: [0, Y4 + 2.9, -10], fov: 52, ease: 'io' },
  // Rise and look straight down at the plan sheet (height set from the aspect).
  { p: W.Rise[1] + 0.012, pos: [PLAN_C[0], Y4, PLAN_C[2] + 0.001], look: PLAN_C, fov: 30, ease: 'io', plan: 1 },
  { p: 1, pos: [PLAN_C[0], Y4, PLAN_C[2] + 0.001], look: PLAN_C, fov: 30, ease: 'lin', plan: PLAN_END },
]

function easeOf(e: Ease, t: number): number {
  switch (e) {
    case 'in':
      return t * t * t
    case 'out':
      return 1 - (1 - t) ** 3
    case 'io':
      return t * t * (3 - 2 * t)
    case 'steps': {
      // Six jolts: hold, then drop fast to the next stop.
      const n = 6
      const i = Math.floor(t * n)
      const f = t * n - i
      const drop = f < 0.62 ? 0 : (f - 0.62) / 0.38
      return Math.min(1, (i + drop * drop) / n)
    }
    default:
      return t
  }
}

/**
 * Half the visible height (m, at the floor) of the plan sheet at the end of the pin, for
 * this aspect: landscape keeps it right of the copy, portrait above it. The Index sheet
 * starts from exactly this frame.
 */
export function planHalf(aspect: number): number {
  const half = PLAN.extent + 1.2
  return aspect >= 1 ? Math.max(half, half / (aspect * 0.6)) : Math.max(half / aspect, half * 1.15)
}

export interface Pose {
  pos: V3
  look: V3
  fov: number
  roll: number
}

function lerp3(a: V3, b: V3, t: number, out: V3): V3 {
  out[0] = a[0] + (b[0] - a[0]) * t
  out[1] = a[1] + (b[1] - a[1]) * t
  out[2] = a[2] + (b[2] - a[2]) * t
  return out
}

/** Deterministic shake: decays after the slam; phase from progress, so scrubbing shakes. */
function shake(p: number): number {
  const d = p - SLAM_IMPACT
  if (d < 0 || d > 0.02) return 0
  return Math.exp(-d * 260)
}

/**
 * Camera pose at progress p. `planHeight` replaces the sheet's camera height so the plan
 * fits any aspect.
 */
export function poseAt(p: number, out: Pose, planHeight: number): Pose {
  let i = 0
  while (i < KEYS.length - 2 && p > KEYS[i + 1].p) i++
  const a = KEYS[i]
  const b = KEYS[i + 1]
  const t = Math.min(Math.max((p - a.p) / (b.p - a.p), 0), 1)
  const e = easeOf(b.ease, t)
  lerp3(a.pos, b.pos, e, out.pos)
  lerp3(a.look, b.look, e, out.look)
  out.fov = a.fov + (b.fov - a.fov) * e
  // Plan keys sit at a height that fits the sheet to the viewport.
  const ya = a.plan ? Y4 + planHeight * a.plan : a.pos[1]
  const yb = b.plan ? Y4 + planHeight * b.plan : b.pos[1]
  out.pos[1] = ya + (yb - ya) * e

  // Invert: one full barrel roll while the net turns into the shell.
  const roll = Math.min(Math.max((p - W.Invert[0]) / (W.Invert[1] - W.Invert[0] - 0.006), 0), 1)
  out.roll = 2 * Math.PI * (roll * roll * (3 - 2 * roll))

  // Slam: the camera takes the hit.
  const s = shake(p)
  if (s > 0) {
    const ph = (p - SLAM_IMPACT) * 2400
    out.pos[1] += Math.sin(ph) * 0.28 * s
    out.pos[0] += Math.sin(ph * 1.7 + 1.3) * 0.12 * s
    out.look[1] += Math.sin(ph * 0.9 + 0.4) * 0.4 * s
    out.roll += Math.sin(ph * 1.3) * 0.035 * s
  }
  return out
}
