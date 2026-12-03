import { gsap } from 'gsap'
import { state } from '../state'
import { ARCHES, COUNT } from './content'

/** Pointer travel (CSS px) below which a press counts as a tap or click. */
const CLICK_SLOP = 6
const TOUCH_SLOP = 12
/** Elements that keep their own pointer behaviour over the sheet. */
const UI = 'a, button, input, [data-index-controls], [data-index-head], dialog, .site-header'
/** Neighbour morph: starts this far toward a neighbour (fraction of the centre distance). */
const MORPH_FROM = 0.3
const MORPH_TO = 0.5

export interface IndexPointerOptions {
  section: HTMLElement
  pin: HTMLElement
  coarse: boolean
  open: (arch: number, opener: HTMLElement | null) => void
}

/**
 * The catalogue under the pointer, live only in the hold:
 * - hover (fine pointer) or keyboard focus: the arch turns solid with its construction
 *   drawn; the others drop to hairlines. The cursor reads "Open · A-07";
 * - toward a neighbour (fine pointer): both arches morph halfway to each other;
 * - touch: the first tap selects, a second tap on the same arch opens it;
 * - click / Enter: the arch dialog.
 * Values are smoothed here and read by the WebGL layer from state.index.
 */
export function createIndexPointer(o: IndexPointerOptions): () => void {
  const ix = state.index
  const readout = o.section.querySelector<HTMLElement>('[data-index-readout]')!
  const buttons = ARCHES.map((_, i) => o.section.querySelector<HTMLButtonElement>(`[data-arch-open="${i}"]`)!)
  buttons.forEach((b) => (b.hidden = false))

  let focused = -1
  /** Keyboard focus leads until the pointer moves again. */
  let focusLeads = false
  let overUi = false
  let shown = -2
  let press: { x: number; y: number; id: number; type: string } | null = null

  const centre = (i: number) => {
    const c = ix.cells[i]
    return { x: c.x + c.w / 2, y: c.y + c.h / 2 }
  }

  /** The arch under a point: inside its cell, nearest centre wins (cells overlap in axo). */
  const hit = (x: number, y: number, pad: number) => {
    let best = -1
    let bestD = Infinity
    for (let i = 0; i < COUNT; i++) {
      const c = ix.cells[i]
      if (!c.valid || ix.cat.slot[i] < 0) continue
      if (x < c.x - pad || x > c.x + c.w + pad || y < c.y - pad || y > c.y + c.h + pad) continue
      const m = centre(i)
      const d = (m.x - x) ** 2 + (m.y - y) ** 2
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    return best
  }

  const live = () => ix.active && ix.hold && !ix.overlay.open && ix.overlay.t < 0.001

  const tick = (_t: number, deltaMs: number) => {
    const dt = Math.min(deltaMs / 1000, 0.1)
    const on = live()
    const p = state.pointer

    // Hover: fine pointer over the sheet, or keyboard focus on an arch's button.
    let hover = -1
    if (on && focused >= 0 && focusLeads) hover = focused
    else if (on && !o.coarse && p.active && !overUi) hover = hit(p.px, p.py, 0)
    if (!on) ix.select = -1
    ix.hover = hover
    const hot = hover >= 0 ? hover : ix.select

    // Solid / hairline and the construction overlay, eased.
    const kS = 1 - Math.exp(-dt * 8)
    for (let i = 0; i < COUNT; i++) {
      const solid = hot < 0 || i === hot ? 1 : 0
      ix.solid[i] += (solid - ix.solid[i]) * kS
      const k = i === hot ? 1 - Math.exp(-dt * 2.6) : 1 - Math.exp(-dt * 7)
      ix.construct[i] += ((i === hot ? 1 : 0) - ix.construct[i]) * k
      if (ix.construct[i] < 1e-3) ix.construct[i] = 0
    }

    // Neighbour morph: the pointer leaning toward the next or previous arch in the order.
    let mb = -1
    let mt = 0
    if (hover >= 0 && !o.coarse && focused < 0) {
      const a = centre(hover)
      const s = ix.cat.slot[hover]
      const cw = ix.cells[hover].w
      for (let j = 0; j < COUNT; j++) {
        const sj = ix.cat.slot[j]
        if (sj < 0 || Math.abs(sj - s) !== 1 || !ix.cells[j].valid) continue
        const b = centre(j)
        const vx = b.x - a.x
        const vy = b.y - a.y
        const len2 = vx * vx + vy * vy
        if (len2 < 1 || len2 > (2.5 * cw) ** 2) continue
        const proj = ((p.px - a.x) * vx + (p.py - a.y) * vy) / len2
        const t = Math.min(1, Math.max(0, (proj - MORPH_FROM) / (MORPH_TO - MORPH_FROM))) * 0.5
        if (t > mt) {
          mt = t
          mb = j
        }
      }
    }
    const m = ix.morph
    if (mb >= 0 && (m.a !== hover || m.b !== mb)) {
      // A different pair: ease the current one back first, then switch.
      if (m.t > 0.02) mt = 0
      else {
        m.a = hover
        m.b = mb
      }
    }
    const km = 1 - Math.exp(-dt * 10)
    m.t += (mt - m.t) * km
    if (m.t < 1e-3 && mt === 0) {
      m.t = 0
      if (mb < 0) m.a = m.b = -1
    }

    const label = ix.overlay.open
      ? ix.overlay.hover
        ? 'Drag'
        : ''
      : on && hover >= 0 && !o.coarse
        ? `Open · ${ARCHES[hover].code}`
        : ''
    if (label !== ix.cursor) ix.cursor = label
    o.pin.classList.toggle('is-over-arch', label !== '')

    // Readout: the active arch in one line.
    const show = on ? hot : -1
    if (show !== shown) {
      shown = show
      if (show >= 0) {
        const a = ARCHES[show]
        const b = document.createElement('b')
        b.textContent = `${a.code} · ${a.name} · ${a.setOut} · rise ${a.rise.toFixed(2)}`
        const r = document.createElement('span')
        r.textContent = a.rule
        readout.replaceChildren(b, r)
      }
      readout.classList.toggle('is-on', show >= 0)
    }
  }

  const onOver = (e: PointerEvent) => {
    overUi = !!(e.target as Element | null)?.closest(UI)
  }
  const onPointerMove = () => {
    focusLeads = false
  }

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || !live() || (e.target as Element).closest(UI)) return
    press = { x: e.clientX, y: e.clientY, id: e.pointerId, type: e.pointerType }
  }

  const onUp = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return
    const p = press
    press = null
    const touch = p.type === 'touch' || o.coarse
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > (touch ? TOUCH_SLOP : CLICK_SLOP) || !live()) return
    const i = hit(e.clientX, e.clientY, touch ? 10 : 0)
    if (!touch) {
      if (i >= 0) o.open(i, null)
      return
    }
    // Touch: select, then open on a second tap of the same arch.
    if (i >= 0 && ix.select === i) o.open(i, null)
    else ix.select = i
  }

  const onFocusIn = (e: FocusEvent) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-arch-open]')
    focused = b ? Number(b.dataset.archOpen) : -1
    focusLeads = focused >= 0
  }
  const onFocusOut = () => {
    focused = -1
  }

  const reset = () => {
    press = null
    ix.select = -1
  }
  const onVisibility = () => {
    if (document.hidden) reset()
  }

  window.addEventListener('pointerover', onOver, { passive: true })
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  o.pin.addEventListener('pointerdown', onDown)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', reset)
  window.addEventListener('blur', reset)
  document.addEventListener('visibilitychange', onVisibility)
  o.section.addEventListener('focusin', onFocusIn)
  o.section.addEventListener('focusout', onFocusOut)
  gsap.ticker.add(tick)

  return () => {
    gsap.ticker.remove(tick)
    window.removeEventListener('pointerover', onOver)
    window.removeEventListener('pointermove', onPointerMove)
    o.pin.removeEventListener('pointerdown', onDown)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', reset)
    window.removeEventListener('blur', reset)
    document.removeEventListener('visibilitychange', onVisibility)
    o.section.removeEventListener('focusin', onFocusIn)
    o.section.removeEventListener('focusout', onFocusOut)
    buttons.forEach((b) => (b.hidden = true))
    o.pin.classList.remove('is-over-arch')
    readout.classList.remove('is-on')
    readout.replaceChildren()
    Object.assign(ix, { hover: -1, select: -1, cursor: '' })
    Object.assign(ix.morph, { a: -1, b: -1, t: 0 })
    ix.solid.fill(1)
    ix.construct.fill(0)
  }
}
