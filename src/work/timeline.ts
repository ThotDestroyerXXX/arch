import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { state } from '../state'
import { FLOORS, W } from './schedule'

export interface WorkTimelineOptions {
  section: HTMLElement
  pin: HTMLElement
  /** Heading block: the release brings its words and lede in, the pin takes the block out. */
  head: HTMLElement
  words: HTMLElement[]
  lede: HTMLElement
  floorTexts: HTMLElement[]
  caption: HTMLElement
  labels: HTMLElement[]
}

export interface WorkTimeline {
  /** Scroll position (px) for #work and #st-01…04 (the study built, text in). */
  scrollFor: (id: string) => number | null
  /** Pin progress → scroll position (px). */
  at: (p: number) => number
  kill: () => void
}

/** Main pin: seven screens, about 1.5 per floor. */
const PIN_LENGTH = '+=700%'

/**
 * Triggers on #work, as in the construction section:
 * - active: the section is anywhere near the viewport (the layer draws only then);
 * - release (one screen): the heading rises word by word over the bone ground;
 * - main (pinned): drives state.work.progress, the floor text and the plan caption;
 * - exit: after the pin the plan sheet scrolls away with the page.
 */
export function createWorkTimeline(o: WorkTimelineOptions): WorkTimeline {
  const w = state.work
  const lazy = { immediateRender: false }

  gsap.set(o.words, { yPercent: 120 })
  gsap.set([o.lede, ...o.floorTexts, o.caption], { opacity: 0, y: 24 })
  gsap.set(o.labels, { opacity: 0 })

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
    .fromTo(o.words, { yPercent: 120 }, { yPercent: 0, duration: 0.3, stagger: 0.06, ease: 'power3.out', ...lazy }, 0.5)
    .fromTo(o.lede, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.2, ease: 'power2.out', ...lazy }, 0.78)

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
  tl.to(w, { progress: 1, duration: 1 }, 0)

  // The heading drops away with the iris. Its own block, not the words: the release may
  // still be catching up after a jump, and must never write over this.
  tl.fromTo(o.head, { opacity: 1, y: 0 }, { opacity: 0, y: 48, duration: 0.014, ease: 'power2.in', ...lazy }, W.Iris[0] + 0.002)

  // Floor text: in as the study completes, out as the next transition begins.
  FLOORS.forEach((f, i) => {
    const el = o.floorTexts[i]
    tl.to(el, { opacity: 1, y: 0, duration: 0.014, ease: 'power2.out' }, f.hold[0] - 0.012)
    tl.to(el, { opacity: 0, y: -16, duration: 0.008, ease: 'power1.in' }, f.hold[1] - 0.002)
  })

  tl.to(o.caption, { opacity: 1, y: 0, duration: 0.012, ease: 'power2.out' }, W.Plan[0] + 0.006)
    .to(o.labels, { opacity: 1, duration: 0.01, stagger: 0.003 }, W.Plan[0] + 0.01)

  const main = tl.scrollTrigger as ScrollTrigger

  const exit = ScrollTrigger.create({
    trigger: o.section,
    start: 'bottom bottom',
    end: 'bottom top',
    onUpdate: (self) => {
      w.scrollOut = self.progress * (self.end - self.start)
    },
    onLeaveBack: () => {
      w.scrollOut = 0
    },
  })

  const active = ScrollTrigger.create({
    trigger: o.section,
    start: 'top bottom',
    end: 'bottom top',
    onToggle: (self) => {
      w.active = self.isActive
    },
  })

  const at = (f: number) => main.start + (main.end - main.start) * f

  return {
    at,
    scrollFor: (id) => {
      if (id === o.section.id) return at(0)
      const f = FLOORS.find((x) => x.id === id)
      return f ? at(f.hold[0] + (f.hold[1] - f.hold[0]) * 0.35) : null
    },
    kill: () => {
      active.kill()
      exit.kill()
      release.scrollTrigger?.kill(true)
      release.kill()
      main.kill(true)
      tl.kill()
      Object.assign(w, { active: false, progress: 0, scrollOut: 0 })
      gsap.set([o.head, ...o.words, o.lede, ...o.floorTexts, o.caption, ...o.labels], { clearProps: 'transform,opacity' })
    },
  }
}
