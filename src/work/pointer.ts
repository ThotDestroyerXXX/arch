import { gsap } from 'gsap'
import { state } from '../state'
import { FLOORS, holdAt } from './schedule'

/** Pointer travel (CSS px) below which a press counts as a click, not a drag. */
const CLICK_SLOP = 6
const UI = 'a, button, input, [data-floor-text], [data-work-rail], dialog'

export interface WorkPointerOptions {
  pin: HTMLElement
  coarse: boolean
  /** Open the fullscreen study (click or tap on the model during its hold). */
  open: (study: number, opener: HTMLElement | null) => void
}

/**
 * One mechanic per floor, live only while that floor's study is held:
 * 01 x-ray lens · 02 hover-explode · 03 drag-spin · 04 x-ray rebar + drag-spin.
 * Values are smoothed here and read by the WebGL layer from state.work.pointer.
 * Touch keeps a gentle sway (in the layer) and taps the model to open it.
 */
export function createWorkPointer(o: WorkPointerOptions): () => void {
  const wp = state.work.pointer
  const w = state.work
  let hover = false
  let dragging = false
  let pressed = false
  let down = { x: 0, y: 0, spin: 0, id: -1 }
  let lastX = 0
  let lastT = 0
  let vel = 0

  const inRect = (x: number, y: number, pad = 0) => {
    const h = w.hit
    return h.valid && x >= h.x - pad && x <= h.x + h.w + pad && y >= h.y - pad && y <= h.y + h.h + pad
  }

  const mechanic = () => {
    if (!w.active || w.overlay.open || w.overlay.t > 0.001) return null
    const i = holdAt(w.progress)
    return i >= 0 ? FLOORS[i].mechanic : null
  }

  const tick = (_t: number, deltaMs: number) => {
    const dt = Math.min(deltaMs / 1000, 0.1)
    const m = mechanic()
    const p = state.pointer
    hover = !o.coarse && p.active && m !== null && inRect(p.px, p.py)

    const lensT = hover && (m === 'lens' || m === 'rebar') ? 1 : 0
    const explodeT = hover && m === 'explode' ? 1 : 0
    const kLens = 1 - Math.exp(-dt * 9)
    const kExplode = 1 - Math.exp(-dt * (explodeT ? 3.2 : 4.5))
    wp.lens += (lensT - wp.lens) * kLens
    wp.explode += (explodeT - wp.explode) * kExplode
    if (wp.lens < 1e-3) wp.lens = 0
    if (wp.explode < 1e-3) wp.explode = 0
    wp.radius = Math.min(150, Math.max(96, Math.min(window.innerWidth, window.innerHeight) * 0.16))

    const spinFloor = m === 'spin' || m === 'rebar'
    if (!dragging) {
      // Inertia, then the model settles back to its drawn orientation.
      vel *= Math.exp(-dt * 3.5)
      wp.spin += vel * dt
      if (!spinFloor || Math.abs(vel) < 0.4) wp.spin += (0 - wp.spin) * (1 - Math.exp(-dt * (spinFloor ? 1.6 : 6)))
      if (Math.abs(wp.spin) < 1e-4 && Math.abs(vel) < 1e-3) {
        wp.spin = 0
        vel = 0
      }
    }

    const label = w.overlay.open ? (w.overlay.hover ? 'Drag' : '') : dragging ? 'Spin' : hover ? 'View' : ''
    if (label !== w.cursor) w.cursor = label
    o.pin.classList.toggle('is-over-study', hover)
    // The floor's mechanic is visibly on (lens open, parts apart, model turned): a style hook.
    o.pin.classList.toggle('is-engaged', wp.lens > 0.5 || wp.explode > 0.5 || Math.abs(wp.spin) > 0.05)
  }

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || (e.target as Element).closest(UI)) return
    const m = mechanic()
    if (m === null || !inRect(e.clientX, e.clientY, o.coarse ? 12 : 0)) return
    pressed = true
    down = { x: e.clientX, y: e.clientY, spin: wp.spin, id: e.pointerId }
    lastX = e.clientX
    lastT = performance.now()
    vel = 0
  }

  const onMove = (e: PointerEvent) => {
    if (!pressed || e.pointerId !== down.id || o.coarse) return
    const m = mechanic()
    if (m !== 'spin' && m !== 'rebar') return
    if (!dragging && Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK_SLOP) {
      dragging = true
      o.pin.setPointerCapture?.(e.pointerId)
    }
    if (!dragging) return
    const now = performance.now()
    const dx = e.clientX - lastX
    const dts = Math.max((now - lastT) / 1000, 1e-3)
    const turn = (dx / Math.max(320, window.innerWidth * 0.5)) * Math.PI
    vel = vel * 0.6 + (turn / dts) * 0.4
    wp.spin += turn
    lastX = e.clientX
    lastT = now
  }

  const onUp = (e: PointerEvent) => {
    if (!pressed || e.pointerId !== down.id) return
    pressed = false
    const wasDrag = dragging
    dragging = false
    if (o.pin.hasPointerCapture?.(e.pointerId)) o.pin.releasePointerCapture(e.pointerId)
    const slop = o.coarse ? 12 : CLICK_SLOP
    if (wasDrag || Math.hypot(e.clientX - down.x, e.clientY - down.y) > slop) return
    const i = holdAt(w.progress)
    if (i >= 0 && inRect(e.clientX, e.clientY, o.coarse ? 12 : 0)) o.open(i, null)
  }

  const onCancel = () => {
    pressed = false
    dragging = false
  }

  const reset = () => {
    onCancel()
    vel = 0
    state.pointer.active = o.coarse ? false : state.pointer.active
  }

  const onVisibility = () => {
    if (document.hidden) reset()
  }

  o.pin.addEventListener('pointerdown', onDown)
  window.addEventListener('pointermove', onMove, { passive: true })
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onCancel)
  window.addEventListener('blur', reset)
  document.addEventListener('visibilitychange', onVisibility)
  gsap.ticker.add(tick)

  return () => {
    gsap.ticker.remove(tick)
    o.pin.removeEventListener('pointerdown', onDown)
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
    window.removeEventListener('blur', reset)
    document.removeEventListener('visibilitychange', onVisibility)
    o.pin.classList.remove('is-over-study', 'is-engaged')
    Object.assign(wp, { lens: 0, explode: 0, spin: 0 })
    w.cursor = ''
  }
}
