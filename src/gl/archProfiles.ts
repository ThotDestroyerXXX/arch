/**
 * Constants shared by the CPU (HUD, fly-through targeting) and the portal shader.
 * Keep in sync with src/gl/shaders/portal.vert.glsl.
 */
export const TYPES = ['Roman', 'Gothic', 'Parabolic', 'Brutalist'] as const

export const CORRIDOR = {
  spacing: 2.4,
  /** Instance offset so portal 0 starts at LEAD_Z when travel = 0. */
  offset: 4,
  /** Portals recycle once they are this far behind the camera. */
  zFront: 1,
  leadZ: -3,
  frameDepth: 0.55,
  outerHalfWidth: 2.05,
  outerHeight: 4.55,
  morphStep: 0.3,
  axisY: 2.2,
  eyeY: 1.55,
  /** Every 10th portal (n ≡ 3) is signal orange. */
  highlightEvery: 10,
  highlightPhase: 3,
  /** Minimum fly-through length, in portal spacings. */
  minFlySpacings: 6,
  /** How far past the orange portal's front face the camera ends. */
  flyOvershoot: 0.25,
  /** Final glide length; the approach stops with the orange portal (flyPass − flyOvershoot) ahead. */
  flyPass: 1.85,
  bendK: 0.0032,
  bendKY: 0.0018,
} as const

/**
 * The four openings, in arch-plane units (floor at y = 0). Single source of truth:
 * injected into portal.vert.glsl as defines and used by the construction drawings.
 * `a` = half span, `spring` = springing-line height, `rise` = apex above the springing.
 */
export const ARCH_DIMS = {
  roman: { a: 1.1, spring: 2.0, rise: 1.1 },
  /** Equilateral: centres on the springing points, radius = span, rise = span·sin 60°. */
  gothic: { a: 1.0, spring: 1.75, rise: 2 * Math.sin(Math.PI / 3) },
  /** True parabola springing from the floor: y = rise·(1 − x²/a²). */
  parabolic: { a: 1.25, spring: 0, rise: 3.95 },
  /** Flat lintel: no rise; `spring` is the head height. */
  brutalist: { a: 1.35, spring: 2.55, rise: 0 },
} as const

/** GLSL defines for portal.vert.glsl's typeParams()/archPoint(). */
export function archDefines(): Record<string, string> {
  const f = (n: number) => n.toFixed(4)
  const d = ARCH_DIMS
  return {
    ROMAN_A: f(d.roman.a),
    ROMAN_SPRING: f(d.roman.spring),
    GOTHIC_A: f(d.gothic.a),
    GOTHIC_SPRING: f(d.gothic.spring),
    PARABOLIC_A: f(d.parabolic.a),
    PARABOLIC_RISE: f(d.parabolic.rise),
    BRUTALIST_A: f(d.brutalist.a),
    BRUTALIST_HEAD: f(d.brutalist.spring),
  }
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1)
  return t * t * (3 - 2 * t)
}

export interface MorphSample {
  t0: number
  t1: number
  f: number
}

const scratch: MorphSample = { t0: 0, t1: 1, f: 0 }

/** Mirrors morphOf() in the vertex shader. Reuses one object: copy fields if you need to keep them. */
export function morphOf(m: number): MorphSample {
  const mm = ((m % 4) + 4) % 4
  const i0 = Math.floor(mm)
  scratch.t0 = i0
  scratch.t1 = (i0 + 1) % 4
  scratch.f = smoothstep(0.18, 0.82, mm - i0)
  return scratch
}

/** Distance from the camera (z = 0) to the front face of absolute portal n. */
export function portalDistance(n: number, travel: number): number {
  return -CORRIDOR.leadZ + n * CORRIDOR.spacing - travel
}

/** Absolute index of the nearest portal still ahead of the camera. */
export function nearestPortalAhead(travel: number, margin = 0.6): number {
  return Math.floor((travel + margin + CORRIDOR.leadZ) / CORRIDOR.spacing) + 1
}

/**
 * Fly-through length so the camera ends just inside the next orange portal
 * that is at least `minFlySpacings` ahead.
 */
export function flyDistance(travel: number): number {
  const { spacing, minFlySpacings, highlightEvery, highlightPhase, flyOvershoot } = CORRIDOR
  let n = Math.ceil((minFlySpacings * spacing + CORRIDOR.leadZ + travel) / spacing)
  while ((((n - highlightPhase) % highlightEvery) + highlightEvery) % highlightEvery !== 0) n++
  return portalDistance(n, travel) + flyOvershoot
}
