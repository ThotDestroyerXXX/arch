// End-to-end checks for the ARCH hero against the production build (run `pnpm build` first).
//
//   node scripts/validate.mjs [outDir]      (default: .validation/)
//
// Scenarios: desktop full motion (intro, keyboard, fly-through, CTA, context loss), the pinned
// construction section (chapters, HUD, rail, compass cursor, theme, lights-on, context loss),
// the Work descent (floors, HUD, rail, pointer mechanics, study overlay, deep links, plan,
// context loss, draw calls), the Index (scripts/validate-index.mjs), About
// (scripts/validate-about.mjs), mobile touch, laptops, prefers-reduced-motion, JavaScript
// disabled, WebGL disabled. Screenshots go to outDir; any failed assertion or page error
// exits non-zero.
//
// Uses the real GPU when Chromium can reach one (scrubbed timelines then run at frame rate);
// otherwise SwiftShader. Force SwiftShader with ARCH_GL=swiftshader.
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { checkIndexDeepLink, checkIndexLayouts, checkIndexLive, checkIndexTouch, checkStaticIndex } from './validate-index.mjs'
import { checkAboutLayouts, checkAboutLive, checkAboutTouch, checkStaticAbout, colophonChecks } from './validate-about.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = resolve(process.argv[2] ?? `${root}/.validation`)
const PORT = 4188
const BASE = `http://localhost:${PORT}/`
const SWIFTSHADER = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
const ANGLE = { win32: 'd3d11', darwin: 'metal' }[process.platform] ?? 'gl'
const GPU = [`--use-angle=${ANGLE}`, '--enable-gpu', '--ignore-gpu-blocklist']
// Driver chatter from software WebGL, not app errors.
const NOISE = /GPU stall|KHR_parallel_shader_compile|Blit feedback loop|GL Driver Message|WebGL-0x/

const failures = []
const results = []
const check = (name, ok, detail = '') => {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push(name)
}

function watch(page, label) {
  const errors = []
  page.on('pageerror', (e) => errors.push(`${label} pageerror: ${e.message}`))
  page.on('console', (m) => {
    if ((m.type() === 'error' || m.type() === 'warning') && !NOISE.test(m.text())) errors.push(`${label} ${m.type()}: ${m.text()}`)
  })
  return errors
}

const introDone = (page) =>
  page.waitForFunction(
    () => {
      const chars = [...document.querySelectorAll('.char')]
      const counter = document.querySelector('[data-counter]')
      return (
        chars.length === 4 &&
        chars.every((c) => new DOMMatrix(getComputedStyle(c).transform).m42 === 0) &&
        getComputedStyle(counter).visibility === 'hidden'
      )
    },
    null,
    { timeout: 30_000 },
  )

const posterVisible = (page) =>
  page.evaluate(() => {
    const img = document.querySelector('.hero__poster img')
    return !!img && getComputedStyle(document.querySelector('.hero__poster')).display !== 'none' && img.complete && img.naturalWidth > 0
  })

/** Ink margins of the giant ARCH (glyph metrics, not text boxes) + overlapping hero text blocks. */
const heroLayout = (page) =>
  page.evaluate(() => {
    const chars = [...document.querySelectorAll('.char')]
    const cs = getComputedStyle(document.querySelector('[data-title]'))
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
    const first = chars[0].getBoundingClientRect()
    const last = chars.at(-1).getBoundingClientRect()
    const inkL = first.left - ctx.measureText(chars[0].textContent).actualBoundingBoxLeft
    const inkR = last.left + ctx.measureText(chars.at(-1).textContent).actualBoundingBoxRight
    const blocks = [...document.querySelectorAll('.hud__line, .hud__row, .hero__lede, [data-cta]')]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => ({ name: el.textContent.replace(/\s+/g, ' ').trim().slice(0, 18), r: el.getBoundingClientRect() }))
    const overlaps = []
    for (let i = 0; i < blocks.length; i++)
      for (let j = i + 1; j < blocks.length; j++) {
        const a = blocks[i].r
        const b = blocks[j].r
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) overlaps.push(`${blocks[i].name} × ${blocks[j].name}`)
      }
    return { marginL: +inkL.toFixed(1), marginR: +(window.innerWidth - inkR).toFixed(1), overlaps }
  })

function checkLayout(label, layout) {
  check(
    `${label}: ARCH ink is centred (equal side margins)`,
    Math.abs(layout.marginL - layout.marginR) <= 2 && layout.marginL >= 8,
    `left ${layout.marginL}px / right ${layout.marginR}px`,
  )
  check(`${label}: HUD, lede and CTA do not overlap`, layout.overlaps.length === 0, layout.overlaps.join(', '))
}

/** Hardware WebGL if this machine exposes it to headless Chromium, else SwiftShader. */
async function pickGlArgs() {
  if (process.env.ARCH_GL === 'swiftshader') return { args: SWIFTSHADER, renderer: 'SwiftShader (forced)' }
  const probe = await chromium.launch({ args: GPU })
  try {
    const page = await probe.newPage()
    await page.setContent('<canvas></canvas>')
    const renderer = await page.evaluate(() => {
      const gl = document.querySelector('canvas').getContext('webgl2')
      const ext = gl?.getExtension('WEBGL_debug_renderer_info')
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ''
    })
    if (renderer && !/swiftshader|llvmpipe|software|basic render/i.test(renderer)) return { args: GPU, renderer }
  } catch {
    // fall through to SwiftShader
  } finally {
    await probe.close()
  }
  return { args: SWIFTSHADER, renderer: 'SwiftShader' }
}

/** Scroll to a progress of the construction pin (0–1; <0 = release, >1 = after). */
async function toProgress(page, p) {
  await page.evaluate((p) => {
    const s = document.getElementById('construction')
    window.scrollTo(0, s.getBoundingClientRect().top + window.scrollY + p * 6 * window.innerHeight)
  }, p)
  await page.waitForTimeout(1500)
  await settle(page)
}

/** Wait until scroll, HUD and theme stop changing (scrub + Lenis have caught up). */
async function settle(page, limit = 20_000) {
  let last = ''
  let same = 0
  const t0 = Date.now()
  while (Date.now() - t0 < limit && same < 3) {
    await page.waitForTimeout(350)
    const now = await page.evaluate(
      () =>
        `${Math.round(window.scrollY)}|${document.querySelector('[data-c-step]')?.textContent}|${document.querySelector('[data-c-r]')?.textContent}|${document.documentElement.dataset.theme}`,
    )
    same = now === last ? same + 1 : 0
    last = now
  }
}

/** Pairs of visible blocks whose boxes intersect. */
const overlapsOf = (page, selector) =>
  page.evaluate((selector) => {
    const blocks = [...document.querySelectorAll(selector)]
      .filter((el) => el.getClientRects().length > 0 && Number(getComputedStyle(el).opacity) > 0.05)
      .map((el) => ({ name: String(el.className || el.tagName).split(' ')[0], r: el.getBoundingClientRect() }))
    const hits = []
    for (let i = 0; i < blocks.length; i++)
      for (let j = i + 1; j < blocks.length; j++) {
        const a = blocks[i].r
        const b = blocks[j].r
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) hits.push(`${blocks[i].name} × ${blocks[j].name}`)
      }
    return hits
  }, selector)

