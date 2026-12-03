import '@fontsource-variable/jetbrains-mono'
import 'lenis/dist/lenis.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/hero.css'
import './styles/construct.css'
import './styles/work.css'
import './styles/index.css'
import './styles/about.css'

import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { createConstructHud } from './construct/hud'
import { CHAPTERS } from './construct/schedule'
import { createConstructTimeline } from './construct/timeline'
import { createCatalogue } from './index/catalogue'
import { createIndexHud } from './index/hud'
import { indexSubject } from './index/overlay'
import { createIndexPointer } from './index/pointer'
import { createIndexTimeline } from './index/timeline'
import { createAboutHud } from './about/hud'
import { createAboutLoop } from './about/loop'
import { createAboutPointer } from './about/pointer'
import { createAboutTimeline } from './about/timeline'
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
import { createStudyDialog, openDeepLink } from './ui/studyDialog'
import { createTheme } from './ui/theme'
import { createWorkHud } from './work/hud'
import { workSubject } from './work/overlay'
import { createWorkPointer } from './work/pointer'
import { createWorkTimeline } from './work/timeline'

declare global {
  interface Window {
    __archPosterReady?: boolean
  }
}

gsap.registerPlugin(ScrollTrigger)
ScrollTrigger.config({ ignoreMobileResize: true })

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
const finePointer = window.matchMedia('(pointer: fine)')
/**
 * ?poster → hero frame; ?poster=construct-N → chapter N's finished drawing (1–4);
 * ?poster=work-N → study N built, mid-hold (1–4); ?poster=work-plan → the plan sheet;
 * ?poster=index-plan|axo|elev → the Index sheet in that projection; ?poster=index-sprite →
 * the 6 × 4 elevation plate the static cards crop from; ?poster=about-night|about-day → the
 * section overview at night (the static poster) or by day.
 */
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

/** The descent: a third chunk, after the drawings (it reuses their stroke shaders). */
async function addWorkLayer(stage: Stage): Promise<void> {
  const { WorkLayer } = await import('./gl/work/WorkLayer')
  stage.add(new WorkLayer(stage.coarse))
  await stage.compile()
}

/** The parallèle: a fourth chunk, after Work (it reuses the stroke and concrete shaders). */
async function addIndexLayer(stage: Stage): Promise<void> {
  const { IndexLayer } = await import('./gl/index/IndexLayer')
  stage.add(new IndexLayer())
  await stage.compile()
}

/** Section A–A: a fifth chunk, after the Index (it takes the Index's sheet over). */
async function addAboutLayer(stage: Stage): Promise<void> {
  const { AboutLayer } = await import('./gl/about/AboutLayer')
  stage.add(new AboutLayer(stage.coarse))
  await stage.compile()
}

const INDEX_POSTERS: Record<string, number> = { plan: 0, axo: 1, elev: 2, sprite: 3 }
/** Section A–A's fly-back targets, per storey. */
const STOREY_TARGETS = ['top', 'construction', 'work', 'index', 'about-l05']

function resetState(): void {
  state.idleTravel = 0
  state.morphBase = 0
  state.dark = 0
  Object.assign(state.bend, { x: 0, y: 0 })
  Object.assign(state.intro, { draw: 1, fill: 1, extrude: 1, spread: 1, dolly: 0 })
  Object.assign(state.construct, { active: false, flatten: 0, handoff: 0, progress: 0, invert: 0, scrollOut: 0, solo: -1 })
  Object.assign(state.work, { active: false, progress: 0, scrollOut: 0, solo: -1, level: 0, speed: 0, cursor: '' })
  Object.assign(state.work.pointer, { lens: 0, explode: 0, spin: 0 })
  Object.assign(state.work.overlay, { open: false, study: -1, t: 0, view: 0, yaw: 0, pitch: 0.32, zoom: 1, hover: false })
  state.work.hit.valid = false
  const ix = state.index
  Object.assign(ix, { live: false, active: false, handoff: 0, progress: 0, scrollOut: 0, solo: -1, hold: false })
  Object.assign(ix, { hover: -1, select: -1, cursor: '' })
  Object.assign(ix.morph, { a: -1, b: -1, t: 0 })
  Object.assign(ix.overlay, { open: false, arch: -1, t: 0, view: 0, yaw: 0, pitch: 0.32, zoom: 1, hover: false })
  ix.solid.fill(1)
  ix.construct.fill(0)
  ix.cells.forEach((c) => (c.valid = false))
  ix.compass.active = false
  const ab = state.about
  Object.assign(ab, { live: false, active: false, handoff: 0, progress: 0, scrollOut: 0, solo: -1, hold: false, dusk: 0 })
  Object.assign(ab, { cut: 0, cutUser: 0, cutHold: 0, hover: -1, select: -1, cursor: '', fall: 0, falling: 0 })
  ab.drawer.fill(0)
  ab.cells.forEach((c) => (c.valid = false))
  ab.marks.forEach((m) => (m.valid = false))
  ab.cutMark.valid = false
}

