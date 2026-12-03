import { gsap } from 'gsap'
import { state } from '../state'
import { EARTH_X, STOREYS, formatLevel } from './layout'
import { CUT_CLOSED, CUT_OPEN } from './frame'

/** Pointer travel (CSS px) below which a press counts as a tap or click. */
const CLICK_SLOP = 6
const TOUCH_SLOP = 12
/** Elements that keep their own pointer behaviour over the section. */
const UI = 'a, button, input, [data-about-cut], .storey, .rail, .site-header'
/** Slider step (fraction of the section) and the drawer's easing rate. */
const STEP = 0.05
const DRAWER_RATE = 7

export interface AboutPointerOptions {
  section: HTMLElement
  pin: HTMLElement
  coarse: boolean
  /** Fly back to storey i's section of the site. */
  go: (storey: number) => void
}

/**
 * Section A–A under the pointer, live only in the overview hold:
 * - drag anywhere over the section (or the slider's arrows / Home / End): the cut plane
 *   follows; storeys are open left of it, closed right of it;
 * - hover (fine pointer) or focus: that storey slides out of the building as a drawer and
 *   its card shows; the cursor reads "Go · L03 Shaft";
 * - click: fly back to that section of the site; touch: first tap opens the drawer, a
 *   second tap on the same storey goes there.
 * Outside the hold the cursor reads the level under it (▽ −12.40). Values are smoothed
 * here and read by the WebGL layer from state.about.
 */
