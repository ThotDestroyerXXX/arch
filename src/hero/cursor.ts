import { gsap } from 'gsap'
import { state } from '../state'
import { formatAngle } from './hud'

const BOX = 12
const POINT = 18
const INTERACTIVE = 'a, button'

/**
 * Drafting crosshair for fine pointers. Purely additive: pointer-events none,
 * native cursor comes back on blur, leave, or when the tab is hidden.
 *
 * Over the construction drawings it becomes a compass: the label reads radius and
 * angle from the current chapter's centre, and the crosshair snaps onto construction
 * points within reach (state.construct.snap, found by the GL layer).
 */
export function createCursor(reducedMotion: boolean): () => void {
  const root = document.documentElement
  const el = document.createElement('div')
  el.className = 'cursor'
  el.setAttribute('aria-hidden', 'true')
  el.innerHTML =
    '<span class="cursor__h"></span><span class="cursor__v"></span><span class="cursor__box"></span><span class="cursor__lens"></span><span class="cursor__label"></span>'
  document.body.appendChild(el)

  const h = el.querySelector<HTMLElement>('.cursor__h')!
  const v = el.querySelector<HTMLElement>('.cursor__v')!
  const box = el.querySelector<HTMLElement>('.cursor__box')!
  const label = el.querySelector<HTMLElement>('.cursor__label')!
  const lens = el.querySelector<HTMLElement>('.cursor__lens')!

  const dur = reducedMotion ? 0 : 0.18
  const to = (target: HTMLElement, prop: string, d = dur) => gsap.quickTo(target, prop, { duration: d, ease: 'power3' })
  const lineY = to(h, 'y')
  const lineX = to(v, 'x')
  const labelX = to(label, 'x')
  const labelY = to(label, 'y')
  const boxX = to(box, 'x')
  const boxY = to(box, 'y')
  const boxW = to(box, 'width', reducedMotion ? 0 : 0.28)
  const boxH = to(box, 'height', reducedMotion ? 0 : 0.28)

  let snapped: Element | null = null
  let point = false
  let lensShown = -1
  let host: Element = document.body
  let lastLabel = ''
  const at = { x: -1, y: -1 }
  const rect = { x: 0, y: 0, w: 0, h: 0 }

  const place = (x: number, y: number, w: number, hh: number) => {
    if (Math.abs(x - rect.x) + Math.abs(y - rect.y) + Math.abs(w - rect.w) + Math.abs(hh - rect.h) < 0.25) return
    Object.assign(rect, { x, y, w, h: hh })
    boxX(x)
    boxY(y)
    boxW(w)
    boxH(hh)
  }

  const setLabel = (text: string) => {
    if (text === lastLabel) return
    lastLabel = text
    label.textContent = text
  }

  /** Radius and angle from a compass centre on screen, in drawing units. */
  const compassLabel = (x: number, y: number, c: { x: number; y: number; pxPerUnit: number } = state.construct.compass) => {
    const dx = (x - c.x) / c.pxPerUnit
    const dy = (c.y - y) / c.pxPerUnit
    let theta = (Math.atan2(dy, dx) * 180) / Math.PI
    if (theta < 0) theta += 360
    return `R ${Math.hypot(dx, dy).toFixed(3)}  θ ${theta.toFixed(1).padStart(5, '0')}°`
  }

  const tick = () => {
    // The study dialog sits in the top layer: the cursor follows it there.
    const nextHost =
      state.work.overlay.open || state.index.overlay.open ? (document.querySelector('dialog[open]') ?? document.body) : document.body
    if (nextHost !== host) {
      host = nextHost
      host.appendChild(el)
    }
    const p = state.pointer
    if (!p.active) return
    const c = state.construct
    const drawing = c.active && c.handoff > 0.99 && c.invert < 0.5 && c.compass.active && c.scrollOut === 0
    const nextPoint = drawing && !snapped && c.snap.active
    if (nextPoint !== point) {
      point = nextPoint
      el.classList.toggle('is-point', point)
      el.classList.toggle('is-snapped', point || !!snapped)
    }

    // The crosshair lands on the construction point; otherwise it follows the pointer.
    const x = point ? c.snap.x : p.px
    const y = point ? c.snap.y : p.py
    if (x !== at.x || y !== at.y) {
      at.x = x
      at.y = y
      lineX(x)
      lineY(y)
      labelX(x + 14)
      labelY(y + 14)
    }

    if (snapped) {
      const r = snapped.getBoundingClientRect()
      const pad = 6
      place(r.left - pad, r.top - pad, r.width + pad * 2, r.height + pad * 2)
    } else if (point) {
      place(x - POINT / 2, y - POINT / 2, POINT, POINT)
    } else {
      place(x - BOX / 2, y - BOX / 2, BOX, BOX)
    }

    // Work: the x-ray lens ring (floors 01, 04) and the study labels.
    const w = state.work
    const lensOn = Math.round(w.pointer.lens * 50) / 50
    if (lensOn !== lensShown) {
      lensShown = lensOn
      lens.style.opacity = String(lensOn)
      lens.style.width = lens.style.height = `${w.pointer.radius * 2}px`
      lens.style.margin = `${-w.pointer.radius}px 0 0 ${-w.pointer.radius}px`
    }
    if (lensOn > 0) lens.style.transform = `translate(${p.px}px, ${p.py}px)`

    // Index: "Open · A-07", with R/θ from the arch's first centre when seen in elevation.
    const ix = state.index
    const indexLabel = ix.cursor
      ? ix.compass.active
        ? `${ix.cursor}  ${compassLabel(x, y, ix.compass)}`
        : ix.cursor
      : ''
    setLabel(
      state.about.cursor
        ? state.about.cursor
        : w.cursor
        ? w.cursor
        : indexLabel
          ? indexLabel
          : drawing
          ? compassLabel(x, y)
          : `${formatAngle(p.x * (state.hud.hfov / 2))} / ${formatAngle(p.y * (state.hud.vfov / 2))}`,
    )
  }

  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return
    root.classList.add('has-cursor')
    state.pointer.x = (e.clientX / window.innerWidth) * 2 - 1
    state.pointer.y = -((e.clientY / window.innerHeight) * 2 - 1)
    state.pointer.px = e.clientX
    state.pointer.py = e.clientY
    state.pointer.active = true
  }

  const onOver = (e: PointerEvent) => {
    const target = (e.target as Element | null)?.closest(INTERACTIVE) ?? null
    if (target === snapped) return
    snapped = target
    el.classList.toggle('is-snapped', !!target || point)
  }

  const hide = () => {
    root.classList.remove('has-cursor')
    state.pointer.active = false
    snapped = null
    point = false
    el.classList.remove('is-snapped', 'is-point')
  }

  const onLeave = (e: PointerEvent) => {
    if (!e.relatedTarget) hide()
  }

  const onVisibility = () => {
    if (document.hidden) hide()
  }

  window.addEventListener('pointermove', onMove, { passive: true })
  document.addEventListener('pointerover', onOver, { passive: true })
  document.addEventListener('pointerout', onLeave)
  window.addEventListener('blur', hide)
  document.addEventListener('visibilitychange', onVisibility)
  gsap.ticker.add(tick)

  return () => {
    gsap.ticker.remove(tick)
    window.removeEventListener('pointermove', onMove)
    document.removeEventListener('pointerover', onOver)
    document.removeEventListener('pointerout', onLeave)
    window.removeEventListener('blur', hide)
    document.removeEventListener('visibilitychange', onVisibility)
    gsap.killTweensOf([h, v, box, label])
    hide()
    el.remove()
    host = document.body
  }
}