/** Static (unpinned) construction section: chapters readable, posters loaded. */
async function checkStaticConstruct(page, label) {
  await page.evaluate(() => document.getElementById('construction').scrollIntoView())
  await page.evaluate(() =>
    Promise.all(
      [...document.querySelectorAll('#construction img')].map((img) => {
        img.loading = 'eager'
        return img.decode().catch(() => {})
      }),
    ),
  )
  await page.waitForTimeout(400)
  const env = await page.evaluate(() => ({
    live: document.documentElement.classList.contains('construct-live'),
    pinned: !!document.querySelector('#construction .pin-spacer'),
    texts: [...document.querySelectorAll('[data-chapter-text]')].map((el) => getComputedStyle(el).opacity),
    posters: [...document.querySelectorAll('#construction img')].map((img) => img.complete && img.naturalWidth > 0),
    finals: [...document.querySelectorAll('[data-read]')].map((el) => el.textContent.trim()),
  }))
  check(`${label}: construction is static (no pin, not live)`, !env.live && !env.pinned)
  check(`${label}: all four chapters visible`, env.texts.length === 4 && env.texts.every((o) => o === '1'), env.texts.join(','))
  check(`${label}: chapter posters load`, env.posters.length === 4 && env.posters.every(Boolean), env.posters.join(','))
  check(`${label}: final numbers shown`, env.finals.length === 16 && env.finals.every((t) => /\d/.test(t)), env.finals.join(' '))
}

// ── Work ──

const STUDY_IDS = ['st-01', 'st-02', 'st-03', 'st-04']
const MECHANICS = ['lens', 'explode', 'spin', 'rebar']
/** Mid-hold of each floor (src/work/schedule.ts), then the plan. */
const HOLDS = [0.21, 0.44, 0.635, 0.894]

/** Beats checked for layout collisions: [name, progress, the text block on screen]. */
const workFrames = () => [
  ['heading', 0.0, '.work__head'],
  ...STUDY_IDS.map((id, i) => [id, HOLDS[i], '.floor.is-current .floor__text']),
  ['plan', 1.0, '[data-plan-label], [data-plan-caption]'],
]

/** Scroll to a progress of the Work pin (0–1; <0 = release, >1 = after). */
async function toWork(page, p) {
  await page.evaluate((p) => {
    const s = document.getElementById('work')
    window.scrollTo(0, s.getBoundingClientRect().top + window.scrollY + p * 7 * window.innerHeight)
  }, p)
  await page.waitForTimeout(1500)
  await settleWork(page)
}

async function settleWork(page, limit = 20_000) {
  let last = ''
  let same = 0
  const t0 = Date.now()
  while (Date.now() - t0 < limit && same < 3) {
    await page.waitForTimeout(350)
    const now = await page.evaluate(
      () => `${Math.round(window.scrollY)}|${document.querySelector('[data-w-level]')?.textContent}|${document.querySelector('[data-w-op]')?.textContent}`,
    )
    same = now === last ? same + 1 : 0
    last = now
  }
}

const readWork = (page) =>
  page.evaluate(() => {
    const s = document.getElementById('work')
    const txt = (sel) => document.querySelector(sel)?.textContent.trim() ?? ''
    return {
      floor: txt('[data-w-floor]'),
      op: txt('[data-w-op]'),
      level: parseFloat(txt('[data-w-level]').replace('−', '-')),
      load: txt('[data-w-load]').replace(/\s/g, ' '),
      current: s.querySelector('.floor.is-current')?.id ?? null,
      hold: s.querySelector('.floor.is-hold')?.id ?? null,
      rail: s.querySelector('[data-w-rail].is-active')?.getAttribute('href')?.slice(1) ?? null,
      mechanic: s.dataset.mechanic ?? '',
      plan: s.classList.contains('is-plan'),
      text: [...s.querySelectorAll('[data-floor-text]')].map((el) => Number(getComputedStyle(el).opacity).toFixed(2)),
      theme: document.documentElement.dataset.theme ?? 'light',
    }
  })

/** Hover a grid of points until the cursor reads "View" (the model's screen rect). */
async function findModel(page) {
  const vp = page.viewportSize()
  for (const [fx, fy] of [[0.55, 0.45], [0.5, 0.4], [0.62, 0.5], [0.45, 0.35], [0.7, 0.4], [0.5, 0.55], [0.4, 0.5], [0.6, 0.3]]) {
    const pt = { x: Math.round(vp.width * fx), y: Math.round(vp.height * fy) }
    await page.mouse.move(pt.x, pt.y, { steps: 4 })
    await page.waitForTimeout(250)
    const label = await page.evaluate(() => document.querySelector('.cursor__label')?.textContent.trim())
    if (label === 'View') return pt
  }
  return null
}

