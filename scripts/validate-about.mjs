// About ("Section A–A") checks for scripts/validate.mjs: the live pin (hand-off, beats,
// tour, dusk), the overview hold (cut, drawers, fly-back), the loop (overscroll, Enter
// again), touch, layouts, the content against src/about/content.ts, and the static fallbacks.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const PIN_SCREENS = 9
/** src/about/schedule.ts: HOLD_AT, the five stops' centres (stopAtProgress), the portal. */
const HOLD_P = 0.4415
const STOPS = [0.522, 0.606, 0.69, 0.774, 0.858]
const PORTAL_P = 0.99
const CODES = ['L01', 'L02', 'L03', 'L04', 'L05']
const IDS = CODES.map((_, i) => `about-l0${i + 1}`)

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')

/** The colophon as written in its source of truth (src/about/content.ts, layout.ts). */
export function loadAbout() {
  const src = read('../src/about/content.ts')
  const names = [...read('../src/about/layout.ts').matchAll(/code: 'L0\d', name: '([^']+)'/g)].map((m) => m[1])
  const str = (chunk, key) => chunk.match(new RegExp(`\\b${key}: '([^']*)'`))?.[1] ?? null
  const cardsSrc = src.slice(src.indexOf('export const CARDS'), src.indexOf('export const APPROACH'))
  const cards = cardsSrc
    .split(/\n {2}\{\n/)
    .slice(1)
    .map((chunk, i) => ({
      id: str(chunk, 'id'),
      code: str(chunk, 'code'),
      name: names[i],
      section: str(chunk, 'section'),
      href: str(chunk, 'href'),
      go: str(chunk, 'go'),
      rule: str(chunk, 'rule'),
      ref: str(chunk, 'ref'),
      data: [...chunk.matchAll(/\['([^']+)', '([^']+)'\]/g)].map((m) => [m[1], m[2]]),
    }))
  const approach = [...src.slice(src.indexOf('export const APPROACH'), src.indexOf('export const CHECKS')).matchAll(/'([^']+)'/g)].map((m) => m[1])
  const checks = Number(src.match(/export const CHECKS = (\d+)/)?.[1] ?? -1)
  const credit = src.match(/CREDIT = \{ role: '([^']+)', name: '([^']+)'/)
  return { cards, approach, checks, role: credit?.[1], name: credit?.[2] }
}

/** The check count the colophon prints (static HTML), for validate.mjs's final check. */
export function colophonChecks() {
  const html = read('../index.html')
  return { html: Number(html.match(/data-about-checks>(\d+)</)?.[1] ?? -1), content: loadAbout().checks }
}

export async function toAbout(page, p, wait = 1500) {
  await page.evaluate(
    ([p, n]) => {
      const s = document.getElementById('about')
      window.scrollTo(0, s.getBoundingClientRect().top + window.scrollY + p * n * window.innerHeight)
    },
    [p, PIN_SCREENS],
  )
  await page.waitForTimeout(wait)
  await settleAbout(page)
}

export async function settleAbout(page, limit = 15_000) {
  let last = ''
  let same = 0
  const t0 = Date.now()
  while (Date.now() - t0 < limit && same < 3) {
    await page.waitForTimeout(300)
    const now = await page.evaluate(
      () => `${Math.round(window.scrollY)}|${document.querySelector('[data-a-scale]')?.textContent}|${document.querySelector('[data-a-level]')?.textContent}`,
    )
    same = now === last ? same + 1 : 0
    last = now
  }
}

export const readAbout = (page) =>
  page.evaluate(() => {
    const s = document.getElementById('about')
    const t = (sel) => s.querySelector(sel)?.textContent.replace(/\s+/g, ' ').trim() ?? ''
    const ground = getComputedStyle(s).getPropertyValue('--about-ground').trim()
    const rgb = (ground.match(/\d+/g) ?? []).map(Number)
    return {
      view: t('[data-a-view]'),
      scale: t('[data-a-scale]'),
      level: t('[data-a-level]'),
      storey: t('[data-a-storey]'),
      caption: t('[data-about-caption]'),
      captionOn: Number(getComputedStyle(s.querySelector('[data-about-caption]')).opacity) > 0.5,
      cards: [...s.querySelectorAll('.storey.is-on')].map((el) => el.id),
      rail: [...s.querySelectorAll('[data-a-rail].is-active')].map((el) => el.dataset.aRail),
      current: s.querySelector('[data-a-rail][aria-current]')?.dataset.aRail ?? null,
      hold: s.classList.contains('is-hold'),
      night: s.classList.contains('is-night'),
      aa: s.querySelectorAll('[data-a-aa].is-on').length,
      cut: s.querySelector('[data-about-cut]').getAttribute('aria-valuenow'),
      ground: rgb.length >= 3 ? Math.round(0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) : -1,
      theme: document.documentElement.dataset.theme ?? 'light',
      draws: window.__draws ? Math.max(...window.__draws.frames.slice(-30)) : -1,
      label: document.querySelector('.cursor__label')?.textContent.trim() ?? '',
    }
  })

/** DOM blocks over the section that must never collide (and must stay on screen). */
export const aboutOverlaps = (page) =>
  page.evaluate(() => {
    const s = document.getElementById('about')
    const vis = (el) => {
      if (!el || !el.getClientRects().length) return false
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none') return false
      let o = 1
      for (let n = el; n && n !== document.body; n = n.parentElement) o *= Number(getComputedStyle(n).opacity)
      return o > 0.5
    }
    const blocks = [
      ...[...document.querySelectorAll('.site-header .brand, .site-header .site-nav, .site-header .sound-toggle')].map((el) => ['header', el]),
      ...[...s.querySelectorAll('.about__hud .hud__line')].map((el) => ['hud', el]),
      ...[...s.querySelectorAll('.about__title, .about__lede')].map((el) => ['head', el]),
      ...[...s.querySelectorAll('[data-about-caption]')].map((el) => ['caption', el]),
      ...[...s.querySelectorAll('.rail--about .rail__list')].filter(() => s.classList.contains('is-railed')).map((el) => ['rail', el]),
      ...[...s.querySelectorAll('.storey.is-on .storey__card')].map((el) => ['card', el]),
      ...[...s.querySelectorAll('[data-about-cut]')].filter(() => s.classList.contains('is-hold')).map((el) => ['slider', el]),
    ]
      .filter(([, el]) => vis(el))
      .map(([kind, el]) => ({ kind, name: `${kind}:${el.textContent.replace(/\s+/g, ' ').trim().slice(0, 14)}`, r: el.getBoundingClientRect() }))
    const overlaps = []
    for (let i = 0; i < blocks.length; i++)
      for (let j = i + 1; j < blocks.length; j++) {
        const a = blocks[i].r
        const b = blocks[j].r
        const pair = `${blocks[i].kind}/${blocks[j].kind}`
        if (pair === 'head/head' || pair === 'header/header' || pair === 'hud/hud') continue
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps.push(`${blocks[i].name} × ${blocks[j].name}`)
      }
    const off = blocks.filter((b) => b.r.left < -1 || b.r.right > innerWidth + 1 || b.r.top < -1 || b.r.bottom > innerHeight + 1).map((b) => b.name)
    return { overlaps, off, kinds: [...new Set(blocks.map((b) => b.kind))].join(',') }
  })

/**
 * A point on storey i in the overview: between its level datums (the marks the layer
 * projects every frame), over the building's middle.
 */
const storeyPoint = (page, i) =>
  page.evaluate((i) => {
    const marks = [...document.querySelectorAll('[data-a-mark]')].map((el) => {
      const r = el.getBoundingClientRect()
      return { x: r.right + 6, y: r.top + 16, on: el.classList.contains('is-on') }
    })
    // Storey i sits between datum i (its floor) and the floor of the storey above.
    const floor = marks[i].y
    const above = i === 0 ? floor - (marks[1].y - marks[0].y) : marks[i - 1].y
    const vw = innerWidth
    return { x: vw < 700 ? vw * 0.5 : marks[i].x + (vw * 0.9 - marks[i].x) * 0.5, y: (floor + above) / 2 + (i === 0 ? 0 : 6), on: marks.every((m) => m.on) }
  }, i)

/** Lands at the start of Work (the fly-back target for L03). */
const atWork = (page) =>
  page.evaluate(() => {
    const top = document.getElementById('work').getBoundingClientRect().top
    return { top: Math.round(top), y: Math.round(window.scrollY) }
  })

/** Live About on desktop: the hand-off, every beat, the hold, the loop, context loss. */
export async function checkAboutLive({ browser, BASE, out, check, watch, introDone, DRAW_COUNTER }) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addInitScript(DRAW_COUNTER)
  const page = await ctx.newPage()
  const errors = watch(page, 'about')
  await page.goto(BASE)
  await introDone(page)
  await page.mouse.move(1430, 450)

  const h2 = await page.getByRole('heading', { level: 2, name: 'About', exact: true }).count()
  const env = await page.evaluate(() => ({
    live: document.documentElement.classList.contains('about-live'),
    split: document.querySelector('[data-about-title]').getAttribute('aria-hidden'),
    cards: document.querySelectorAll('#about [data-storey]').length,
    rail: document.querySelectorAll('#about [data-a-rail]').length,
  }))
  check('about: live mode (pinned section in WebGL)', env.live)
  check('about: h2 accessible name is exactly "About" (split copy hidden)', h2 === 1 && env.split === 'true')
  check('about: five storey cards and a five-level rail', env.cards === 5 && env.rail === 5, JSON.stringify(env))

  // ── Hand-off: the Index's folded plan becomes About's first frame ──
  const release = []
  for (const p of [-0.08, -0.05, -0.02]) {
    await toAbout(page, p, 900)
    release.push(await readAbout(page))
  }
  await page.screenshot({ path: `${out}/about-release.png` })
  check('about: the stage keeps drawing through the hand-off (no blank frame)', release.every((r) => r.draws > 0), release.map((r) => r.draws).join(','))

  const beats = [
    ['plan', 0.0],
    ['pull', 0.08],
    ['slice', 0.17],
    ['explode', 0.28],
    ['route', 0.37],
    ['hold', HOLD_P],
    ...STOPS.map((p, i) => [`stop-${CODES[i]}`, p]),
    ['portal', PORTAL_P],
  ]
  const seen = {}
  for (const [name, p] of beats) {
    await toAbout(page, p)
    await page.screenshot({ path: `${out}/about-${name}.png` })
    seen[name] = await readAbout(page)
    if (name === 'plan') {
      // The Index's HUD, caption and labels: none left on screen once About has the sheet.
      seen.plan.chrome = await page.evaluate(() =>
        [...document.querySelectorAll('[data-index-hud], [data-index-caption], [data-index-list]')]
          .filter((el) => {
            const r = el.getBoundingClientRect()
            return Number(getComputedStyle(el).opacity) > 0.05 && r.bottom > 1 && r.top < innerHeight - 1 && r.right > 1 && r.left < innerWidth - 1
          })
          .map((el) => el.className.split(' ')[0]),
      )
      seen.plan.title = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('[data-about-title]')).transform).m42)
    }
    const o = await aboutOverlaps(page)
    check(`about 1440×900 ${name}: HUD, head, caption, rail, cards and slider clear`, o.overlaps.length === 0 && o.off.length === 0, JSON.stringify(o))
  }
  check(
    'about: hand-off lands on the plan (L04, ▽ −28.00), the title in, the Index chrome gone',
    seen.plan.view === 'Plan' && seen.plan.storey === 'L04' && seen.plan.level === '▽ −28.00' && Math.abs(seen.plan.title) < 1 && seen.plan.chrome.length === 0,
    JSON.stringify(seen.plan),
  )
  check(
    'about: the HUD names each beat (pull-out, section, exploded, overview, portal)',
    seen.pull.view === 'Pull-out' && seen.slice.view === 'Section' && seen.explode.view === 'Exploded' && seen.hold.view === 'Section A–A' && seen.portal.view === 'Portal',
    ['pull', 'slice', 'explode', 'hold', 'portal'].map((n) => seen[n].view).join(' · '),
  )
  check(
    'about: captions narrate the slice, the explode and the route; A–A marks at the slice',
    seen.slice.caption.startsWith('Section A–A') && seen.explode.caption.startsWith('Exploded') && seen.route.caption.startsWith('Your route') && seen.slice.aa === 2,
    JSON.stringify({ slice: seen.slice.caption, aa: seen.slice.aa, route: seen.route.caption }),
  )
  check('about: no card before the descent; the hold shows the slider', ['plan', 'pull', 'slice', 'explode', 'route'].every((n) => seen[n].cards.length === 0) && seen.hold.hold, JSON.stringify({ hold: seen.hold.hold }))

  // The stops: one card each, the rail and the HUD agree, the level is the storey's own.
  const cardLevels = await page.evaluate(() =>
    [...document.querySelectorAll('#about .storey__level')].map((el) => el.textContent.split('→').pop().replace(/\s+/g, ' ').trim()),
  )
  STOPS.forEach((_, i) => {
    const s = seen[`stop-${CODES[i]}`]
    check(
      `about: stop ${CODES[i]} — its card only, rail and HUD agree, level ${cardLevels[i]}`,
      s.view === 'Descent' && s.cards.join() === IDS[i] && s.rail.join() === String(i) && s.current === String(i) && s.storey === CODES[i] && s.level === cardLevels[i],
      JSON.stringify(s),
    )
  })
  check('about: the portal keeps the foundations card', seen.portal.cards.join() === IDS[4] && seen.portal.storey === 'L05', JSON.stringify(seen.portal))
  check(
    'about: bone by day, ink by the foundations (ground and header theme follow the dusk)',
    seen.plan.ground > 200 && seen.plan.theme === 'light' && seen.slice.theme === 'light' && seen[`stop-L05`].theme === 'dark' && seen.portal.ground < 40 && seen.portal.night && seen.portal.theme === 'dark',
    JSON.stringify({ plan: seen.plan.ground, portal: seen.portal.ground, themes: Object.values(seen).map((s) => s.theme[0]).join('') }),
  )
  const draws = Object.fromEntries(Object.entries(seen).map(([k, s]) => [k, s.draws]))
  const maxDraws = Math.max(...Object.values(draws))
  check('about: under 25 draw calls per frame at every beat', maxDraws > 0 && maxDraws < 25, JSON.stringify(draws))

  // Live numbers at the portal: what the renderer is doing now.
  const now = await page.evaluate(() => ({
    hidden: document.querySelector('[data-about-now]').hidden,
    draws: document.querySelector('[data-about-draws]').textContent.trim(),
    frame: document.querySelector('[data-about-frame]').textContent.trim(),
    dpr: document.querySelector('[data-about-dpr]').textContent.trim(),
    counted: Math.max(...window.__draws.frames.slice(-30)),
  }))
  check(
    'about: live numbers read the renderer (draw calls, frame time, pixel ratio)',
    !now.hidden && Number(now.draws) > 0 && Math.abs(Number(now.draws) - now.counted) <= 2 && /^\d+\.\d ms$/.test(now.frame) && Number(now.dpr) >= 1,
    JSON.stringify(now),
  )

  // The cards' counts: the live copy is written from the builders; it must equal the HTML.
  const counts = await page.evaluate(async () => {
    const html = await fetch('/').then((r) => r.text())
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const statics = [...doc.querySelectorAll('[data-a-count]')].map((el) => [el.dataset.aCount, el.textContent.trim()])
    const lives = [...document.querySelectorAll('[data-a-count]')].map((el) => [el.dataset.aCount, el.textContent.trim(), 'aCounted' in el.dataset])
    return { statics, lives }
  })
  check(
    'about: card counts equal the builders (strokes, points, blocks, stones)',
    counts.lives.length === 4 && counts.lives.every(([k, v, done], i) => done && counts.statics[i][0] === k && counts.statics[i][1] === v),
    JSON.stringify(counts.lives),
  )

  // ── The hold: the cut, a drawer, the cursor, the fly-back ──
  await toAbout(page, HOLD_P)
  await page.mouse.move(1430, 450)
  const slider = page.locator('[data-about-cut]')
  const shotA = await page.screenshot()
  await slider.focus()
  await page.keyboard.press('Home')
  await page.waitForTimeout(900)
  const closed = await readAbout(page)
  const shotB = await page.screenshot({ path: `${out}/about-hold-closed.png` })
  for (let k = 0; k < 4; k++) await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(700)
  const stepped = await readAbout(page)
  check(
    'about: the cut slider (Home, arrows) closes and opens the section',
    seen.hold.cut === '100' && closed.cut === '0' && Math.abs(Number(stepped.cut) - 20) <= 1 && !shotA.equals(shotB),
    JSON.stringify({ entry: seen.hold.cut, home: closed.cut, right4: stepped.cut }),
  )
  await page.keyboard.press('End')
  await page.evaluate(() => document.activeElement?.blur())
  await page.waitForTimeout(500)

  // Drag across the section (over the archive, clear of the cards): the cut follows.
  const ar = await storeyPoint(page, 3)
  await page.mouse.move(ar.x - 100, ar.y)
  await page.mouse.down()
  await page.mouse.move(ar.x + 20, ar.y, { steps: 6 })
  await page.mouse.move(ar.x + 150, ar.y, { steps: 6 })
  await page.waitForTimeout(300)
  const dragging = await readAbout(page)
  await page.mouse.up()
  await page.waitForTimeout(600)
  const dragged = await readAbout(page)
  check(
    'about: dragging moves the cut; the cursor reads it',
    Number(dragged.cut) > 0 && Number(dragged.cut) < 100 && /^Cut · \d+ %$/.test(dragging.label),
    JSON.stringify({ cut: dragged.cut, label: dragging.label }),
  )

  const pt = await storeyPoint(page, 2)
  await page.mouse.move(pt.x, pt.y, { steps: 4 })
  await page.waitForTimeout(900)
  const hovered = await readAbout(page)
  await page.screenshot({ path: `${out}/about-hold-drawer.png` })
  check(
    'about: hovering the shaft opens its drawer and card; the HUD and cursor read L03',
    hovered.cards.join() === IDS[2] && hovered.storey === 'L03' && hovered.level === cardLevels[2] && hovered.label === 'Go · L03 Shaft',
    JSON.stringify({ pt, cards: hovered.cards, storey: hovered.storey, level: hovered.level, label: hovered.label }),
  )
  const od = await aboutOverlaps(page)
  check('about 1440×900 hold, drawer open: the card takes the caption’s place', od.overlaps.length === 0 && od.off.length === 0 && od.kinds.includes('card'), JSON.stringify(od))
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForTimeout(3600)
  const flown = await atWork(page)
  await page.screenshot({ path: `${out}/about-flyback.png` })
  check('about: clicking a storey flies back to its section (L03 → Work)', Math.abs(flown.top) <= 8, JSON.stringify(flown))

  // ── The loop: the footer, overscroll, the fall, Enter again ──
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await page.waitForTimeout(1800)
  const end = await page.evaluate(() => {
    const f = document.querySelector('.site-footer').getBoundingClientRect()
    return { bottom: Math.round(f.bottom), top: Math.round(f.top), h: innerHeight }
  })
  await page.screenshot({ path: `${out}/about-end.png` })
  check('about: the footer is reachable before the fall', end.top < end.h && end.bottom <= end.h + 1, JSON.stringify(end))

  const landed = () =>
    page.evaluate(() => ({
      y: Math.round(window.scrollY),
      hash: location.hash,
      focus: document.activeElement?.id ?? '',
      cover: Number(getComputedStyle(document.querySelector('[data-about-cover]')).opacity),
      draws: Math.max(...window.__draws.frames.slice(-20)),
      hero: getComputedStyle(document.querySelector('[data-title]')).visibility,
    }))
  await page.mouse.move(720, 450)
  for (let k = 0; k < 8; k++) {
    await page.mouse.wheel(0, 140)
    await page.waitForTimeout(60)
  }
  await page.waitForTimeout(2400)
  const fell = await landed()
  await page.screenshot({ path: `${out}/about-fall-landed.png` })
  check(
    'about: pushing past the end falls through the portal to the corridor (top, no hash, focus on top)',
    fell.y <= 2 && fell.hash === '' && fell.focus === 'top' && fell.cover < 0.05 && fell.draws > 0 && fell.hero === 'visible',
    JSON.stringify(fell),
  )

  await page.evaluate(() => history.replaceState(null, '', '#about'))
  await toAbout(page, PORTAL_P)
  const enter = page.locator('[data-about-enter]')
  const enterOk = (await enter.isVisible()) && (await enter.getAttribute('href')) === '#top'
  await enter.click()
  await page.waitForTimeout(2400)
  const again = await landed()
  check('about: "Enter again" falls through the portal the same way', enterOk && again.y <= 2 && again.hash === '' && again.focus === 'top' && again.cover < 0.05, JSON.stringify({ enterOk, ...again }))

  // ── The rail: L03 (#about-l03) lands on the shaft's stop ──
  await toAbout(page, HOLD_P)
  await page.click('[data-a-rail="2"]')
  await page.waitForTimeout(3600)
  await settleAbout(page)
  const linked = await readAbout(page)
  check('about: the rail link L03 lands on the shaft stop', linked.cards.join() === IDS[2] && linked.storey === 'L03', JSON.stringify({ cards: linked.cards, storey: linked.storey }))

  // ── Context loss mid-pin: the night poster stands in; the card stays readable ──
  await toAbout(page, STOPS[2])
  await page.evaluate(() => document.querySelector('.gl canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
  await page.waitForTimeout(1500)
  const lost = await page.evaluate(() => ({
    fallback: document.documentElement.classList.contains('gl-fallback'),
    bg: getComputedStyle(document.querySelector('[data-about-pin]')).backgroundImage,
    card: (() => {
      const c = document.querySelector('#about-l03 .storey__card')
      return getComputedStyle(c).visibility === 'visible' && c.getBoundingClientRect().height > 100
    })(),
    marks: getComputedStyle(document.querySelector('[data-about-marks]')).display,
  }))
  const posterOk = await page.evaluate(() => fetch('/poster/about-night-desktop.jpg').then((r) => r.ok))
  await page.screenshot({ path: `${out}/about-context-lost.png` })
  check('about: context loss shows the night poster; the card stays', lost.fallback && lost.bg.includes('about-night-desktop') && lost.card && lost.marks === 'none' && posterOk, JSON.stringify(lost))

  check('about: no page errors', errors.length === 0, errors.join(' | '))
  await ctx.close()
}

/** Synthetic touch drag on the window (the loop reads touchmove past the page end). */
const touchPush = (page, dy) =>
  page.evaluate((dy) => {
    const target = document.elementFromPoint(innerWidth / 2, innerHeight / 2) ?? document.body
    const at = (y) => new Touch({ identifier: 7, target, clientX: innerWidth / 2, clientY: y })
    const y0 = innerHeight * 0.75
    const fire = (type, t) => {
      const on = type === 'touchend' ? [] : [t]
      target.dispatchEvent(new TouchEvent(type, { touches: on, targetTouches: on, changedTouches: [t], bubbles: true, cancelable: true }))
    }
    fire('touchstart', at(y0))
    for (let k = 1; k <= 10; k++) fire('touchmove', at(y0 - (dy * k) / 10))
    fire('touchend', at(y0 - dy))
  }, dy)

/** Touch (390 × 844): beats on screen, tap-tap in the hold, the split colophon, the loop. */
export async function checkAboutTouch({ browser, BASE, out, check, watch, introDone }) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const page = await ctx.newPage()
  const errors = watch(page, 'about-touch')
  await page.goto(BASE)
  await introDone(page)
  for (const [name, p] of [
    ['plan', 0],
    ['slice', 0.17],
    ['hold', HOLD_P],
    ['L03', STOPS[2]],
    ['L05', STOPS[4]],
    ['portal', PORTAL_P],
  ]) {
    await toAbout(page, p)
    await page.screenshot({ path: `${out}/about-mobile-${name}.png` })
    const o = await aboutOverlaps(page)
    check(`about 390×844 ${name}: HUD, head, caption, rail, cards and slider clear`, o.overlaps.length === 0 && o.off.length === 0, JSON.stringify(o))
    if (name === 'hold') {
      const s = await readAbout(page)
      check('about touch: the hold caption says tap, tap again', s.caption === 'Drag the cut. Tap a storey; tap again to go there.', s.caption)
    }
  }

  // The colophon in two parts: the rules at L05, the credit and the way back in at the portal.
  const part = () =>
    page.evaluate(() => {
      const shown = (sel) => {
        const el = document.querySelector(`#about-l05 ${sel}`)
        return !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0
      }
      return { rules: shown('.storey__rules'), credit: shown('.storey__credit'), enter: shown('.storey__enter') }
    })
  await toAbout(page, STOPS[4])
  const atStop = await part()
  await toAbout(page, PORTAL_P)
  const atPortal = await part()
  check(
    'about touch: the rules read at L05; the credit and "Enter again" at the portal',
    atStop.rules && !atStop.credit && !atStop.enter && !atPortal.rules && atPortal.credit && atPortal.enter,
    JSON.stringify({ atStop, atPortal }),
  )

  // Tap-tap in the hold (the datum labels are hidden on phones: keep their boxes measurable).
  await page.addStyleTag({ content: '.about-live .about__mark { display: block !important; visibility: hidden !important; }' })
  await toAbout(page, HOLD_P)
  const pt = await storeyPoint(page, 2)
  await page.touchscreen.tap(pt.x, pt.y)
  await page.waitForTimeout(1000)
  const first = await readAbout(page)
  await page.screenshot({ path: `${out}/about-mobile-drawer.png` })
  const od = await aboutOverlaps(page)
  check('about 390×844 hold, drawer open: the card takes the caption and slider’s place', od.overlaps.length === 0 && od.off.length === 0 && od.kinds.includes('card'), JSON.stringify(od))
  await page.touchscreen.tap(pt.x, pt.y)
  await page.waitForTimeout(3600)
  const flown = await atWork(page)
  check('about touch: first tap opens the shaft drawer, second tap flies to Work', first.cards.join() === IDS[2] && first.storey === 'L03' && Math.abs(flown.top) <= 8, JSON.stringify({ pt, cards: first.cards, flown }))

  // Overscroll by touch at the very end.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await page.waitForTimeout(1800)
  for (let k = 0; k < 4; k++) {
    await touchPush(page, 180)
    await page.waitForTimeout(80)
  }
  await page.waitForTimeout(2400)
  const fell = await page.evaluate(() => ({ y: Math.round(window.scrollY), hash: location.hash, focus: document.activeElement?.id ?? '' }))
  check('about touch: pushing past the end falls back to the corridor', fell.y <= 2 && fell.hash === '' && fell.focus === 'top', JSON.stringify(fell))

  check('about touch: no page errors', errors.length === 0, errors.join(' | '))
  await ctx.close()
}

