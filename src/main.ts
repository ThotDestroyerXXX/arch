import '@fontsource-variable/jetbrains-mono'
import 'lenis/dist/lenis.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/hero.css'
import './styles/construct.css'

import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { createConstructHud } from './construct/hud'
import { CHAPTERS } from './construct/schedule'
import { createConstructTimeline } from './construct/timeline'
import type { Stage } from './gl/Stage'
import { supportsWebGL2 } from './gl/support'
import { createCursor } from './hero/cursor'
import { fitTitle } from './hero/fitText'
import { createHud } from './hero/hud'
import { playIntro } from './hero/intro'
import { createFlyThrough } from './hero/scroll'
import { createSound } from './hero/sound'
import { splitLetters, splitWords } from './hero/splitLetters'
import { bindAnchors } from './scroll/anchors'
import { createScroller } from './scroll/lenis'
import { state } from './state'
import { createTheme } from './ui/theme'

declare global {
  interface Window {
    __archPosterReady?: boolean
  }
}

gsap.registerPlugin(ScrollTrigger)
ScrollTrigger.config({ ignoreMobileResize: true })

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
const finePointer = window.matchMedia('(pointer: fine)')
/** ?poster → hero frame; ?poster=construct-N → chapter N's finished drawing (1–4). */
const posterParam = new URLSearchParams(window.location.search).get('poster')

function $(selector: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(selector)
  if (!el) throw new Error(`Missing ${selector}`)
  return el
}

/** Lazy-loads three.js only when it will actually be used: the shared stage + hero corridor. */
async function createStage(host: HTMLElement, sections: HTMLElement[]): Promise<Stage | null> {
  const root = document.documentElement
  try {
    const [{ Stage }, { CorridorLayer }] = await Promise.all([
      import('./gl/Stage'),
      import('./gl/corridor/CorridorLayer'),
    ])
    const stage = new Stage({
      host,
      sections,
      coarse: !finePointer.matches,
      onContextLost: () => root.classList.add('gl-fallback'),
      onContextRestored: () => root.classList.remove('gl-fallback'),
    })
    stage.add(new CorridorLayer(stage.coarse))
    return stage
  } catch (err) {
    console.warn('[ARCH] WebGL unavailable, using poster.', err)
    return null
  }
}

/** The construction drawings: a second small chunk, compiled before they're ever drawn. */
async function addConstructLayer(stage: Stage): Promise<void> {
  const { ConstructLayer } = await import('./gl/construct/ConstructLayer')
  stage.add(new ConstructLayer(stage.coarse))
  await stage.compile()
}

function resetState(): void {
  state.idleTravel = 0
  state.morphBase = 0
  state.dark = 0
  Object.assign(state.bend, { x: 0, y: 0 })
  Object.assign(state.intro, { draw: 1, fill: 1, extrude: 1, spread: 1, dolly: 0 })
  Object.assign(state.construct, { active: false, flatten: 0, handoff: 0, progress: 0, invert: 0, scrollOut: 0, solo: -1 })
}

