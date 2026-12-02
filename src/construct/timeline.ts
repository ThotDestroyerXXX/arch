import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { state } from '../state'
import { CHAPTERS, FINALE, INTRO, INVERT } from './schedule'

export interface ConstructTimelineOptions {
  section: HTMLElement
  pin: HTMLElement
  words: HTMLElement[]
  lede: HTMLElement
  chapterTexts: HTMLElement[]
  finale: HTMLElement
}

export interface ConstructTimeline {
  /**
   * Scroll position (px) for an in-pin anchor: the section (heading fully in) or a chapter
   * (its drawing complete). Null for anything else.
   */
  scrollFor: (id: string) => number | null
  kill: () => void
}

/** Main pin: six screens. Progress units line up with src/construct/schedule.ts. */
const PIN_LENGTH = '+=600%'

/**
 * Three triggers on #construction:
 * - active: the section is anywhere near the viewport (the layer draws only then);
 * - release (one screen, while the hero scrolls away): the corridor collapses onto the
 *   elevation plane and hands over to the drawings, and the heading rises as they land;
 * - main (pinned, six screens): drives state.construct.progress and the text, and turns
 *   the lights back on at the end.
 */
export function createConstructTimeline(o: ConstructTimelineOptions): ConstructTimeline {
  const c = state.construct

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
  // Text starts hidden (CSS); these set the from-states explicitly for scrubbing back.
  gsap.set(o.words, { yPercent: 120 })
  gsap.set([o.lede, ...o.chapterTexts, o.finale], { opacity: 0, y: 24 })

  // Heading word by word (finishes exactly as the pin starts), then the lede.
  const lazy = { immediateRender: false }
  release
    .to(c, { flatten: 1, duration: 0.85, ease: 'power2.inOut' }, 0)
    .to(c, { handoff: 1, duration: 0.3, ease: 'power1.inOut' }, 0.7)
    .fromTo(o.words, { yPercent: 120 }, { yPercent: 0, duration: 0.3, stagger: 0.05, ease: 'power3.out', ...lazy }, 0.55)
    .fromTo(o.lede, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.2, ease: 'power2.out', ...lazy }, 0.8)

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
  tl.to(c, { progress: 1, duration: 1 }, 0)

  // Heading holds through the intro, then leaves as the first chapter begins.
  tl.fromTo(o.words, { yPercent: 0 }, { yPercent: -125, duration: 0.018, stagger: 0.004, ease: 'power2.in', ...lazy }, INTRO.end - 0.014)
    .fromTo(o.lede, { opacity: 1, y: 0 }, { opacity: 0, y: -16, duration: 0.014, ease: 'power1.in', ...lazy }, INTRO.end - 0.014)

  // Chapter text: in as the chapter starts drawing, out only as it hands over.
  CHAPTERS.forEach((ch, i) => {
    const el = o.chapterTexts[i]
    tl.to(el, { opacity: 1, y: 0, duration: 0.022, ease: 'power2.out' }, ch.start + 0.012)
    tl.to(el, { opacity: 0, y: -16, duration: 0.01, ease: 'power1.in' }, ch.end - 0.006)
  })

  tl.to(o.finale, { opacity: 1, y: 0, duration: 0.02, ease: 'power2.out' }, FINALE.start + 0.02)
    .to(c, { invert: 1, duration: INVERT.end - INVERT.start, ease: 'power1.inOut' }, INVERT.start)

  const main = tl.scrollTrigger as ScrollTrigger

  // After the pin, the drawing leaves with the page instead of staying fixed.
  const exit = ScrollTrigger.create({
    trigger: o.section,
    start: 'bottom bottom',
    end: 'bottom top',
    onUpdate: (self) => {
      c.scrollOut = self.progress * (self.end - self.start)
    },
    onLeaveBack: () => {
      c.scrollOut = 0
    },
  })

  // After the pin, so 'bottom top' includes the pin spacing.
  const active = ScrollTrigger.create({
    trigger: o.section,
    start: 'top bottom',
    end: 'bottom top',
    onToggle: (self) => {
      c.active = self.isActive
    },
  })

  return {
    scrollFor: (id) => {
      const at = (f: number) => main.start + (main.end - main.start) * f
      if (id === o.section.id) return at(INTRO.start + 0.02)
      const ch = CHAPTERS.find((x) => x.id === id)
      // Drawing all but complete, text still fully in.
      return ch ? at(ch.start + (ch.end - ch.start) * 0.955) : null
    },
    kill: () => {
      active.kill()
      exit.kill()
      release.scrollTrigger?.kill(true)
      release.kill()
      main.kill(true)
      tl.kill()
      Object.assign(c, { active: false, flatten: 0, handoff: 0, progress: 0, invert: 0, scrollOut: 0 })
      gsap.set([...o.words, o.lede, ...o.chapterTexts, o.finale], { clearProps: 'transform,opacity' })
    },
  }
}
