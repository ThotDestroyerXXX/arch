// End-to-end checks for the ARCH hero against the production build (run `pnpm build` first).
//
//   node scripts/validate.mjs [outDir]      (default: .validation/)
//
// Scenarios: desktop full motion (intro, keyboard, fly-through, CTA, context loss), the pinned
// construction section (chapters, HUD, rail, compass cursor, theme, lights-on, context loss),
// mobile touch, prefers-reduced-motion, JavaScript disabled, WebGL disabled. Screenshots go to
// outDir; any failed assertion or page error exits non-zero.
//
// Uses the real GPU when Chromium can reach one (scrubbed timelines then run at frame rate);
// otherwise SwiftShader. Force SwiftShader with ARCH_GL=swiftshader.
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { preview } from 'vite'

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
    check(`${label}: no page errors`, errors.length === 0, errors.join(' | '))
    await ctx.close()
  }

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
    check('no-webgl: no page errors', errors.length === 0, errors.join(' | '))
  } finally {
    await noGl.close()
  }
}

server.httpServer.close()
console.log(results.join('\n'))
console.log(`\nScreenshots: ${out}`)
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed.`)
  process.exit(1)
}
console.log('\nAll checks passed.')