function boot(): () => void {
  const root = document.documentElement
  const cleanups: Array<() => void> = []
  let cancelled = false
  const dispose = () => {
    cancelled = true
    cleanups.reverse().forEach((fn) => fn())
    cleanups.length = 0
    root.classList.remove('gl-fallback', 'gl-ready', 'poster-mode', 'construct-live', 'work-live', 'index-live', 'about-live', 'study-open')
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
  const work = $('[data-work]')
  const index = $('[data-index]')
  const about = $('[data-about]')
  const studyDialog = $('[data-study-dialog]') as HTMLDialogElement
  const glSections = [hero, construct, work, index, about]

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
    cleanups.push(createTheme('static', [construct, about]))
    const subjects = [workSubject(work, null), indexSubject(index, null)]
    const dialog = createStudyDialog({ dialog: studyDialog, scroller: null, live: () => false, subjects })
    cleanups.push(dialog.destroy)
    cleanups.push(createCatalogue({ section: index, live: false }))
    cleanups.push(openDeepLink(dialog, subjects, null))
    return dispose
  }

  // ── Poster capture: one deterministic frame, overlay hidden ──
  if (posterParam !== null) {
    root.classList.remove('intro-pending')
    root.classList.add('poster-mode')
    const chapter = /^construct-([1-4])$/.exec(posterParam)
    const floor = /^work-([1-4]|plan)$/.exec(posterParam)
    const sheet = /^index-(plan|axo|elev|sprite)$/.exec(posterParam)
    const section = /^about-(night|day)$/.exec(posterParam)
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
      } else if (floor) {
        // The corridor stays out (handoff done); bone ground (lights never went out).
        state.construct.handoff = 1
        Object.assign(state.work, { active: true, solo: floor[1] === 'plan' ? 4 : Number(floor[1]) - 1 })
        await addWorkLayer(stage)
      } else if (sheet) {
        state.construct.handoff = 1
        Object.assign(state.index, { active: true, live: true, handoff: 1, solo: INDEX_POSTERS[sheet[1]] })
        await addIndexLayer(stage)
      } else if (section) {
        state.construct.handoff = 1
        const night = section[1] === 'night'
        Object.assign(state.about, { active: true, live: true, handoff: 1, solo: night ? 0 : 1, dusk: night ? 0.92 : 0 })
        await addAboutLayer(stage)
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
  let workScrollFor: ((id: string) => number | null) | null = null
  let indexScrollFor: ((id: string) => number | null) | null = null
  let aboutScrollFor: ((id: string) => number | null) | null = null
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

    // Created after the construction pin, so it is measured below that pin's spacing.
    root.classList.add('work-live')
    const workWords = splitWords($('[data-work-title]'))
    cleanups.push(workWords.revert)
    const workTimeline = createWorkTimeline({
      section: work,
      pin: $('[data-work-pin]'),
      head: $('[data-work-head]'),
      words: workWords.words,
      lede: $('[data-work-lede]'),
      floorTexts: Array.from(work.querySelectorAll<HTMLElement>('[data-floor-text]')),
      caption: $('[data-plan-caption]'),
      labels: Array.from(work.querySelectorAll<HTMLElement>('[data-plan-label]')),
    })
    cleanups.push(workTimeline.kill)
    cleanups.push(createWorkHud(work))
    workScrollFor = workTimeline.scrollFor

    // Created after Work's pin. Work's plan then stays put and hands its sheet over.
    root.classList.add('index-live')
    state.index.live = true
    const indexWords = splitWords($('[data-index-title]'))
    cleanups.push(indexWords.revert)
    const indexTimeline = createIndexTimeline({
      section: index,
      pin: $('[data-index-pin]'),
      scroller,
      head: $('[data-index-head]'),
      words: indexWords.words,
      lede: $('[data-index-lede]'),
      hud: $('[data-index-hud]'),
      caption: $('[data-index-caption]'),
      workChrome: ['[data-work-plan]', '[data-work-hud]', '[data-work-rail]'].map((s) => $(s)),
    })
    cleanups.push(indexTimeline.kill)
    cleanups.push(createIndexHud(index))
    indexScrollFor = indexTimeline.scrollFor

    // Created after the Index's pin. The Index's folded sheet stays put and hands over.
    root.classList.add('about-live')
    state.about.live = true
    const aboutTimeline = createAboutTimeline({
      section: about,
      pin: $('[data-about-pin]'),
      scroller,
      head: $('[data-about-head]'),
      title: $('[data-about-title]'),
      lede: $('[data-about-lede]'),
      hud: $('[data-about-hud]'),
      caption: $('[data-about-caption]'),
      indexChrome: ['[data-index-hud]', '[data-index-caption]', '[data-index-list]'].map((s) => $(s)),
    })
    cleanups.push(aboutTimeline.kill)
    cleanups.push(createAboutHud(about, !finePointer.matches))
    aboutScrollFor = aboutTimeline.scrollFor
  }
  cleanups.push(createTheme(webgl ? 'live' : 'static', [construct, about]))

  // In-pin anchors (#construction, #roman…, #work, #st-01…) resolve to timeline positions.
  const resolve = (id: string) =>
    scrollFor?.(id) ?? workScrollFor?.(id) ?? indexScrollFor?.(id) ?? aboutScrollFor?.(id) ?? null
  cleanups.push(bindAnchors(scroller, resolve))

  // The study dialog (Work's studies, the Index's arches): live model in the stage, or a
  // poster without WebGL.
  const subjects = [workSubject(work, workScrollFor), indexSubject(index, indexScrollFor)]
  const dialog = createStudyDialog({
    dialog: studyDialog,
    scroller,
    live: () => root.classList.contains('gl-ready') && !root.classList.contains('gl-fallback'),
    subjects,
  })
  cleanups.push(dialog.destroy)
  cleanups.push(createCatalogue({ section: index, live: webgl }))
  if (webgl) {
    const coarse = !finePointer.matches
    cleanups.push(createWorkPointer({ pin: $('[data-work-pin]'), coarse, open: (i, el) => dialog.open('work', i, el) }))
    cleanups.push(
      createIndexPointer({ section: index, pin: $('[data-index-pin]'), coarse, open: (i, el) => dialog.open('index', i, el) }),
    )
    // Section A–A: a storey flies back to its section of the site; the portal loops.
    const go = (i: number) => {
      const id = STOREY_TARGETS[i]
      const y = id === 'top' ? 0 : resolve(id)
      const el = document.getElementById(id)
      if (y === null && !el) return
      scroller.lenis.scrollTo(y ?? el!, { duration: 2.4 })
    }
    cleanups.push(createAboutPointer({ section: about, pin: $('[data-about-pin]'), coarse, go }))
    cleanups.push(createAboutLoop({ cover: $('[data-about-cover]'), enter: $('[data-about-enter]'), scroller, top: $('#top') }))
  }

  document.fonts?.ready.then(() => {
    if (!cancelled) ScrollTrigger.refresh()
  })
  // #work/st-0N, #index/a-NN on load: after layout settles, land on it and open it.
  cleanups.push(openDeepLink(dialog, subjects, scroller))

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
      void addConstructLayer(stage)
        .then(() => (cancelled ? undefined : addWorkLayer(stage)))
        .then(() => (cancelled ? undefined : addIndexLayer(stage)))
        .then(() => (cancelled ? undefined : addAboutLayer(stage)))
        .catch((err) => console.warn('[ARCH] Construction drawings, work, index or about unavailable.', err))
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
