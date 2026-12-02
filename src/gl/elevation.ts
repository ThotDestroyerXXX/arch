/**
 * The elevation view shared by the corridor's release and the construction drawings:
 * a long lens looking straight down −z at the arch plane, so both layers project the
 * same arch coordinates (floor at y = 0, outer frame ±2.05 × 4.55) to the same pixels.
 */
export const ELEVATION_FOV = 28

/** World-space box every construction must fit (outer frame + a little air). */
const CONTENT = { halfWidth: 2.05, height: 4.55 }

export interface ElevationFrame {
  /** Camera x: negative moves the drawing right of centre, clear of the chapter text. */
  x: number
  /** Camera height (world y) — it looks straight down −z, no lens shift. */
  y: number
  /** Distance from the camera to the arch plane. */
  distance: number
  /** Half of the visible world height at the arch plane. */
  halfHeight: number
}

/**
 * Landscape: the arch fills the band 15–74% of the viewport height, right of centre (the
 * chapter text sits bottom-left). Portrait: limited by width (82%), centred, set high.
 */
export function elevationFrame(aspect: number, out: ElevationFrame): ElevationFrame {
  const byHeight = CONTENT.height / (2 * 0.59)
  const byWidth = CONTENT.halfWidth / 0.82 / aspect
  const halfHeight = Math.max(byHeight, byWidth)
  const contentFrac = CONTENT.height / (2 * halfHeight)
  const top = aspect < 1 ? 0.13 : 0.15
  const centreNdc = 1 - 2 * (top + contentFrac / 2)
  out.halfHeight = halfHeight
  out.y = CONTENT.height / 2 - centreNdc * halfHeight
  out.distance = halfHeight / Math.tan((ELEVATION_FOV * Math.PI) / 360)
  // Content centre at 50% of the width when square, 60% from 4:3 up.
  const cx = 0.5 + 0.1 * Math.min(Math.max((aspect - 1) / 0.33, 0), 1)
  out.x = -(cx - 0.5) * 2 * halfHeight * aspect
  return out
}
