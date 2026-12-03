import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import type { Scroller } from '../scroll/lenis'
import { state } from '../state'
import { CARDS } from './content'
import { B, HOLD, PULL, duskAt } from './schedule'
import { stopAtProgress } from './frame'

export interface AboutTimelineOptions {
  section: HTMLElement
  pin: HTMLElement
  scroller: Scroller
  /** Heading block: the release brings the title and lede in, the pull-out takes it out. */
  head: HTMLElement
  title: HTMLElement
  lede: HTMLElement
  hud: HTMLElement
  caption: HTMLElement
  /** The Index's HUD, caption and arch labels: they fade as About takes the sheet over. */
  indexChrome: HTMLElement[]
}

export interface AboutTimeline {
  /** Scroll position (px) for #about and #about-l01…05 (their tour stops). */
  scrollFor: (id: string) => number | null
  at: (p: number) => number
  kill: () => void
}

/** Main pin: nine screens. */
const PIN_LENGTH = '+=900%'
/** Scrolling that stops this close to the hold (progress units) settles into it. */
const SNAP_BAND = 0.035

/**
 * Triggers on #about:
 * - active: anywhere near the viewport (the layer draws only then);
 * - release (one screen, the Index's exit): the Index's folded sheet stays put and hands
 *   over (state.about.handoff), the heading rises;
 * - main (pinned): drives state.about.progress and the dusk, the heading out, the caption;
 * - exit: after the pin the section scrolls away under the footer;
 * - snap: a scroll that stops near the overview hold settles into it.
 */
export function createAboutTimeline(o: AboutTimelineOptions): AboutTimeline {
  const ab = state.about
  const lazy = { immediateRender: false }

  gsap.set(o.title, { yPercent: 110 })
  gsap.set(o.lede, { opacity: 0, y: 24 })
  gsap.set([o.hud, o.caption], { opacity: 0 })

  const release = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: {
      trigger: o.section,
      start: 'top bottom',
      end: 'top top',
      scrub: 0.6,
      invalidateOnRefresh: true,
    },
  })
  release
    .fromTo(ab, { handoff: 0 }, { handoff: 1, duration: 0.7, ease: 'power1.inOut', ...lazy }, 0.22)
    .fromTo(o.title, { yPercent: 110 }, { yPercent: 0, duration: 0.32, ease: 'power3.out', ...lazy }, 0.5)
    .fromTo(o.lede, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.2, ease: 'power2.out', ...lazy }, 0.76)
    .fromTo(o.hud, { opacity: 0 }, { opacity: 1, duration: 0.2, ...lazy }, 0.8)
  if (o.indexChrome.length) release.fromTo(o.indexChrome, { opacity: 1 }, { opacity: 0, duration: 0.25, ...lazy }, 0)

  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    // Every render of the scrubbed timeline (not every scroll event), so the dusk follows
    // the progress as it catches up.
    onUpdate: () => {
      ab.dusk = duskAt(ab.progress)
    },
    scrollTrigger: {
      trigger: o.section,
      start: 'top top',
      end: PIN_LENGTH,
      pin: o.pin,
      scrub: 0.8,
      anticipatePin: 1,
      invalidateOnRefresh: true,
    },
  })
  tl.to(ab, { progress: 1, duration: 1 }, 0)

  // The heading leaves as the camera pulls out; the caption narrates each beat after it
  // (its text is written by src/about/hud.ts) and gives way to the cards on the descent.
  tl.fromTo(o.head, { opacity: 1, y: 0 }, { opacity: 0, y: 48, duration: PULL.head[1] - PULL.head[0], ease: 'power2.in', ...lazy }, PULL.head[0])
  tl.fromTo(o.caption, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.015, ease: 'power2.out', ...lazy }, PULL.head[1] + 0.01)
  tl.to(o.caption, { opacity: 0, y: -12, duration: 0.012, ease: 'power1.in' }, B.tour[0] - 0.006)

  const main = tl.scrollTrigger as ScrollTrigger
  const at = (f: number) => main.start + (main.end - main.start) * f

  const exit = ScrollTrigger.create({
    trigger: o.section,
    start: 'bottom bottom',
    end: 'bottom top',
    onUpdate: (self) => {
      ab.scrollOut = self.progress * (self.end - self.start)
    },
    onLeaveBack: () => {
      ab.scrollOut = 0
    },
  })

  const active = ScrollTrigger.create({
    trigger: o.section,
    start: 'top bottom',
    end: 'bottom top',
    onToggle: (self) => {
      ab.active = self.isActive
    },
  })

  // Snap into the hold: only when the scroll has come to rest just outside it.
  const onScrollEnd = () => {
    if (!main.isActive || o.scroller.lenis.isStopped || ab.falling > 0) return
    const p = main.progress
    const lo = HOLD[0] + 0.01
    const hi = HOLD[1] - 0.01
    if (p >= lo && p <= hi) return
    if (p < lo - SNAP_BAND || p > hi + SNAP_BAND) return
    o.scroller.lenis.scrollTo(at(p < lo ? lo : hi), { duration: 0.9 })
  }
  ScrollTrigger.addEventListener('scrollEnd', onScrollEnd)

  const stops = new Map(CARDS.map((c, i) => [c.id, i]))

  return {
    at,
    scrollFor: (id) => {
      if (id === o.section.id) return at(0)
      const i = stops.get(id)
      if (i === undefined) return null
      return at(i === 4 ? Math.max(stopAtProgress(4), B.portal[1] - 0.004) : stopAtProgress(i))
    },
    kill: () => {
      ScrollTrigger.removeEventListener('scrollEnd', onScrollEnd)
      active.kill()
      exit.kill()
      release.scrollTrigger?.kill(true)
      release.kill()
      main.kill(true)
      tl.kill()
      Object.assign(ab, { active: false, progress: 0, scrollOut: 0, handoff: 0, hold: false, dusk: 0, cutHold: 0 })
      const els = [o.head, o.title, o.lede, o.hud, o.caption, ...o.indexChrome]
      gsap.set(els, { clearProps: 'transform,opacity' })
    },
  }
}