function boot(): () => void {
  const root = document.documentElement
  const cleanups: Array<() => void> = []
  let cancelled = false
  const dispose = () => {
    cancelled = true
    cleanups.reverse().forEach((fn) => fn())
    cleanups.length = 0
    root.classList.remove('gl-fallback', 'gl-ready', 'poster-mode', 'construct-live')
  }

  resetState()

  const hero = $('#hero')
  const glHost = $('[data-gl]')
  const title = $('.hero__title')
  const titleVisual = $('[data-title]')
  const hudRoot = $('[data-hud]')
  const content = $('[data-hero-content]')
  const counter = $('[data-counter]')
  const soundButton = $('[data-sound-toggle]') as HTMLButtonElement
  const reveal = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'))
  const construct = $('[data-construct]')
  const glSections = [hero, construct]

  const split = splitLetters(titleVisual)
  cleanups.push(split.revert)
  cleanups.push(fitTitle(title, titleVisual))
  cleanups.push(createSound(soundButton))

  const webgl = supportsWebGL2()

  // ── Reduced motion: final states, posters, native scroll. No WebGL, no Lenis. ──
  if (reducedMotion.matches) {
    root.classList.remove('intro-pending')
    root.classList.add('gl-fallback')
    cleanups.push(bindAnchors(null))
    cleanups.push(createTheme('static', construct))
    return dispose
  }

  // ── Poster capture: one deterministic frame, overlay hidden ──
  if (posterParam !== null) {
    root.classList.remove('intro-pending')
    root.classList.add('poster-mode')
    const chapter = /^construct-([1-4])$/.exec(posterParam)
    void (webgl ? createStage(glHost, glSections) : Promise.resolve(null)).then(async (stage) => {
      if (!stage || cancelled) return stage?.dispose()
      cleanups.push(() => stage.dispose())
      root.classList.add('gl-ready')
      if (chapter) {
        const ch = CHAPTERS[Number(chapter[1]) - 1]
        state.dark = 1
        Object.assign(state.construct, {
          active: true,
          flatten: 1,
          handoff: 1,
          solo: ch.index,
          progress: ch.start + (ch.end - ch.start) * 0.985,
        })
        await addConstructLayer(stage)
      } else {
        state.idleTravel = 0.9
        state.morphBase = 1.62
        Object.assign(state.bend, { x: 0.22, y: 0.04 })
      }
      await Promise.all([document.fonts.ready, stage.compile()])
      stage.renderStill()
      requestAnimationFrame(() => {
        stage.renderStill()
        window.__archPosterReady = true
      })
    })
    return dispose
  }

  // ── Motion system (no three.js needed yet) ──
  const scroller = createScroller()
  cleanups.push(scroller.destroy)

  const hud = createHud(hudRoot)
  cleanups.push(hud.destroy)

  if (finePointer.matches) cleanups.push(createCursor(false))

  const fly = createFlyThrough({ hero, masks: split.masks, fadeOut: [hudRoot, content] })
  cleanups.push(fly.kill)

  // Created after the hero's pin so ScrollTrigger measures it below the hero's pin spacing.
  // The construction section is pinned and drawn live only with WebGL; otherwise it
  // stays the static, illustrated version.
  let scrollFor: ((id: string) => number | null) | null = null
  if (webgl) {
    root.classList.add('construct-live')
    const words = splitWords($('[data-construct-title]'))
    cleanups.push(words.revert)
    const timeline = createConstructTimeline({
      section: construct,
      pin: $('[data-construct-pin]'),
      words: words.words,
      lede: $('[data-construct-lede]'),
      chapterTexts: Array.from(construct.querySelectorAll<HTMLElement>('[data-chapter-text]')),
      finale: $('[data-construct-finale]'),
    })
    cleanups.push(timeline.kill)
    cleanups.push(createConstructHud(construct))
    scrollFor = timeline.scrollFor
  }
  cleanups.push(createTheme(webgl ? 'live' : 'static', construct))

  // In-pin anchors (#construction, #roman…) resolve to timeline positions, not element offsets.
  cleanups.push(bindAnchors(scroller, (id) => scrollFor?.(id) ?? null))

  document.fonts?.ready.then(() => {
    if (!cancelled) ScrollTrigger.refresh()
  })

  // ── WebGL stage (lazy) — the intro's counter runs while it downloads ──
  const stageReady = (webgl ? createStage(glHost, glSections) : Promise.resolve(null)).then((stage) => {
    if (cancelled) {
      stage?.dispose()
      return null
    }
    if (!stage) {
      root.classList.add('gl-fallback')
      return null
    }
    root.classList.add('gl-ready')
    cleanups.push(() => stage.dispose())
    // First frame only after shaders are compiled, so the main thread never stalls.
    void stage.compile().finally(() => {
      if (cancelled) return
      stage.start()
      void addConstructLayer(stage).catch((err) => console.warn('[ARCH] Construction drawings unavailable.', err))
    })
    return stage
  })

  const intro = playIntro({
    corridor: stageReady,
    chars: split.chars,
    counter,
    reveal,
    onComplete: () => hud.start(),
  })
  cleanups.push(intro.kill)

  return dispose
}

if (import.meta.env.DEV) {
  // Dev-only handle for scripts/validate.mjs and debugging.
  ;(window as unknown as { __archState: typeof state }).__archState = state
}

let dispose = boot()

reducedMotion.addEventListener('change', () => {
  dispose()
  dispose = boot()
})

if (import.meta.hot) {
  import.meta.hot.dispose(() => dispose())
}
