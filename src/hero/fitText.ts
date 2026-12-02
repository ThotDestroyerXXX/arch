/**
 * Sizes the giant wordmark so its *glyph ink* (not the text box) spans the container
 * edge to edge, and shifts it so the ink is optically centred. Text boxes include side
 * bearings and trailing letter-spacing, which made the word sit off-centre.
 *
 * Positions come from the masks' offsetLeft (relative to the h1), which ignores
 * transforms, so refitting mid-animation (intro rise, fly-through fracture) stays
 * stable. The .char inside each mask can't be used: the mask's clip-path makes it the
 * char's offsetParent, so every char reports 0.
 */
export function fitTitle(title: HTMLElement, visual: HTMLElement, maxHeightRatio = 0.5): () => void {
  const PROBE = 400
  const ctx = document.createElement('canvas').getContext('2d')

  /** Ink extents at the probe size, relative to the title's left edge. */
  const inkAtProbe = (): { left: number; right: number } => {
    const masks = visual.querySelectorAll<HTMLElement>('.char-mask')
    if (ctx && masks.length) {
      const cs = getComputedStyle(visual)
      ctx.font = `${cs.fontWeight} ${PROBE}px ${cs.fontFamily}`
      const first = masks[0]
      const last = masks[masks.length - 1]
      const mFirst = ctx.measureText(first.textContent ?? '')
      const mLast = ctx.measureText(last.textContent ?? '')
      return {
        left: first.offsetLeft - mFirst.actualBoundingBoxLeft,
        right: last.offsetLeft + mLast.actualBoundingBoxRight,
      }
    }
    // Unsplit fallback: the layout box.
    return { left: visual.offsetLeft, right: visual.offsetLeft + visual.offsetWidth }
  }

  const fit = (): void => {
    title.style.setProperty('--title-size', `${PROBE}px`)
    const { left, right } = inkAtProbe()
    const inkWidth = right - left
    const available = title.clientWidth
    if (inkWidth <= 0 || available <= 0) return

    const byWidth = (PROBE * available) / inkWidth
    // Line-height is 0.74em, so the rendered block is ~0.74 × font-size tall.
    const byHeight = (window.innerHeight * maxHeightRatio) / 0.74
    const size = Math.min(byWidth, byHeight)
    const k = size / PROBE
    const shift = (available - inkWidth * k) / 2 - left * k

    title.style.setProperty('--title-size', `${size.toFixed(2)}px`)
    title.style.setProperty('--title-shift', `${shift.toFixed(2)}px`)
  }

  fit()
  const ro = new ResizeObserver(fit)
  ro.observe(title)
  window.addEventListener('resize', fit)
  document.fonts?.ready.then(fit)

  return () => {
    ro.disconnect()
    window.removeEventListener('resize', fit)
    title.style.removeProperty('--title-size')
    title.style.removeProperty('--title-shift')
  }
}
