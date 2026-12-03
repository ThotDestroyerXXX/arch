import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import type { Scroller } from '../scroll/lenis'
import { state } from '../state'
import { emitSfx } from '../work/sfx'

/** Wheel / touch travel (px) past the end of the page that fills the fall meter. */
const FALL_PX = 520
/** The meter drains when the push stops. */
const DRAIN = 0.9

export interface AboutLoopOptions {
  cover: HTMLElement
  enter: HTMLElement
  scroller: Scroller
  /** Where focus lands after the fall (the top of the page). */
  top: HTMLElement
}

/**
 * The building is a loop: at the very end of the page, pushing on (wheel or touch) fills
 * the fall meter, which the foundation portal shows by opening wider; full, you fall
 * through it — the cover takes the screen, the page jumps to the top, and the cover lifts
 * on the hero corridor. "Enter again" falls at once. Without JavaScript or with reduced
 * motion it is a plain link to #top.
 */
export function createAboutLoop(o: AboutLoopOptions): () => void {
  const ab = state.about
  let touchY = -1
  let pushing = 0
  let busy = false

  const atEnd = () => {
    const max = document.documentElement.scrollHeight - window.innerHeight
    return window.scrollY >= max - 2
  }

  const fall = () => {
    if (busy) return
    busy = true
    ab.falling = 1
    emitSfx('whoosh')
    gsap.killTweensOf(ab, 'fall')
    gsap
      .timeline({
        onComplete: () => {
          busy = false
          ab.falling = 0
        },
      })
      .to(ab, { fall: 1, duration: 0.55, ease: 'power2.in' }, 0)
      .to(o.cover, { opacity: 1, duration: 0.3, ease: 'power2.in' }, 0.3)
      .add(() => {
        o.scroller.lenis.scrollTo(0, { immediate: true, force: true })
        ScrollTrigger.update()
        // Scrubbed timelines would otherwise catch up over a second, under the cover.
        ScrollTrigger.getAll().forEach((st) => st.getTween()?.progress(1))
        ab.fall = 0
        if (window.location.hash) history.replaceState(null, '', window.location.pathname + window.location.search)
        if (!o.top.hasAttribute('tabindex')) o.top.setAttribute('tabindex', '-1')
        o.top.focus({ preventScroll: true })
      }, 0.62)
      .to(o.cover, { opacity: 0, duration: 0.7, ease: 'power2.out' }, 0.75)
  }

  const push = (dy: number) => {
    if (busy || dy <= 0 || !atEnd()) return
    pushing = 0.25
    ab.fall = Math.min(1, ab.fall + dy / FALL_PX)
    if (ab.fall >= 1) fall()
  }

  const onWheel = (e: WheelEvent) => push(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY)
  const onTouchStart = (e: TouchEvent) => {
    touchY = e.touches[0]?.clientY ?? -1
  }
  const onTouchMove = (e: TouchEvent) => {
    const y = e.touches[0]?.clientY ?? -1
    if (touchY >= 0 && y >= 0) push(touchY - y)
    touchY = y
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ' || e.key === 'End') push(FALL_PX / 4)
  }
  const onEnter = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    fall()
  }

  const tick = (_t: number, deltaMs: number) => {
    if (busy || ab.fall <= 0) return
    pushing -= deltaMs / 1000
    if (pushing <= 0) ab.fall = Math.max(0, ab.fall - (deltaMs / 1000) * DRAIN)
  }

  window.addEventListener('wheel', onWheel, { passive: true })
  window.addEventListener('touchstart', onTouchStart, { passive: true })
  window.addEventListener('touchmove', onTouchMove, { passive: true })
  window.addEventListener('keydown', onKey)
  o.enter.addEventListener('click', onEnter)
  gsap.ticker.add(tick)

  return () => {
    gsap.ticker.remove(tick)
    window.removeEventListener('wheel', onWheel)
    window.removeEventListener('touchstart', onTouchStart)
    window.removeEventListener('touchmove', onTouchMove)
    window.removeEventListener('keydown', onKey)
    o.enter.removeEventListener('click', onEnter)
    gsap.set(o.cover, { clearProps: 'opacity' })
    ab.fall = 0
    ab.falling = 0
  }
}
