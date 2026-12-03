import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import type { Scroller } from '../scroll/lenis'

/** The camera blend a WebGL layer reads while its subject is open (state.*.overlay). */
export interface DialogOverlay {
  open: boolean
  t: number
  view: number
  yaw: number
  pitch: number
  zoom: number
  hover: boolean
}

/** The dialog's fields, filled by a subject. */
export interface DialogFill {
  code: HTMLElement
  name: HTMLElement
  rule: HTMLElement
  spec: HTMLElement
  data: HTMLElement
  tag: HTMLElement
  /** Without WebGL: the poster image… */
  poster: HTMLImageElement
  /** …or a crop of a plate (CSS background). */
  sprite: HTMLElement
}

/** One kind of thing the dialog can show: a Work study, an Index arch. */
export interface DialogSubject {
  /** URL key: #<key>/<id> (and the section id the hash falls back to on close). */
  key: string
  ids: string[]
  section: HTMLElement
  overlay: DialogOverlay
  /** Attribute on the section's open buttons; its value is the item index. */
  openAttr: string
  /** Drawing views offered: 4 (orbit, plan, section, elevation) or 5 (+ set-out). */
  views: number
  /** Accessible name of the 3D viewer. */
  viewerLabel: string
  /** Write the open item into the layer's state (−1 when closed). */
  select: (i: number) => void
  render: (i: number, fill: DialogFill, live: boolean) => void
  /** Scroll position of the item inside its pin (deep links), or null. */
  scrollFor: ((id: string) => number | null) | null
}

export interface StudyDialogOptions {
  dialog: HTMLDialogElement
  scroller: Scroller | null
  /** The WebGL stage draws the model; otherwise a poster stands in. */
  live: () => boolean
  subjects: DialogSubject[]
}

export interface StudyDialog {
  open: (key: string, i: number, opener: HTMLElement | null) => void
  close: () => void
  destroy: () => void
}

const HASH = /^#([a-z]+)\/([a-z0-9-]+)$/
const MIN_PITCH = 0.04
const MAX_PITCH = 1.4

/**
 * The fullscreen study: a native modal <dialog> over the shared stage, shared by Work's
 * studies and the Index's arches. The subject's WebGL layer blends its camera to an orbit
 * around the model (subject.overlay); the panel lists the data. URL #<key>/<id>; Esc and
 * history Back close it; focus returns to the opener.
 */