/** WebGL draw calls per animation frame (instrumented before any script runs). */
const DRAW_COUNTER = () => {
  const d = (window.__draws = { n: 0, frames: [] })
  for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) {
    const f = WebGL2RenderingContext.prototype[k]
    WebGL2RenderingContext.prototype[k] = function (...a) {
      d.n++
      return f.apply(this, a)
    }
  }
  const tick = () => {
    d.frames.push(d.n)
    if (d.frames.length > 60) d.frames.shift()
    d.n = 0
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

/** Static (unpinned) Work section: floors readable, posters loaded, numbers final. */
async function checkStaticWork(page, label, { js = true } = {}) {
  await page.evaluate(() => document.getElementById('work').scrollIntoView())
  await page.evaluate(() =>
    Promise.all(
      [...document.querySelectorAll('#work img')].map((img) => {
        img.loading = 'eager'
        return img.decode().catch(() => {})
      }),
    ),
  )
  await page.waitForTimeout(400)
  const env = await page.evaluate(() => ({
    live: document.documentElement.classList.contains('work-live'),
    pinned: !!document.querySelector('#work .pin-spacer'),
    texts: [...document.querySelectorAll('[data-floor-text]')].map((el) => getComputedStyle(el).opacity),
    posters: [...document.querySelectorAll('#work img')].map((img) => img.complete && img.naturalWidth > 0),
    finals: [...document.querySelectorAll('#work [data-wread]')].map((el) => el.textContent.replace(/\s+/g, ' ').trim()),
    tags: [...document.querySelectorAll('#work .floor')].map((el) => /Speculative\s*·\s*unbuilt/i.test(el.textContent)),
    buttons: [...document.querySelectorAll('[data-open-study]')].map((b) => !b.hidden && b.getClientRects().length > 0),
    overflow: document.documentElement.scrollWidth > window.innerWidth,
  }))
  check(`${label}: work is static (no pin, not live)`, !env.live && !env.pinned)
  check(`${label}: all four studies visible`, env.texts.length === 4 && env.texts.every((o) => o === '1'), env.texts.join(','))
  check(`${label}: study and plan posters load`, env.posters.length === 5 && env.posters.every(Boolean), env.posters.join(','))
  check(`${label}: final study numbers shown`, env.finals.join(' ') === '14 5 800 312 3 430 48 260 9 2 510', env.finals.join(' '))
  check(`${label}: every study marked speculative · unbuilt`, env.tags.length === 4 && env.tags.every(Boolean))
  check(`${label}: "Open study" buttons ${js ? 'shown' : 'hidden without JS'}`, env.buttons.length === 4 && env.buttons.every((b) => b === js), env.buttons.join(','))
  check(`${label}: no horizontal overflow`, !env.overflow)
}

async function scrollTo(page, fraction) {
  await page.evaluate((f) => window.scrollTo(0, window.innerHeight * 2.2 * f), fraction)
  await page.waitForTimeout(1800)
}

await mkdir(out, { recursive: true })
const server = await preview({ root, preview: { port: PORT, strictPort: true }, logLevel: 'error' })
const gl = await pickGlArgs()
console.log(`WebGL: ${gl.renderer}`)
const browser = await chromium.launch({ args: gl.args })

try {
  // ── 1. Desktop, full motion ──
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    const errors = watch(page, 'desktop')
    await page.goto(BASE)
    await introDone(page)
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${out}/desktop-1-intro-end.png` })
    checkLayout('desktop', await heroLayout(page))

    const env = await page.evaluate(() => ({
      canvas: !!document.querySelector('.gl canvas'),
      glReady: document.documentElement.classList.contains('gl-ready'),
      lenis: document.documentElement.classList.contains('lenis'),
      cursor: !!document.querySelector('.cursor'),
      h1: document.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim(),
      hiddenVisual: document.querySelector('[data-title]')?.getAttribute('aria-hidden'),
      sound: !document.querySelector('[data-sound-toggle]').hidden,
    }))
    check('desktop: WebGL canvas mounted', env.canvas && env.glReady)
    check('desktop: Lenis active (single smooth-scroll engine)', env.lenis)
    check('desktop: crosshair cursor on fine pointer', env.cursor)
    const h1Count = await page.getByRole('heading', { level: 1, name: 'ARCH', exact: true }).count()
    check('desktop: h1 accessible name is exactly "ARCH" (split copy hidden)', h1Count === 1, env.h1)
    check('desktop: split letters are aria-hidden', env.hiddenVisual === 'true')
    check('desktop: sound toggle exposed', env.sound)

    // Keyboard order + visible focus
    const order = []
    for (let i = 0; i < 7; i++) {
      await page.keyboard.press('Tab')
      order.push(
        await page.evaluate(() => {
          const el = document.activeElement
          const style = getComputedStyle(el)
          return `${el.textContent.replace(/\s+/g, ' ').trim()}|${style.outlineStyle !== 'none' || style.backgroundColor === 'rgb(255, 77, 0)'}`
        }),
      )
    }
    await page.screenshot({ path: `${out}/desktop-2-focus-cta.png` })
    const labels = order.map((o) => o.split('|')[0])
    check(
      'desktop: tab order skip → brand → nav → sound → CTA',
      labels.join(' > ') === 'Skip to work > ARCH / Study 01 > Work > Index > About > Sound Off > Enter',
      labels.join(' > '),
    )
    check('desktop: every focused control shows a focus style', order.every((o) => o.endsWith('|true')))

    // Sound toggle: opt-in, reflects state, toggles back off
    await page.click('[data-sound-toggle]')
    await page.waitForTimeout(300)
    const on = await page.evaluate(() => [document.querySelector('[data-sound-toggle]').getAttribute('aria-pressed'), document.querySelector('[data-sound-state]').textContent])
    await page.click('[data-sound-toggle]')
    await page.waitForTimeout(300)
    const off = await page.evaluate(() => document.querySelector('[data-sound-toggle]').getAttribute('aria-pressed'))
    check('desktop: sound toggle on/off with aria-pressed', on[0] === 'true' && on[1] === 'On' && off === 'false', `${on} → ${off}`)

    // Pointer bend
    await page.mouse.move(1150, 260, { steps: 10 })
    await page.waitForTimeout(1500)
    await page.screenshot({ path: `${out}/desktop-3-pointer.png` })
    const label = await page.evaluate(() => document.querySelector('.cursor__label')?.textContent)
    check('desktop: cursor shows live angle readout', /°/.test(label ?? ''), label)

    // Fly-through
    for (const [name, f] of [['4-scroll-50', 0.5], ['5-scroll-84', 0.84], ['6-scroll-end', 1.1]]) {
      await scrollTo(page, f)
      await page.screenshot({ path: `${out}/desktop-${name}.png` })
    }

    // CTA from the top plays the fly-through into the construction and lands on its heading
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(1500)
    await page.click('[data-cta]')
    await page.waitForTimeout(4200)
    await settle(page)
    await page.screenshot({ path: `${out}/desktop-6b-cta-landed.png` })
    const landed = await page.evaluate(() => ({
      focus: document.activeElement?.id,
      theme: document.documentElement.dataset.theme ?? 'light',
      words: [...document.querySelectorAll('[data-construct-title] .word')].map((w) => Math.round(new DOMMatrix(getComputedStyle(w).transform).m42)),
    }))
    check(
      'desktop: CTA flies through the corridor into the dark construction, heading revealed and focused',
      landed.focus === 'construction-title' && landed.theme === 'dark' && landed.words.length === 5 && landed.words.every((y) => y === 0),
      JSON.stringify(landed),
    )

    // Context loss → poster fallback
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(1200)
    await page.evaluate(() => document.querySelector('.gl canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
    await page.waitForTimeout(1200)
    // What is actually on top in an empty patch of the hero (right of centre, below the HUD).
    const lost = await page.evaluate(() => {
      const hit = document.elementFromPoint(window.innerWidth * 0.8, window.innerHeight * 0.3)
      return {
        fallback: document.documentElement.classList.contains('gl-fallback'),
        canvasDisplay: getComputedStyle(document.querySelector('.gl')).display,
        onTop: hit?.closest('.hero__poster') ? 'poster' : hit?.tagName.toLowerCase() + '.' + hit?.className,
      }
    })
    check(
      'desktop: WebGL context loss falls back to poster',
      lost.fallback && lost.canvasDisplay === 'none' && lost.onTop === 'poster' && (await posterVisible(page)),
      JSON.stringify(lost),
    )
    await page.screenshot({ path: `${out}/desktop-7-context-lost.png` })

    check('desktop: no page errors', errors.length === 0, errors.join(' | '))
    await ctx.close()
  }

  // ── 1b. Construction pin, desktop ──
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    const errors = watch(page, 'construct')
    await page.goto(BASE)
    await introDone(page)
    await page.mouse.move(1100, 200)

    const h2 = await page.getByRole('heading', { level: 2, name: 'How to draw an arch', exact: true }).count()
    const env = await page.evaluate(() => ({
      live: document.documentElement.classList.contains('construct-live'),
      split: document.querySelector('[data-construct-title]').getAttribute('aria-hidden'),
      words: document.querySelectorAll('[data-construct-title] .word').length,
    }))
    check('construct: live mode (pinned, drawn in WebGL)', env.live)
    check('construct: h2 accessible name is exactly "How to draw an arch" (split copy hidden)', h2 === 1 && env.split === 'true' && env.words === 5)

    const read = () =>
      page.evaluate(() => ({
        theme: document.documentElement.dataset.theme ?? 'light',
        step: document.querySelector('[data-c-step]').textContent,
        op: document.querySelector('[data-c-op]').textContent,
        current: document.querySelector('.chapter.is-current')?.id ?? null,
        rail: document.querySelector('.rail__link.is-active')?.dataset.railLink ?? null,
        lit: document.getElementById('construction').classList.contains('is-lit'),
        text: [...document.querySelectorAll('[data-chapter-text]')].map((el) => Number(getComputedStyle(el).opacity).toFixed(2)),
      }))

    const tour = [
      ['release', -0.5],
      ['heading', 0.02],
      ['roman-mid', 0.2],
      ['roman-end', 0.29],
      ['gothic-mid', 0.4],
      ['gothic-end', 0.51],
      ['parabolic-mid', 0.62],
      ['parabolic-end', 0.73],
      ['brutalist-warp', 0.8],
      ['brutalist-end', 0.88],
      ['finale-dark', 0.95],
      ['finale-lit', 1.0],
    ]
    // Sound on for the whole tour: the drone retunes per chapter and ticks on construction points.
    await page.click('[data-sound-toggle]')
    await page.mouse.move(1100, 200)
    const seen = {}
    for (const [name, p] of tour) {
      await toProgress(page, p)
      await page.screenshot({ path: `${out}/construct-${name}.png` })
      seen[name] = await read()
    }
    const chapterAt = { 'roman-mid': 'roman', 'gothic-mid': 'gothic', 'parabolic-mid': 'parabolic', 'brutalist-end': 'brutalist' }
    for (const [name, id] of Object.entries(chapterAt)) {
      const s = seen[name]
      check(`construct: ${name} → chapter, rail and text agree (${id})`, s.current === id && s.rail === id && s.text.filter((o) => o === '1.00').length === 1, JSON.stringify(s))
    }
    const darkFrames = ['heading', 'roman-mid', 'gothic-end', 'parabolic-mid', 'brutalist-warp', 'finale-dark']
    check('construct: header theme is dark inside the pin', darkFrames.every((n) => seen[n].theme === 'dark'), darkFrames.map((n) => seen[n].theme).join(','))
    const soundOn = await page.evaluate(() => document.querySelector('[data-sound-toggle]').getAttribute('aria-pressed'))
    check('construct: sound stays on through the drawings (ticks + drone, no errors so far)', soundOn === 'true' && errors.length === 0, errors.join(' | '))
    check('construct: lights come back on at the end', seen['finale-lit'].lit && seen['finale-lit'].theme === 'light' && seen['finale-lit'].step === '25', JSON.stringify(seen['finale-lit']))

    // Live numbers settle on the published values at the end of a chapter.
    await toProgress(page, 0.29)
    const nums = await page.evaluate(() =>
      [...document.querySelectorAll('#roman [data-read]')].map((el) => [el.textContent.trim(), el.previousElementSibling?.textContent.trim(), el.getAttribute('aria-hidden')]),
    )
    check('construct: live numbers end on the final values (sr copy intact)', nums.length === 4 && nums.every(([live, sr, hidden]) => live === sr && hidden === 'true'), JSON.stringify(nums))

    // Cursor as compass: R/θ from the chapter centre, snapping onto construction points.
    await toProgress(page, 0.2)
    await page.mouse.move(1100, 220, { steps: 6 })
    await page.waitForTimeout(500)
    const free = await page.evaluate(() => ({ label: document.querySelector('.cursor__label').textContent, cls: document.querySelector('.cursor').className }))
    check('construct: cursor reads radius and angle from the compass centre', /^R \d+\.\d{3}\s+θ \d{3}\.\d°$/.test(free.label) && !free.cls.includes('is-point'), JSON.stringify(free))
    // Roman springing point A = (−1.1, 2.0) on the elevation plane (same framing as src/gl/elevation.ts).
    const A = await page.evaluate(() => {
      const w = innerWidth
      const h = innerHeight
      const aspect = w / h
      const half = Math.max(4.55 / 1.18, 2.05 / 0.82 / aspect)
      const centreNdc = 1 - 2 * ((aspect < 1 ? 0.13 : 0.15) + 4.55 / (4 * half))
      const camY = 2.275 - centreNdc * half
      const camX = -(0.1 * Math.min(Math.max((aspect - 1) / 0.33, 0), 1)) * 2 * half * aspect
      const ppu = h / (2 * half)
      return { x: w / 2 + (-1.1 - camX) * ppu, y: h / 2 - (2.0 - camY) * ppu }
    })
    await page.mouse.move(A.x + 9, A.y - 7, { steps: 6 })
    await page.waitForTimeout(600)
    const snap = await page.evaluate(() => ({ label: document.querySelector('.cursor__label').textContent, cls: document.querySelector('.cursor').className }))
    await page.screenshot({ path: `${out}/construct-cursor-snap.png`, clip: { x: A.x - 160, y: A.y - 120, width: 320, height: 240 } })
    check('construct: cursor snaps to a construction point (springing point, R 1.100 θ 180°)', snap.cls.includes('is-point') && /R 1\.100\s+θ 180\.0°/.test(snap.label), JSON.stringify(snap))

    // Rail: keyboard-operable, scrolls to the chapter and focuses its title.
    // Keyboard focus (Tab from the previous link) so :focus-visible applies.
    await page.focus('[data-rail-link="roman"]')
    await page.keyboard.press('Tab')
    const railFocus = await page.evaluate(() => {
      const s = getComputedStyle(document.activeElement)
      return s.outlineStyle !== 'none' && s.outlineWidth !== '0px'
    })
    await page.keyboard.press('Enter')
    await page.waitForTimeout(2600)
    await settle(page)
    const railed = await read()
    const railFocusId = await page.evaluate(() => document.activeElement?.id)
    await page.screenshot({ path: `${out}/construct-rail-gothic.png` })
    check('construct: rail link has a visible focus style', railFocus)
    check('construct: rail link lands on its chapter and focuses its title', railFocusId === 'gothic-title' && railed.current === 'gothic' && railed.rail === 'gothic', JSON.stringify({ railFocusId, ...railed }))

    // After the pin: the drawing scrolls away with the page and Work follows on bone.
    await toProgress(page, 1.1)
    await page.screenshot({ path: `${out}/construct-exit.png` })
    check('construct: theme is light again below the section', (await read()).theme === 'light')

    // Context loss mid-pin → the current chapter's poster stands in.
    await toProgress(page, 0.62)
    await page.evaluate(() => document.querySelector('.gl canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
    await page.waitForTimeout(1500)
    const lost = await page.evaluate(() => {
      const fig = document.querySelector('#parabolic .chapter__figure')
      const img = fig.querySelector('img')
      const hit = document.elementFromPoint(innerWidth * 0.62, innerHeight * 0.3)
      return {
        fallback: document.documentElement.classList.contains('gl-fallback'),
        figure: getComputedStyle(fig).display,
        loaded: img.complete && img.naturalWidth > 0,
        onTop: hit?.closest('.chapter__figure') ? 'poster' : `${hit?.tagName.toLowerCase()}.${hit?.className}`,
      }
    })
    await page.screenshot({ path: `${out}/construct-context-lost.png` })
    check('construct: context loss mid-pin shows the chapter poster', lost.fallback && lost.figure === 'block' && lost.loaded && lost.onTop === 'poster', JSON.stringify(lost))

    check('construct: no page errors', errors.length === 0, errors.join(' | '))
    await ctx.close()
  }

  // ── 1c. Work: the descent, desktop ──
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await ctx.addInitScript(DRAW_COUNTER)
    const page = await ctx.newPage()
    const errors = watch(page, 'work')
    await page.goto(BASE)
    await introDone(page)
    await page.mouse.move(1300, 120)

    const h2 = await page.getByRole('heading', { level: 2, name: 'Work', exact: true }).count()
    const env = await page.evaluate(() => ({
      live: document.documentElement.classList.contains('work-live'),
      split: document.querySelector('[data-work-title]').getAttribute('aria-hidden'),
      articles: document.querySelectorAll('#work article').length,
    }))
    check('work: live mode (pinned descent in WebGL)', env.live)
    check('work: h2 accessible name is exactly "Work" (split copy hidden)', h2 === 1 && env.split === 'true')
    check('work: four study articles', env.articles === 4, String(env.articles))

    // The tour: holds and the transitions between them.
    const tour = [
      ['release', -0.07],
      ['heading', 0.0],
      ['iris', 0.035],
      ['fall', 0.06],
      ['st-01', HOLDS[0]],
      ['shatter', 0.28],
      ['st-02', HOLDS[1]],
      ['invert', 0.53],
      ['st-03', HOLDS[2]],
      ['slam', 0.72],
      ['pour', 0.82],
      ['st-04', HOLDS[3]],
      ['rise', 0.96],
      ['plan', 1.0],
    ]
    const seen = {}
    const draws = {}
    for (const [name, p] of tour) {
      await toWork(page, p)
      await page.screenshot({ path: `${out}/work-${name}.png` })
      seen[name] = await readWork(page)
      draws[name] = await page.evaluate(() => Math.max(...window.__draws.frames.slice(-30)))
    }
    STUDY_IDS.forEach((id, i) => {
      const s = seen[id]
      const shown = s.text.map((o, j) => (o === '1.00' ? j : -1)).filter((j) => j >= 0)
      check(
        `work: ${id} → floor, rail, text, HUD and mechanic agree`,
        s.current === id && s.hold === id && s.rail === id && shown.length === 1 && shown[0] === i && s.floor === `0${i + 1}` && s.mechanic === MECHANICS[i],
        JSON.stringify(s),
      )
    })
    const levels = STUDY_IDS.map((id) => seen[id].level)
    check('work: the camera descends floor by floor', levels.every((l, i) => i === 0 || l < levels[i - 1] - 10), levels.join(' → '))
    check('work: no floor text during transitions', ['iris', 'shatter', 'invert', 'slam'].every((n) => seen[n].text.every((o) => Number(o) < 0.05)), ['iris', 'shatter', 'invert', 'slam'].map((n) => seen[n].text.join('/')).join(' '))
    check('work: header theme stays light (bone ground)', Object.values(seen).every((s) => s.theme === 'light'), Object.values(seen).map((s) => s.theme).join(','))
    check('work: load totals 12 000 kN at the plan', seen.plan.load === '12 000', seen.plan.load)
    const maxDraws = Math.max(...Object.values(draws))
    check('work: under 25 draw calls per frame at every beat', maxDraws > 0 && maxDraws < 25, JSON.stringify(draws))

    // The plan sheet: four labelled panels and the caption, all on screen, clear of the chrome.
    const plan = await page.evaluate(() => {
      const vw = innerWidth
      const vh = innerHeight
      const labels = [...document.querySelectorAll('[data-plan-label]')].map((el) => {
        const r = el.getBoundingClientRect()
        return { o: Number(getComputedStyle(el).opacity), in: r.left >= 0 && r.right <= vw && r.top >= 0 && r.bottom <= vh, x: r.left, y: r.top }
      })
      const cap = document.querySelector('[data-plan-caption]')
      return { labels, caption: Number(getComputedStyle(cap).opacity), plan: document.getElementById('work').classList.contains('is-plan') }
    })
    check('work: plan sheet labels ST-01…04 visible on screen', plan.plan && plan.labels.length === 4 && plan.labels.every((l) => l.o > 0.95 && l.in) && plan.caption > 0.95, JSON.stringify(plan))
    const planHits = await overlapsOf(page, '.work__hud .hud__line, .rail--work, [data-plan-label], [data-plan-caption]')
    check('work: plan labels clear of HUD, rail and caption', planHits.length === 0, planHits.join(', '))
    const labelsGrid = plan.labels
    check(
      'work: plan panels sit on a square 2 × 2 grid',
      Math.abs(labelsGrid[0].y - labelsGrid[1].y) < 2 && Math.abs(labelsGrid[2].y - labelsGrid[3].y) < 2 && Math.abs(labelsGrid[0].x - labelsGrid[2].x) < 2 && Math.abs(labelsGrid[1].x - labelsGrid[3].x) < 2,
      JSON.stringify(labelsGrid.map((l) => [Math.round(l.x), Math.round(l.y)])),
    )

    // Pointer: one mechanic per floor, live only during its hold.
    const engaged = () => page.evaluate(() => document.querySelector('[data-work-pin]').classList.contains('is-engaged'))
    const cursor = () =>
      page.evaluate(() => ({
        label: document.querySelector('.cursor__label')?.textContent.trim(),
        lens: Number(getComputedStyle(document.querySelector('.cursor__lens')).opacity),
      }))

    // 01 x-ray lens
    await toWork(page, HOLDS[0])
    const at1 = await findModel(page)
    await page.waitForTimeout(900)
    const lens1 = { at: at1, ...(await cursor()), engaged: await engaged() }
    await page.screenshot({ path: `${out}/work-st-01-lens.png` })
    check('work: 01 hover opens the x-ray lens, cursor reads "View"', !!at1 && lens1.label === 'View' && lens1.lens > 0.5 && lens1.engaged, JSON.stringify(lens1))

    // 02 hover-explode, back together once the hold is over
    await toWork(page, HOLDS[1])
    const at2 = await findModel(page)
    await page.waitForTimeout(1500)
    const ex2 = { at: at2, engaged: await engaged(), lens: (await cursor()).lens }
    await page.screenshot({ path: `${out}/work-st-02-explode.png` })
    await toWork(page, 0.53)
    const ex2After = await engaged()
    check('work: 02 hover explodes the vault (no lens), and it closes after the hold', !!at2 && ex2.engaged && ex2.lens < 0.05 && !ex2After, JSON.stringify({ ...ex2, after: ex2After }))

    // 03 drag-spin, springs back
    await toWork(page, HOLDS[2])
    const at3 = await findModel(page)
    let spin3 = { at: at3 }
    if (at3) {
      await page.mouse.down()
      await page.mouse.move(at3.x + 160, at3.y, { steps: 8 })
      await page.mouse.move(at3.x + 320, at3.y, { steps: 8 })
      spin3 = { ...spin3, during: await cursor(), engaged: await engaged() }
      await page.screenshot({ path: `${out}/work-st-03-spin.png` })
      await page.mouse.up()
      await page.waitForTimeout(6000)
      spin3.after = await engaged()
      spin3.dialog = await page.evaluate(() => document.querySelector('[data-study-dialog]').open)
    }
    check('work: 03 drag spins the shell ("Spin"), it settles back, a drag never opens the study', !!at3 && spin3.during?.label === 'Spin' && spin3.engaged && !spin3.after && !spin3.dialog, JSON.stringify(spin3))

    // 04 rebar lens + drag-spin
    await toWork(page, HOLDS[3])
    const at4 = await findModel(page)
    await page.waitForTimeout(900)
    const lens4 = { at: at4, ...(await cursor()), engaged: await engaged() }
    await page.screenshot({ path: `${out}/work-st-04-rebar.png` })
    let spun4 = false
    if (at4) {
      await page.mouse.down()
      await page.mouse.move(at4.x - 260, at4.y, { steps: 10 })
      await page.waitForTimeout(100)
      spun4 = (await cursor()).label === 'Spin'
      await page.mouse.up()
      await page.waitForTimeout(5000)
    }
    check('work: 04 hover shows the rebar lens and drag spins the gate', !!at4 && lens4.lens > 0.5 && lens4.engaged && spun4, JSON.stringify({ ...lens4, spun4 }))

    // Click the model → fullscreen study.
    await toWork(page, HOLDS[1])
    const click2 = await findModel(page)
    const hashBefore = await page.evaluate(() => location.hash)
    if (click2) await page.mouse.click(click2.x, click2.y)
    await page.waitForTimeout(1600)
    const opened = await page.evaluate(() => {
      const d = document.querySelector('[data-study-dialog]')
      return {
        open: d.open,
        hash: location.hash,
        focusInside: d.contains(document.activeElement),
        stopped: document.documentElement.classList.contains('lenis-stopped'),
        studyOpen: document.documentElement.classList.contains('study-open'),
        title: document.querySelector('[data-study-name]').textContent.trim(),
      }
    })
    check('work: clicking the model opens study ST-02 (#work/st-02, focus inside, scroll locked)', opened.open && opened.hash === '#work/st-02' && opened.focusInside && opened.stopped && opened.studyOpen && opened.title === 'Nave', JSON.stringify(opened))
    await page.mouse.move(420, 450, { steps: 6 })
    await page.waitForTimeout(400)
    const dragLabel = (await cursor()).label
    await page.screenshot({ path: `${out}/work-study-orbit.png` })
    check('work: cursor reads "Drag" over the study model', dragLabel === 'Drag', dragLabel)
    // Orbit by drag, then each drawing.
    await page.mouse.down()
    await page.mouse.move(620, 420, { steps: 10 })
    await page.mouse.up()
    await page.waitForTimeout(800)
    const pressed = []
    for (const v of [1, 2, 3]) {
      await page.click(`[data-view="${v}"]`)
      await page.waitForTimeout(1600)
      await page.screenshot({ path: `${out}/work-study-view-${v}.png` })
      pressed.push(await page.evaluate(() => [...document.querySelectorAll('[data-view]:not([hidden])')].map((b) => b.getAttribute('aria-pressed')).join('')))
    }
    check('work: plan / section / elevation buttons toggle aria-pressed', pressed.join(' ') === 'falsetruefalsefalse falsefalsetruefalse falsefalsefalsetrue', pressed.join(' '))
    check('work: the Index-only set-out view is hidden for studies', await page.evaluate(() => document.querySelector('[data-view="4"]').hidden))
    await page.keyboard.press('Escape')
    await page.waitForTimeout(1200)
    const closed = await page.evaluate(() => ({
      open: document.querySelector('[data-study-dialog]').open,
      hash: location.hash,
      focus: document.activeElement?.getAttribute('data-open-study'),
      stopped: document.documentElement.classList.contains('lenis-stopped'),
    }))
    check('work: Esc closes the study, restores the hash, returns focus, unlocks scroll', !closed.open && closed.hash === hashBefore && closed.focus === '1' && !closed.stopped, JSON.stringify({ ...closed, hashBefore }))

    // Open from the floor's button, close with history Back.
    await toWork(page, HOLDS[2])
    await page.click('[data-open-study="2"]')
    await page.waitForTimeout(1400)
    const viaButton = await page.evaluate(() => [document.querySelector('[data-study-dialog]').open, location.hash])
    await page.goBack()
    await page.waitForTimeout(1200)
    const afterBack = await page.evaluate(() => [document.querySelector('[data-study-dialog]').open, location.hash])
    check('work: "Open study" opens ST-03; history Back closes it', viaButton[0] && viaButton[1] === '#work/st-03' && !afterBack[0] && afterBack[1] !== '#work/st-03', JSON.stringify({ viaButton, afterBack }))

    // Rail: keyboard-operable, lands on the floor and focuses its title.
    await toWork(page, HOLDS[0])
    await page.focus('[data-w-rail="1"]')
    await page.keyboard.press('Tab')
    const railFocus = await page.evaluate(() => {
      const s = getComputedStyle(document.activeElement)
      return document.activeElement?.getAttribute('data-w-rail') === '2' && s.outlineStyle !== 'none' && s.outlineWidth !== '0px'
    })
    await page.keyboard.press('Enter')
    await page.waitForTimeout(2600)
    await settleWork(page)
    const railed = await readWork(page)
    const railFocusId = await page.evaluate(() => document.activeElement?.id)
    await page.screenshot({ path: `${out}/work-rail-st-03.png` })
    check('work: rail link focus is visible', railFocus)
    check('work: rail link lands on its floor and focuses its title', railFocusId === 'st-03-title' && railed.current === 'st-03' && railed.hold === 'st-03', JSON.stringify({ railFocusId, ...railed }))

    // After the pin: the plan holds still (labels with it) and hands its sheet to the Index.
    await toWork(page, 1.12)
    await page.screenshot({ path: `${out}/work-exit.png` })
    const exit = await page.evaluate(() => ({
      top: document.querySelector('[data-plan-label]').getBoundingClientRect().top,
      planOpacity: Number(getComputedStyle(document.querySelector('[data-work-plan]')).opacity),
    }))
    check(
      'work: after the pin the plan holds still and hands over to the Index',
      Math.abs(exit.top - plan.labels[0].y) < 8 && exit.planOpacity < 0.2,
      JSON.stringify({ from: Math.round(plan.labels[0].y), ...exit }),
    )

    // Context loss mid-pin → the current floor's poster stands in.
    await toWork(page, HOLDS[2])
    await page.evaluate(() => document.querySelector('.gl canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
    await page.waitForTimeout(1500)
    const lost = await page.evaluate(() => {
      const fig = document.querySelector('#st-03 .floor__figure')
      const img = fig.querySelector('img')
      const hit = document.elementFromPoint(innerWidth * 0.62, innerHeight * 0.4)
      return {
        fallback: document.documentElement.classList.contains('gl-fallback'),
        figure: getComputedStyle(fig).display,
        loaded: img.complete && img.naturalWidth > 0,
        onTop: hit?.closest('.floor__figure') ? 'poster' : `${hit?.tagName.toLowerCase()}.${hit?.className}`,
      }
    })
    await page.screenshot({ path: `${out}/work-context-lost.png` })
    check('work: context loss mid-pin shows the floor poster', lost.fallback && lost.figure !== 'none' && lost.loaded && lost.onTop === 'poster', JSON.stringify(lost))

    check('work: no page errors', errors.length === 0, errors.join(' | '))
    await ctx.close()
  }

  // ── 1d. Work deep link: /#work/st-03 lands on floor 03 and opens it ──
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    const errors = watch(page, 'deeplink')
    await page.goto(`${BASE}#work/st-03`)
    const ok = await page
      .waitForFunction(() => document.querySelector('[data-study-dialog]')?.open, null, { timeout: 30_000 })
      .then(() => true)
      .catch(() => false)
    await page.waitForTimeout(1600)
    const env = await readWork(page)
    const title = await page.evaluate(() => document.querySelector('[data-study-name]').textContent.trim())
    await page.screenshot({ path: `${out}/work-deeplink-st-03.png` })
    check('deep link: #work/st-03 opens the Shell study on floor 03', ok && title === 'Shell' && env.current === 'st-03' && env.floor === '03', JSON.stringify({ ok, title, ...env }))
    await page.keyboard.press('Escape')
    await page.waitForTimeout(1200)
    const after = await page.evaluate(() => [document.querySelector('[data-study-dialog]').open, location.hash])
    check('deep link: Esc closes to #work, still on floor 03', !after[0] && after[1] === '#work' && (await readWork(page)).current === 'st-03', JSON.stringify(after))
    check('deep link: no page errors', errors.length === 0, errors.join(' | '))
    await ctx.close()
  }

  // ── 1e. Index: the parallèle (live, catalogue, dialog), and its deep link ──
  const ix = { browser, BASE, out, check, watch, introDone, DRAW_COUNTER }
  await checkIndexLive(ix)
  await checkIndexDeepLink(ix)

  // ── 1f. About: Section A–A (hand-off, beats, tour, hold, loop, context loss) ──
  await checkAboutLive(ix)

  // ── 2. Mobile, touch ──
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    const page = await ctx.newPage()
    const errors = watch(page, 'mobile')
    await page.goto(BASE)
    await introDone(page)
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${out}/mobile-1-intro-end.png` })
    checkLayout('mobile', await heroLayout(page))
    const env = await page.evaluate(() => ({
      cursor: !!document.querySelector('.cursor'),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    }))
    check('mobile: no custom cursor on touch', !env.cursor)
    check('mobile: no horizontal overflow', !env.overflow)
    await scrollTo(page, 0.5)
    await page.screenshot({ path: `${out}/mobile-2-scroll-50.png` })
    // Construction pin: HUD, rail and chapter text never collide; nothing overflows.
    const collisions = []
    const chrome = '.construct__hud .hud__line, .rail'
    for (const [name, p, text] of [
      ['heading', 0.02, '.construct__head'],
      ['roman', 0.2, '.chapter.is-current .chapter__text'],
      ['parabolic', 0.62, '.chapter.is-current .chapter__text'],
      ['brutalist', 0.86, '.chapter.is-current .chapter__text'],
    ]) {
      await toProgress(page, p)
      await page.screenshot({ path: `${out}/mobile-construct-${name}.png` })
      const hits = await overlapsOf(page, `${chrome}, ${text}`)
      if (hits.length) collisions.push(`${name}: ${hits.join(', ')}`)
    }
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    check('mobile: construction HUD, rail and text do not overlap', collisions.length === 0, collisions.join(' | '))
    check('mobile: no horizontal overflow in the construction', !wide)

    // Work descent: HUD, rail and floor text never collide; a tap on the model opens the study.
    const workHits = []
    for (const [name, p, text] of workFrames()) {
      await toWork(page, p)
      await page.screenshot({ path: `${out}/mobile-work-${name}.png` })
      const hits = await overlapsOf(page, `.work__hud .hud__line, .rail--work, ${text}`)
      if (hits.length) workHits.push(`${name}: ${hits.join(', ')}`)
    }
    check('mobile: work HUD, rail and floor text do not overlap', workHits.length === 0, workHits.join(' | '))
    await toWork(page, HOLDS[0])
    await page.touchscreen.tap(180, 300)
    await page.waitForTimeout(1800)
    const tapped = await page.evaluate(() => [document.querySelector('[data-study-dialog]').open, location.hash])
    await page.screenshot({ path: `${out}/mobile-work-study.png` })
    const sheet = await overlapsOf(page, '.study__view, .study__panel')
    await page.tap('[data-study-close]')
    await page.waitForTimeout(1200)
    const tapClosed = await page.evaluate(() => document.querySelector('[data-study-dialog]').open)
    check('mobile: tapping the model opens the study; Close closes it', tapped[0] && tapped[1] === '#work/st-01' && !tapClosed, JSON.stringify({ tapped, tapClosed }))
    check('mobile: study view and panel stack without overlap', sheet.length === 0, sheet.join(', '))
    check('mobile: no horizontal overflow in the work section', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)))
    check('mobile: no page errors', errors.length === 0, errors.join(' | '))
    await ctx.close()
  }

  // ── 2b. Laptop viewports: width-bound (1280×720) and height-bound (1536×730) wordmark ──
  for (const vp of [{ width: 1280, height: 720 }, { width: 1536, height: 730 }]) {
    const label = `laptop ${vp.width}×${vp.height}`
    const ctx = await browser.newContext({ viewport: vp })
    const page = await ctx.newPage()
    const errors = watch(page, label)
    await page.goto(BASE)
    await introDone(page)
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${out}/laptop-${vp.width}-intro-end.png` })
    checkLayout(label, await heroLayout(page))
    await page.mouse.move(vp.width - 40, 120)
    const workHits = []
    for (const [name, p, text] of workFrames()) {
      await toWork(page, p)
      await page.screenshot({ path: `${out}/laptop-${vp.width}-work-${name}.png` })
      const hits = await overlapsOf(page, `.work__hud .hud__line, .rail--work, ${text}`)
      if (hits.length) workHits.push(`${name}: ${hits.join(', ')}`)
    }
    check(`${label}: work HUD, rail, floor text and plan labels do not overlap`, workHits.length === 0, workHits.join(' | '))
    const offscreen = await page.evaluate(() =>
      [...document.querySelectorAll('[data-plan-label], [data-plan-caption]')]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight).length,
    )
    check(`${label}: plan labels and caption on screen`, offscreen === 0, String(offscreen))
    check(`${label}: no page errors`, errors.length === 0, errors.join(' | '))
    await ctx.close()
  }

  // ── 2c. Index on touch and laptop viewports ──
  await checkIndexTouch(ix)
  await checkIndexLayouts(ix)

  // ── 2d. About on touch and laptop viewports ──
  await checkAboutTouch(ix)
  await checkAboutLayouts(ix)

  // ── 3. Reduced motion ──
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
    const page = await ctx.newPage()
    const errors = watch(page, 'reduced')
    await page.goto(BASE)
    await page.waitForTimeout(1500)
    await page.screenshot({ path: `${out}/reduced-1-hero.png` })
    const env = await page.evaluate(() => ({
      canvas: !!document.querySelector('.gl canvas'),
      lenis: document.documentElement.classList.contains('lenis'),
      pinned: !!document.querySelector('.pin-spacer'),
      lettersFinal: [...document.querySelectorAll('.char')].every((c) => getComputedStyle(c).transform === 'none'),
      visible: getComputedStyle(document.querySelector('[data-title]')).visibility === 'visible',
    }))
    check('reduced: no WebGL canvas', !env.canvas)
    check('reduced: no Lenis, no pin', !env.lenis && !env.pinned)
    check('reduced: title rendered in final state', env.lettersFinal && env.visible)
    check('reduced: poster shown', await posterVisible(page))
    await checkStaticConstruct(page, 'reduced')
    await page.screenshot({ path: `${out}/reduced-2-construction.png` })
    const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? 'light')
    check('reduced: header turns bone over the dark section', theme === 'dark', theme)

    await checkStaticWork(page, 'reduced')
    await page.screenshot({ path: `${out}/reduced-3-work.png`, fullPage: false })
    // The study dialog works without WebGL: poster, focus on Close, hash, Esc.
    await page.click('[data-open-study="1"]')
    await page.waitForTimeout(600)
    const dlg = await page.evaluate(() => {
      const img = document.querySelector('[data-study-poster]')
      return {
        open: document.querySelector('[data-study-dialog]').open,
        hash: location.hash,
        focus: document.activeElement?.hasAttribute('data-study-close'),
        poster: !img.hidden && img.complete && img.naturalWidth > 0,
      }
    })
    await page.screenshot({ path: `${out}/reduced-4-study.png` })
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
    const dlgClosed = await page.evaluate(() => [document.querySelector('[data-study-dialog]').open, document.activeElement?.getAttribute('data-open-study')])
    check('reduced: study dialog opens with its poster, focus on Close, #work/st-02', dlg.open && dlg.focus && dlg.poster && dlg.hash === '#work/st-02', JSON.stringify(dlg))
    check('reduced: Esc closes the dialog and returns focus to its button', !dlgClosed[0] && dlgClosed[1] === '1', JSON.stringify(dlgClosed))

    // Content: the numbers printed on each floor equal the study data (src/work/content.ts).
    const mismatches = []
    for (let i = 0; i < 4; i++) {
      await page.click(`[data-open-study="${i}"]`)
      await page.waitForTimeout(300)
      const rows = await page.evaluate((i) => {
        const pairs = (dl) => Object.fromEntries([...dl.querySelectorAll('dt')].map((dt) => [dt.textContent.trim(), dt.nextElementSibling.textContent.replace(/\s+/g, ' ').trim()]))
        return { floor: pairs(document.querySelectorAll('.floor__data')[i]), panel: pairs(document.querySelector('[data-study-data]')) }
      }, i)
      for (const [k, v] of Object.entries(rows.floor)) if (rows.panel[k] !== v) mismatches.push(`${STUDY_IDS[i]} ${k}: ${v} ≠ ${rows.panel[k]}`)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(300)
    }
    check('reduced: floor numbers equal the study data', mismatches.length === 0, mismatches.join(' | '))

    await page.locator('#index').scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${out}/reduced-5-index.png` })
    await checkStaticIndex(page, 'reduced', { out, check })
    await checkStaticAbout(page, 'reduced', { out, check })
    check('reduced: no page errors', errors.length === 0, errors.join(' | '))
    await ctx.close()
  }

  // ── 4. JavaScript disabled ──
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, javaScriptEnabled: false })
    const page = await ctx.newPage()
    await page.goto(BASE)
    await page.waitForTimeout(800)
    await page.screenshot({ path: `${out}/nojs-1-hero.png` })
    const env = await page.evaluate(() => ({
      title: getComputedStyle(document.querySelector('[data-title]')).visibility,
      cta: document.querySelector('[data-cta]').getAttribute('href'),
    }))
    check('no-js: title visible', env.title === 'visible')
    check('no-js: CTA is a working anchor', env.cta === '#construction')
    check('no-js: poster shown', await posterVisible(page))
    const statics = await page.evaluate(() => ({
      texts: [...document.querySelectorAll('[data-chapter-text]')].map((el) => getComputedStyle(el).opacity),
      imgs: document.querySelectorAll('#construction picture img').length,
    }))
    check('no-js: construction chapters readable with posters', statics.texts.length === 4 && statics.texts.every((o) => o === '1') && statics.imgs === 4, JSON.stringify(statics))
    await checkStaticWork(page, 'no-js', { js: false })
    await checkStaticIndex(page, 'no-js', { js: false, check })
    await checkStaticAbout(page, 'no-js', { js: false, out, check })
    await page.screenshot({ path: `${out}/nojs-2-work.png` })
    await ctx.close()
  }
} finally {
  await browser.close()
}

// ── 5. WebGL disabled (separate browser without SwiftShader) ──
{
  const noGl = await chromium.launch({ args: ['--disable-webgl', '--disable-webgl2', '--disable-gpu'] })
  try {
    const page = await noGl.newPage({ viewport: { width: 1440, height: 900 } })
    const errors = watch(page, 'no-webgl')
    await page.goto(BASE)
    await introDone(page)
    await page.screenshot({ path: `${out}/nowebgl-1-hero.png` })
    const fallback = await page.evaluate(() => document.documentElement.classList.contains('gl-fallback'))
    check('no-webgl: poster fallback + intro completes', fallback && (await posterVisible(page)))
    await checkStaticConstruct(page, 'no-webgl')
    await page.screenshot({ path: `${out}/nowebgl-2-construction.png` })
    await checkStaticWork(page, 'no-webgl')
    await page.screenshot({ path: `${out}/nowebgl-3-work.png` })
    await checkStaticIndex(page, 'no-webgl', { out, check })
    await checkStaticAbout(page, 'no-webgl', { out, check })
    check('no-webgl: no page errors', errors.length === 0, errors.join(' | '))
  } finally {
    await noGl.close()
  }
}

server.httpServer.close()

// The colophon prints this run's own count (index.html and src/about/content.ts CHECKS).
const printed = colophonChecks()
const total = results.length + 1
check(`about: the colophon's check count equals this run (${total})`, printed.html === total && printed.content === total, JSON.stringify(printed))

console.log(results.join('\n'))
console.log(`\nScreenshots: ${out}`)
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed.`)
  process.exit(1)
}
console.log('\nAll checks passed.')
