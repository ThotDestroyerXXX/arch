import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import type { Scroller } from '../scroll/lenis'
import { state } from '../state'
import { ARCHES } from './content'
import { B, HOLD_AT, TILE } from './schedule'

export interface IndexTimelineOptions {
  section: HTMLElement
  pin: HTMLElement
  scroller: Scroller
  /** Heading block: the release brings its words and lede in, the tile beat takes it out. */
  head: HTMLElement
  words: HTMLElement[]
  lede: HTMLElement
  hud: HTMLElement
  caption: HTMLElement
  /** Work's plan figure (labels, caption), HUD and rail: they fade as the Index takes the
   *  sheet over (Work's pin scrolls up underneath the header meanwhile). */
  workChrome: HTMLElement[]
}

export interface IndexTimeline {
  /** Scroll position (px) for #index and #a-01…24 (the catalogue hold). */
  scrollFor: (id: string) => number | null
  at: (p: number) => number
  kill: () => void
}

/** Main pin: eight screens. */
const PIN_LENGTH = '+=800%'
/** Scrolling that stops this close to the hold (progress units) settles into it. */
const SNAP_BAND = 0.045

/**
 * Triggers on #index:
 * - active: anywhere near the viewport (the layer draws only then);
 * - release (one screen, the same one as Work's exit): Work's plan stays put and hands
 *   its sheet over (state.index.handoff), the heading rises word by word;
 * - main (pinned): drives state.index.progress, the heading out, the beat caption;
 * - exit: after the pin the folded sheet scrolls away with the page;
 * - snap: a scroll that stops near the catalogue hold settles into it.
 */
export function createIndexTimeline(o: IndexTimelineOptions): IndexTimeline {
  const ix = state.index
  const lazy = { immediateRender: false }

  gsap.set(o.words, { yPercent: 120 })
  gsap.set(o.lede, { opacity: 0, y: 24 })
  gsap.set([o.hud], { opacity: 0 })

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
    .fromTo(ix, { handoff: 0 }, { handoff: 1, duration: 0.7, ease: 'power1.inOut', ...lazy }, 0.22)
    .fromTo(o.words, { yPercent: 120 }, { yPercent: 0, duration: 0.3, stagger: 0.06, ease: 'power3.out', ...lazy }, 0.5)
    .fromTo(o.lede, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.2, ease: 'power2.out', ...lazy }, 0.78)
    .fromTo(o.hud, { opacity: 0 }, { opacity: 1, duration: 0.2, ...lazy }, 0.8)
  if (o.workChrome.length) release.fromTo(o.workChrome, { opacity: 1 }, { opacity: 0, duration: 0.25, ...lazy }, 0)

  const tl = gsap.timeline({
    defaults: { ease: 'none' },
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
  tl.to(ix, { progress: 1, duration: 1 }, 0)

  // The heading leaves as the sheet tiles out; the caption narrates each beat after it
  // (its text is written by src/index/hud.ts).
  tl.fromTo(o.head, { opacity: 1, y: 0 }, { opacity: 0, y: 48, duration: TILE.head[1] - TILE.head[0], ease: 'power2.in', ...lazy }, TILE.head[0])
  tl.fromTo(o.caption, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.02, ease: 'power2.out', ...lazy }, B.rise[0] + 0.02)
  tl.to(o.caption, { opacity: 0, y: -12, duration: 0.012, ease: 'power1.in' }, B.hold[0] - 0.016)
  tl.to(o.caption, { opacity: 1, y: 0, duration: 0.015, ease: 'power2.out' }, B.fold[0] + 0.01)

  const main = tl.scrollTrigger as ScrollTrigger
  const at = (f: number) => main.start + (main.end - main.start) * f

  const exit = ScrollTrigger.create({
    trigger: o.section,
    start: 'bottom bottom',
    end: 'bottom top',
    onUpdate: (self) => {
      ix.scrollOut = self.progress * (self.end - self.start)
    },
    onLeaveBack: () => {
      ix.scrollOut = 0
    },
  })

  const active = ScrollTrigger.create({
    trigger: o.section,
    start: 'top bottom',
    end: 'bottom top',
    onToggle: (self) => {
      ix.active = self.isActive
    },
  })

  // Snap into the hold: only when the scroll has come to rest just outside it.
  const onScrollEnd = () => {
    if (!main.isActive || ix.overlay.open || o.scroller.lenis.isStopped) return
    const p = main.progress
    const lo = B.hold[0] + 0.012
    const hi = B.hold[1] - 0.012
    if (p >= lo && p <= hi) return
    if (p < lo - SNAP_BAND || p > hi + SNAP_BAND) return
    o.scroller.lenis.scrollTo(at(p < lo ? lo : hi), { duration: 0.9 })
  }
  ScrollTrigger.addEventListener('scrollEnd', onScrollEnd)

  const ids = new Set(ARCHES.map((a) => a.id))

  return {
    at,
    scrollFor: (id) => {
      if (id === o.section.id) return at(0)
      return ids.has(id) ? at(HOLD_AT) : null
    },
    kill: () => {
      ScrollTrigger.removeEventListener('scrollEnd', onScrollEnd)
      active.kill()
      exit.kill()
      release.scrollTrigger?.kill(true)
      release.kill()
      main.kill(true)
      tl.kill()
      Object.assign(ix, { active: false, progress: 0, scrollOut: 0, handoff: 0, hold: false })
      const els = [o.head, ...o.words, o.lede, o.hud, o.caption, ...o.workChrome]
      gsap.set(els, { clearProps: 'transform,opacity' })
    },
  }
}