export function createStudyDialog(o: StudyDialogOptions): StudyDialog {
  const root = document.documentElement
  const d = o.dialog
  const q = <T extends HTMLElement>(sel: string) => d.querySelector<T>(sel)!
  const view = q<HTMLElement>('[data-study-view]')
  const hint = q<HTMLElement>('[data-study-hint]')
  const views = Array.from(d.querySelectorAll<HTMLButtonElement>('[data-view]'))
  const fill: DialogFill = {
    code: q('[data-study-code]'),
    name: q('[data-study-name]'),
    rule: q('[data-study-rule]'),
    spec: q('[data-study-spec]'),
    data: q('[data-study-data]'),
    tag: q('[data-study-tag]'),
    poster: q<HTMLImageElement>('[data-study-poster]'),
    sprite: q('[data-study-sprite]'),
  }
  const openButtons = o.subjects.map((s) => Array.from(s.section.querySelectorAll<HTMLButtonElement>(`[${s.openAttr}]`)))
  openButtons.flat().forEach((b) => (b.hidden = false))

  let subject: DialogSubject | null = null
  let opener: HTMLElement | null = null
  let pushed = false
  let tween: gsap.core.Tween | null = null
  let drag: { id: number; x: number; y: number; t: number } | null = null
  let vel = { yaw: 0, pitch: 0 }
  let closing = false

  const ov = () => subject?.overlay ?? null
  const byKey = (key: string) => o.subjects.find((s) => s.key === key) ?? null

  const setView = (v: number) => {
    const s = ov()
    if (!s) return
    s.view = v
    views.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.view) === v)))
  }

  const open = (key: string, i: number, from: HTMLElement | null) => {
    const sub = byKey(key)
    if (!sub || d.open || i < 0 || i >= sub.ids.length) return
    // A blend back from the other subject may still be running.
    if (subject && subject !== sub) {
      tween?.kill()
      subject.overlay.t = 0
      subject.overlay.open = false
      subject.select(-1)
    }
    subject = sub
    closing = false
    opener = from ?? sub.section.querySelector<HTMLElement>(`[${sub.openAttr}="${i}"]`)
    const live = o.live()
    fill.poster.hidden = true
    fill.sprite.hidden = true
    sub.render(i, fill, live)
    d.classList.toggle('is-poster', !live)
    hint.hidden = !live
    view.tabIndex = live ? 0 : -1
    view.setAttribute('aria-label', sub.viewerLabel)
    views.forEach((b) => (b.hidden = Number(b.dataset.view) >= sub.views))
    Object.assign(sub.overlay, { open: true, yaw: 0, pitch: 0.32, zoom: 1 })
    sub.select(i)
    setView(0)
    vel = { yaw: 0, pitch: 0 }
    o.scroller?.lenis.stop()
    root.classList.add('study-open')
    // Opened by pointer, popstate or deep link (no opener): focus goes to the viewer
    // without a ring until a key is pressed. Keyboard opens keep the ring.
    d.classList.toggle('is-quiet-focus', from === null)
    d.showModal()
    ;(live ? view : q<HTMLElement>('[data-study-close]')).focus({ preventScroll: true })
    const hash = `#${sub.key}/${sub.ids[i]}`
    if (location.hash !== hash) {
      history.pushState({ study: hash }, '', hash)
      pushed = true
    }
    tween?.kill()
    tween = gsap.to(sub.overlay, { t: 1, duration: live ? 1.1 : 0, ease: 'power3.inOut' })
  }

  /** Close the dialog and blend the camera back; the URL has already been handled. */
  const finish = () => {
    const sub = subject
    if (!d.open || closing || !sub) return
    closing = true
    d.close()
    sub.overlay.open = false
    sub.overlay.hover = false
    root.classList.remove('study-open')
    o.scroller?.lenis.start()
    tween?.kill()
    tween = gsap.to(sub.overlay, {
      t: 0,
      duration: o.live() ? 0.8 : 0,
      ease: 'power3.inOut',
      onComplete: () => {
        sub.select(-1)
        closing = false
      },
    })
    const target = opener?.isConnected && !opener.closest('[hidden], [inert]') ? opener : null
    target?.focus({ preventScroll: true })
    opener = null
  }

  const ownHash = () => {
    const m = HASH.exec(location.hash)
    return !!m && !!subject && m[1] === subject.key
  }

  const close = () => {
    if (!d.open || !subject) return
    if (pushed && ownHash()) {
      pushed = false
      history.back() // popstate finishes
      return
    }
    pushed = false
    if (ownHash()) history.replaceState(history.state, '', `#${subject.section.id}`)
    finish()
  }

  const fromHash = () => {
    const m = HASH.exec(location.hash)
    const sub = m ? byKey(m[1]) : null
    const i = sub ? sub.ids.indexOf(m![2]) : -1
    return sub && i >= 0 ? { sub, i } : null
  }

  const onPop = () => {
    const h = fromHash()
    if (h && !d.open) {
      open(h.sub.key, h.i, null)
      pushed = false
    } else if (!h && d.open) {
      pushed = false
      finish()
    }
  }

  const onCancel = (e: Event) => {
    e.preventDefault()
    close()
  }

  const onClick = (e: MouseEvent) => {
    const t = e.target as Element
    for (const s of o.subjects) {
      const b = t.closest<HTMLButtonElement>(`[${s.openAttr}]`)
      if (b && s.section.contains(b)) {
        open(s.key, Number(b.getAttribute(s.openAttr)), b)
        return
      }
    }
    if (!d.open) return
    if (t.closest('[data-study-close]')) close()
    const v = t.closest<HTMLButtonElement>('[data-view]')
    if (v) setView(Number(v.dataset.view))
  }

  // ── Orbit: drag with inertia, arrows, +/−, wheel ──
  const onDown = (e: PointerEvent) => {
    if (!o.live() || e.button !== 0) return
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() }
    vel = { yaw: 0, pitch: 0 }
    view.setPointerCapture(e.pointerId)
    view.classList.add('is-dragging')
  }
  const onMove = (e: PointerEvent) => {
    const s = ov()
    if (!drag || !s || e.pointerId !== drag.id) return
    const now = performance.now()
    const dx = e.clientX - drag.x
    const dy = e.clientY - drag.y
    if (s.view !== 0 && Math.hypot(dx, dy) > 4) setView(0)
    const dts = Math.max((now - drag.t) / 1000, 1e-3)
    const dyaw = -dx * 0.0065
    const dpitch = dy * 0.0045
    s.yaw += dyaw
    s.pitch = Math.min(MAX_PITCH, Math.max(MIN_PITCH, s.pitch + dpitch))
    vel = { yaw: vel.yaw * 0.5 + (dyaw / dts) * 0.5, pitch: vel.pitch * 0.5 + (dpitch / dts) * 0.5 }
    drag = { id: drag.id, x: e.clientX, y: e.clientY, t: now }
  }
  const onUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return
    if (view.hasPointerCapture(e.pointerId)) view.releasePointerCapture(e.pointerId)
    drag = null
    view.classList.remove('is-dragging')
  }
  const zoom = (f: number) => {
    const s = ov()
    if (s) s.zoom = Math.min(1.7, Math.max(0.55, s.zoom * f))
  }
  const onKey = (e: KeyboardEvent) => {
    const s = ov()
    if (!o.live() || !s) return
    const step = e.shiftKey ? 0.4 : 0.15
    switch (e.key) {
      case 'ArrowLeft':
        s.yaw += step
        break
      case 'ArrowRight':
        s.yaw -= step
        break
      case 'ArrowUp':
        s.pitch = Math.min(MAX_PITCH, s.pitch + step * 0.6)
        break
      case 'ArrowDown':
        s.pitch = Math.max(MIN_PITCH, s.pitch - step * 0.6)
        break
      case '+':
      case '=':
        zoom(1 / 1.15)
        break
      case '-':
      case '_':
        zoom(1.15)
        break
      case 'Home':
        Object.assign(s, { yaw: 0, pitch: 0.32, zoom: 1 })
        break
      default:
        return
    }
    e.preventDefault()
    if (s.view !== 0) setView(0)
  }
  const onEnter = () => {
    const s = ov()
    if (s) s.hover = o.live()
  }
  const onLeave = () => {
    const s = ov()
    if (s) s.hover = false
  }
  const onWheel = (e: WheelEvent) => {
    if (!o.live()) return
    e.preventDefault()
    zoom(Math.exp(Math.max(-1, Math.min(1, e.deltaY / 400)) * 0.35))
  }

  const inertia = (_t: number, deltaMs: number) => {
    const s = ov()
    if (!d.open || drag || !s) return
    const dt = Math.min(deltaMs / 1000, 0.1)
    if (Math.abs(vel.yaw) + Math.abs(vel.pitch) < 1e-3) return
    s.yaw += vel.yaw * dt
    s.pitch = Math.min(MAX_PITCH, Math.max(MIN_PITCH, s.pitch + vel.pitch * dt))
    const k = Math.exp(-dt * 4)
    vel.yaw *= k
    vel.pitch *= k
  }

  const onAnyKey = () => d.classList.remove('is-quiet-focus')

  document.addEventListener('click', onClick)
  d.addEventListener('cancel', onCancel)
  d.addEventListener('keydown', onAnyKey)
  window.addEventListener('popstate', onPop)
  view.addEventListener('pointerdown', onDown)
  view.addEventListener('pointermove', onMove)
  view.addEventListener('pointerup', onUp)
  view.addEventListener('pointercancel', onUp)
  view.addEventListener('keydown', onKey)
  view.addEventListener('wheel', onWheel, { passive: false })
  view.addEventListener('pointerenter', onEnter)
  view.addEventListener('pointerleave', onLeave)
  gsap.ticker.add(inertia)

  return {
    open,
    close,
    destroy: () => {
      gsap.ticker.remove(inertia)
      document.removeEventListener('click', onClick)
      d.removeEventListener('cancel', onCancel)
      d.removeEventListener('keydown', onAnyKey)
      window.removeEventListener('popstate', onPop)
      view.removeEventListener('pointerdown', onDown)
      view.removeEventListener('pointermove', onMove)
      view.removeEventListener('pointerup', onUp)
      view.removeEventListener('pointercancel', onUp)
      view.removeEventListener('keydown', onKey)
      view.removeEventListener('wheel', onWheel)
      view.removeEventListener('pointerenter', onEnter)
      view.removeEventListener('pointerleave', onLeave)
      tween?.kill()
      if (d.open) d.close()
      root.classList.remove('study-open')
      for (const s of o.subjects) {
        Object.assign(s.overlay, { open: false, t: 0, view: 0, yaw: 0, pitch: 0.32, zoom: 1, hover: false })
        s.select(-1)
      }
      openButtons.flat().forEach((b) => (b.hidden = true))
    },
  }
}

