import { gsap } from 'gsap'
import type { Stage } from '../gl/Stage'
import { state } from '../state'

export interface IntroOptions {
  /** Resolves once three.js has loaded (or null when WebGL is unavailable). */
  corridor: Promise<Stage | null>
  chars: HTMLElement[]
  counter: HTMLElement
  reveal: HTMLElement[]
  onComplete: () => void
}

export interface IntroHandle {
  skip: () => void
  kill: () => void
}

const SKIP_EVENTS = ['wheel', 'keydown', 'pointerdown', 'touchstart'] as const
const MIN_PRELOAD_MS = 1400

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms))

/**
 * Preloader → assembly (~3.2 s). The counter starts on the first frame and runs while
 * three.js downloads; nav, lede and CTA are never gated. Any input skips to the final state.
 */
export function playIntro({ corridor: corridorReady, chars, counter, reveal, onComplete }: IntroOptions): IntroHandle {
  const root = document.documentElement
  const intro = state.intro
  const count = { v: 0 }
  const tweens: gsap.core.Animation[] = []
  let finished = false
  let killed = false

  const writeCount = () => {
    counter.textContent = String(Math.round(count.v)).padStart(3, '0')
  }

  // Initial state — set before the corridor's first frame so the scene starts empty.
  Object.assign(intro, { draw: 0, fill: 0, extrude: 0, spread: 0, dolly: 3.2 })
  gsap.set(chars, { yPercent: 112 })
  gsap.set(reveal, { autoAlpha: 0, y: 8 })
  gsap.set(counter, { autoAlpha: 1, y: 0 })
  writeCount()
  root.classList.remove('intro-pending')

  const finalState = () => {
    Object.assign(intro, { draw: 1, fill: 1, extrude: 1, spread: 1, dolly: 0 })
    gsap.set(chars, { yPercent: 0 })
    gsap.set(reveal, { autoAlpha: 1, y: 0 })
    gsap.set(counter, { autoAlpha: 0 })
  }

  const removeSkipListeners = () => SKIP_EVENTS.forEach((type) => window.removeEventListener(type, onInput))

  const finish = () => {
    if (finished) return
    finished = true
    removeSkipListeners()
    finalState()
    onComplete()
  }

  const stopAll = () => tweens.forEach((t) => t.kill())

  function skip() {
    if (finished || killed) return
    stopAll()
    finish()
  }

  function kill() {
    killed = true
    removeSkipListeners()
    stopAll()
    finalState()
  }

  function onInput() {
    skip()
  }
  SKIP_EVENTS.forEach((type) => window.addEventListener(type, onInput, { passive: true }))

  const live = () => !finished && !killed

  // Shared tail: the type rises, then the HUD settles in.
  const typeReveal = (tl: gsap.core.Timeline, at: number) =>
    tl
      .to(chars, { yPercent: 0, duration: 0.95, ease: 'expo.out', stagger: 0.07 }, at)
      .to(reveal, { autoAlpha: 1, y: 0, duration: 0.6, ease: 'power2.out', stagger: 0.05 }, at + 0.3)

  // Counter runs immediately and holds at 86 until everything is ready.
  tweens.push(gsap.to(count, { v: 86, duration: MIN_PRELOAD_MS / 1000, ease: 'power1.out', onUpdate: writeCount }))
  const minWait = wait(MIN_PRELOAD_MS)

  void corridorReady.then((corridor) => {
    if (!live()) return

    if (!corridor) {
      // No WebGL: close the counter and reveal the type over the poster.
      void minWait.then(() => {
        if (!live()) return
        const tl = gsap.timeline({ onComplete: finish })
        tl.to(count, { v: 100, duration: 0.25, onUpdate: writeCount }, 0).to(counter, { autoAlpha: 0, duration: 0.3 }, 0.2)
        typeReveal(tl, 0.3)
        tweens.push(tl)
      })
      return
    }

    // A single arch outline draws itself while the counter runs.
    const drawn = new Promise<void>((resolve) => {
      tweens.push(gsap.to(intro, { draw: 1, duration: 1.2, ease: 'power2.inOut', onComplete: resolve }))
    })

    void Promise.all([document.fonts?.ready, corridor.compile().catch(() => undefined), minWait, drawn]).then(() => {
      if (!live()) return
      const tl = gsap.timeline({ onComplete: finish })
      tl.to(count, { v: 100, duration: 0.3, ease: 'power1.out', onUpdate: writeCount }, 0)
        .to(intro, { fill: 1, duration: 0.75, ease: 'power2.inOut' }, 0.1)
        .to(intro, { extrude: 1, duration: 0.65, ease: 'expo.out' }, 0.25)
        .to(counter, { autoAlpha: 0, y: -8, duration: 0.3, ease: 'power1.in' }, 0.4)
        .to(intro, { spread: 1, duration: 1.3, ease: 'power3.inOut' }, 0.5)
        .to(intro, { dolly: 0, duration: 1.5, ease: 'expo.inOut' }, 0.4)
      typeReveal(tl, 0.9)
      tweens.push(tl)
    })
  })

  return { skip, kill }
}