export function createAboutPointer(o: AboutPointerOptions): () => void {
  const ab = state.about
  const slider = o.section.querySelector<HTMLElement>('[data-about-cut]')
  let press: { x: number; y: number; id: number; type: string; moved: boolean } | null = null
  let overUi = false
  let dragging = false
  let wasHold = false

  /** The storey under a point: inside its rect, nearest vertical centre wins. */
  const hit = (x: number, y: number) => {
    let best = -1
    let bestD = Infinity
    for (let i = 0; i < 5; i++) {
      const c = ab.cells[i]
      if (!c.valid) continue
      if (x < c.x || x > c.x + c.w || y < c.y || y > c.y + c.h) continue
      const d = Math.abs(c.y + c.h / 2 - y)
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    return best
  }

  const cutAt = (x: number) => {
    const { x0, x1 } = ab.axis
    if (Math.abs(x1 - x0) < 1) return ab.cutUser
    const t = (x - x0) / (x1 - x0)
    return Math.max(CUT_CLOSED, Math.min(CUT_OPEN, -EARTH_X + t * 2 * EARTH_X))
  }

  const takeCut = () => {
    if (ab.cutHold < 1) gsap.to(ab, { cutHold: 1, duration: 0.35, ease: 'power2.out', overwrite: 'auto' })
  }

  const label = () => {
    if (!ab.active || state.pointer.px < 0) return ''
    if (dragging) {
      const pct = Math.round(((ab.cutUser - CUT_CLOSED) / (CUT_OPEN - CUT_CLOSED)) * 100)
      return `Cut · ${Math.max(0, Math.min(100, pct))} %`
    }
    if (ab.hold && ab.hover >= 0) return `Go · ${STOREYS[ab.hover].code} ${STOREYS[ab.hover].name}`
    if (overUi || ab.progress <= 0.02) return ''
    const { y0, y1 } = ab.levels
    if (Math.abs(y1 - y0) < 1) return ''
    const level = ((state.pointer.py - y0) / (y1 - y0)) * -10
    return formatLevel(Math.round(level * 100) / 100)
  }

  const onMove = (e: PointerEvent) => {
    const target = e.target as Element | null
    overUi = !!target?.closest(UI)
    if (press && e.pointerId === press.id) {
      const slop = press.type === 'touch' ? TOUCH_SLOP : CLICK_SLOP
      if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) > slop) press.moved = true
      if (press.moved && ab.hold) {
        dragging = true
        takeCut()
        ab.cutUser = cutAt(e.clientX)
      }
    }
    if (ab.hold && !o.coarse && !dragging) ab.hover = overUi ? ab.hover : hit(e.clientX, e.clientY)
  }

  const onDown = (e: PointerEvent) => {
    if (!ab.hold || e.button > 0) return
    if ((e.target as Element | null)?.closest(UI)) return
    press = { x: e.clientX, y: e.clientY, id: e.pointerId, type: e.pointerType, moved: false }
  }

  const onUp = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return
    const p = press
    press = null
    if (dragging) {
      dragging = false
      return
    }
    if (p.moved || !ab.hold) return
    const i = hit(e.clientX, e.clientY)
    if (i < 0) {
      ab.select = -1
      return
    }
    // Touch: the first tap opens the drawer, a second tap on it goes there.
    if (p.type === 'touch' && ab.select !== i) {
      ab.select = i
      return
    }
    o.go(i)
  }

  const onCancel = () => {
    press = null
    dragging = false
  }

  const onLeave = () => {
    if (!dragging && !o.coarse) ab.hover = -1
  }

  const onKey = (e: KeyboardEvent) => {
    if (!ab.hold) return
    const span = CUT_OPEN - CUT_CLOSED
    let next = ab.cutUser
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next -= span * STEP
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next += span * STEP
    else if (e.key === 'Home') next = CUT_CLOSED
    else if (e.key === 'End') next = CUT_OPEN
    else return
    e.preventDefault()
    takeCut()
    ab.cutUser = Math.max(CUT_CLOSED, Math.min(CUT_OPEN, next))
  }

  // Focus on a card's link opens that storey's drawer.
  const onFocus = (e: FocusEvent) => {
    const li = (e.target as Element | null)?.closest<HTMLElement>('[data-storey]')
    if (li && ab.hold) ab.select = Number(li.dataset.storey)
  }

  const tick = (_t: number, deltaMs: number) => {
    const dt = Math.min(deltaMs / 1000, 0.1)
    // Entering the hold: the cut is the user's (open, as the slice left it); leaving it,
    // the scripted cut takes over again.
    if (ab.hold !== wasHold) {
      wasHold = ab.hold
      if (ab.hold) {
        ab.cutUser = CUT_OPEN
      } else {
        dragging = false
        gsap.to(ab, { cutHold: 0, duration: 0.6, ease: 'power2.inOut', overwrite: 'auto' })
      }
    }
    const hot = ab.hold ? (ab.hover >= 0 ? ab.hover : ab.select) : -1
    const k = 1 - Math.exp(-dt * DRAWER_RATE)
    for (let i = 0; i < 5; i++) ab.drawer[i] += ((i === hot ? 1 : 0) - ab.drawer[i]) * k
    ab.cursor = label()
    o.pin.style.cursor = ab.hold ? (dragging ? 'ew-resize' : hot >= 0 && !o.coarse ? 'pointer' : 'ew-resize') : ''
  }

  window.addEventListener('pointermove', onMove, { passive: true })
  o.pin.addEventListener('pointerdown', onDown)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onCancel)
  o.pin.addEventListener('pointerleave', onLeave)
  o.section.addEventListener('focusin', onFocus)
  slider?.addEventListener('keydown', onKey)
  gsap.ticker.add(tick)
  o.pin.style.touchAction = 'pan-y'

  return () => {
    gsap.ticker.remove(tick)
    window.removeEventListener('pointermove', onMove)
    o.pin.removeEventListener('pointerdown', onDown)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
    o.pin.removeEventListener('pointerleave', onLeave)
    o.section.removeEventListener('focusin', onFocus)
    slider?.removeEventListener('keydown', onKey)
    o.pin.style.cursor = ''
    o.pin.style.touchAction = ''
    Object.assign(ab, { hover: -1, select: -1, cursor: '', cutHold: 0 })
    ab.drawer.fill(0)
  }
}