/**
 * #<key>/<id> on load: bring the item into view inside its pin, then open it. Returns a
 * cancel.
 */
export function openDeepLink(dialog: StudyDialog, subjects: DialogSubject[], scroller: Scroller | null): () => void {
  const m = HASH.exec(location.hash)
  const sub = m ? subjects.find((s) => s.key === m[1]) : undefined
  const i = sub ? sub.ids.indexOf(m![2]) : -1
  if (!sub || i < 0) return () => {}
  const id = sub.ids[i]
  let cancelled = false
  const frame = () => new Promise((r) => requestAnimationFrame(() => r(undefined)))
  const go = async () => {
    // Pins must be measured (fonts in, ScrollTrigger refreshed, Lenis aware of the
    // final page height) or the jump is clamped short of the section.
    await document.fonts?.ready
    await frame()
    if (cancelled) return
    ScrollTrigger.refresh()
    scroller?.lenis.resize()
    await frame()
    if (cancelled) return
    const y = sub.scrollFor?.(id) ?? null
    if (scroller && y !== null) {
      scroller.lenis.scrollTo(y, { immediate: true, force: true })
      if (Math.abs(window.scrollY - y) > 2) window.scrollTo(0, y)
    } else {
      document.getElementById(id)?.scrollIntoView({ behavior: 'auto' })
    }
    // Let the pin and the layer settle on the item before the camera leaves it.
    window.setTimeout(() => {
      if (!cancelled) dialog.open(sub.key, i, null)
    }, 500)
  }
  const start = () => window.setTimeout(() => void go(), 60)
  if (document.readyState === 'complete') start()
  else window.addEventListener('load', start, { once: true })
  return () => {
    cancelled = true
  }
}