/** Laptop, tablet and short viewports: the same blocks stay clear at the key beats. */
export async function checkAboutLayouts({ browser, BASE, out, check, introDone }) {
  for (const [w, h] of [
    [1280, 720],
    [1536, 730],
    [1024, 768],
    [820, 1180],
  ]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } })
    const page = await ctx.newPage()
    await page.goto(BASE)
    await introDone(page)
    await page.mouse.move(w - 6, h / 2)
    for (const [name, p] of [
      ['plan', 0],
      ['slice', 0.17],
      ['hold', HOLD_P],
      ['L01', STOPS[0]],
      ['L03', STOPS[2]],
      ['L05', STOPS[4]],
      ['portal', PORTAL_P],
    ]) {
      await toAbout(page, p)
      await page.screenshot({ path: `${out}/about-${w}x${h}-${name}.png` })
      const o = await aboutOverlaps(page)
      check(`about ${w}×${h} ${name}: HUD, head, caption, rail, cards and slider clear`, o.overlaps.length === 0 && o.off.length === 0, JSON.stringify(o))
    }
    await ctx.close()
  }
}

/** Static About (reduced motion, no WebGL, no JS): five readable storeys, matching content.ts. */
export async function checkStaticAbout(page, label, { js = true, out, check }) {
  const want = loadAbout()
  await page.locator('#about').scrollIntoViewIfNeeded()
  await page.waitForTimeout(400)
  const got = await page.evaluate(() => {
    const t = (el) => el?.textContent.replace(/\s+/g, ' ').trim() ?? null
    const s = document.getElementById('about')
    return {
      live: document.documentElement.classList.contains('about-live'),
      cards: [...s.querySelectorAll('[data-storey]')].map((li) => ({
        id: li.id,
        code: t(li.querySelector('.storey__code')),
        name: t(li.querySelector('.storey__name')),
        section: t(li.querySelector('.storey__section')),
        rule: t(li.querySelector('.storey__rule')),
        ref: t(li.querySelector('.storey__ref')),
        href: li.querySelector('.storey__go')?.getAttribute('href'),
        go: t(li.querySelector('.storey__go')),
        data: [...li.querySelectorAll(':scope .storey__card > .storey__data > div')].map((d) => [t(d.querySelector('dt')), t(d.querySelector('dd'))]),
        shown: getComputedStyle(li).display !== 'none' && getComputedStyle(li).visibility !== 'hidden' && Number(getComputedStyle(li).opacity) > 0.9 && li.getBoundingClientRect().height > 80,
      })),
      approach: [...s.querySelectorAll('.storey__rules li')].map(t),
      credit: t(s.querySelector('.storey__credit')),
      now: s.querySelector('[data-about-now]').hidden,
      cut: s.querySelector('[data-about-cut]').hidden || getComputedStyle(s.querySelector('[data-about-cut]')).display === 'none',
      poster: (() => {
        const img = s.querySelector('.about__poster img')
        return { shown: getComputedStyle(s.querySelector('.about__poster')).display !== 'none', src: img.currentSrc || img.src }
      })(),
      overflow: document.documentElement.scrollWidth - innerWidth,
    }
  })
  check(`${label}: about is static (no pin, not live)`, !got.live)
  check(`${label}: five storeys readable, in order`, got.cards.length === 5 && got.cards.every((c, i) => c.shown && c.id === IDS[i] && c.code === CODES[i]), got.cards.map((c) => `${c.id}:${c.shown}`).join(','))
  const wrong = want.cards.filter((w, i) => {
    const c = got.cards[i]
    return (
      !c ||
      c.name !== w.name ||
      c.section !== w.section ||
      c.rule !== w.rule ||
      c.href !== w.href ||
      c.go !== w.go ||
      (c.ref ?? null) !== w.ref ||
      JSON.stringify(c.data) !== JSON.stringify(w.data)
    )
  })
  check(`${label}: storey cards equal content.ts (names, rules, numbers, references, links)`, want.cards.length === 5 && wrong.length === 0, wrong.map((w) => w.code).join(','))
  check(
    `${label}: approach and credit equal content.ts; live numbers and slider hidden`,
    JSON.stringify(got.approach) === JSON.stringify(want.approach) && got.credit === `${want.role} ${want.name}` && got.now && got.cut,
    JSON.stringify({ credit: got.credit, now: got.now, cut: got.cut }),
  )
  await page.locator('.about__poster img').scrollIntoViewIfNeeded()
  await page.waitForTimeout(600)
  const poster = await page.evaluate(() => {
    const img = document.querySelector('.about__poster img')
    return { ok: img.complete && img.naturalWidth > 0, src: img.currentSrc }
  })
  check(`${label}: section poster loads`, got.poster.shown && poster.ok && poster.src.includes('about-night'), JSON.stringify(poster))
  check(`${label}: nothing overflows sideways`, got.overflow <= 0, String(got.overflow))
  if (out) await page.screenshot({ path: `${out}/${label}-about.png` })

  // "Enter again" is a plain link back to the top.
  await page.locator('[data-about-enter]').scrollIntoViewIfNeeded()
  await page.click('[data-about-enter]')
  await page.waitForTimeout(js ? 2800 : 400)
  const top = await page.evaluate(() => ({ y: Math.round(window.scrollY), hash: location.hash }))
  check(`${label}: "Enter again" returns to the top`, top.y <= 2 && (top.hash === '#top' || top.hash === ''), JSON.stringify(top))
}
