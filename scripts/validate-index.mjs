// Index ("Parallèle") checks for scripts/validate.mjs: the live pin, the catalogue, the
// arch dialog, deep links, touch, layouts, and the static / no-JS fallbacks.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Expected card data, read from the source of truth (src/index/content.ts). */
export function loadArches() {
  const src = readFileSync(fileURLToPath(new URL('../src/index/content.ts', import.meta.url)), 'utf8')
  const arches = []
  for (const m of src.matchAll(/T\(\{ name: '([^']+)'.*?rise: ([\d.]+).*?span: ([\d.]+), spanKind: '(\w+)'.*?\}, (\d+)\)/g)) {
    const [, name, rise, span, kind, n] = m
    const s = Number(span)
    const whole = kind === 'typical' || s >= 10
    const text = `${kind === 'typical' ? 'c. ' : ''}${s.toFixed(whole ? (s % 1 ? 1 : 0) : 2)} m`
    arches.push({ id: `a-${n.padStart(2, '0')}`, code: `A-${n.padStart(2, '0')}`, name, rise: Number(rise).toFixed(2), span: text })
  }
  return arches
}

const PIN_SCREENS = 8
const HOLD_P = 0.86

export async function toIndex(page, p) {
  await page.evaluate(
    ([p, n]) => {
      const s = document.getElementById('index')
      window.scrollTo(0, s.getBoundingClientRect().top + window.scrollY + p * n * window.innerHeight)
    },
    [p, PIN_SCREENS],
  )
  await page.waitForTimeout(1400)
  await settleIndex(page)
}

export async function settleIndex(page, limit = 15_000) {
  let last = ''
  let same = 0
  const t0 = Date.now()
  while (Date.now() - t0 < limit && same < 3) {
    await page.waitForTimeout(300)
    const now = await page.evaluate(
      () => `${Math.round(window.scrollY)}|${document.querySelector('[data-i-tilt]')?.textContent}|${document.querySelector('[data-i-scale]')?.textContent}`,
    )
    same = now === last ? same + 1 : 0
    last = now
  }
}

export const readIndex = (page) =>
  page.evaluate(() => {
    const s = document.getElementById('index')
    const t = (sel) => document.querySelector(sel)?.textContent.replace(/\s+/g, ' ').trim() ?? ''
    const on = [...s.querySelectorAll('.arch.is-on')]
    const controls = s.querySelector('[data-index-controls]')
    const cs = getComputedStyle(controls)
    return {
      view: t('[data-i-view]'),
      scale: t('[data-i-scale]'),
      count: t('[data-i-count]'),
      sort: t('[data-i-sort]'),
      tilt: t('[data-i-tilt]'),
      hold: s.classList.contains('is-hold'),
      on: on.length,
      bottoms: on.map((el) => Math.round(el.getBoundingClientRect().bottom)),
      controls: cs.visibility === 'visible' && Number(cs.opacity) > 0.9,
      caption: Number(getComputedStyle(s.querySelector('[data-index-caption]')).opacity),
      theme: document.documentElement.dataset.theme ?? 'light',
    }
  })

/** DOM blocks over the sheet that must never collide (and must stay on screen). */
export const indexOverlaps = (page) =>
  page.evaluate(() => {
    const s = document.getElementById('index')
    // Effective opacity: the timeline fades containers (the head), not their children.
    const vis = (el) => {
      if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') return false
      let o = 1
      for (let n = el; n && n !== s; n = n.parentElement) o *= Number(getComputedStyle(n).opacity)
      return o > 0.5
    }
    const blocks = [
      ...[...s.querySelectorAll('.index__hud .hud__line')].map((el) => ['hud', el]),
      ...[...s.querySelectorAll('.index__group')].filter(() => s.classList.contains('is-hold')).map((el) => ['controls', el]),
      ...[...s.querySelectorAll('.index__readout.is-on')].map((el) => ['readout', el]),
      ...[...s.querySelectorAll('[data-index-caption]')].map((el) => ['caption', el]),
      ...[...s.querySelectorAll('.arch.is-on .arch__label')].map((el) => ['label', el]),
      ...[...s.querySelectorAll('.index__title, .index__lede')].map((el) => ['head', el]),
      ...[...s.querySelectorAll('.arch.is-on')].map((el) => ['cell', el]),
    ]
      .filter(([, el]) => vis(el))
      .map(([kind, el]) => ({ kind, name: `${kind}:${el.textContent.replace(/\s+/g, ' ').trim().slice(0, 14)}`, r: el.getBoundingClientRect() }))
    const overlaps = []
    for (let i = 0; i < blocks.length; i++)
      for (let j = i + 1; j < blocks.length; j++) {
        const a = blocks[i].r
        const b = blocks[j].r
        const pair = `${blocks[i].kind}/${blocks[j].kind}`
        if (pair === 'controls/controls' || pair === 'head/head') continue
        // Cells only collide with the head; labels hang under their own cells by design.
        if ((blocks[i].kind === 'cell' || blocks[j].kind === 'cell') && !pair.includes('head')) continue
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps.push(`${blocks[i].name} × ${blocks[j].name}`)
      }
    const off = blocks
      .filter((b) => b.kind !== 'cell')
      .filter((b) => b.r.left < -1 || b.r.right > innerWidth + 1 || b.r.top < -1 || b.r.bottom > innerHeight + 1)
      .map((b) => b.name)
    return { overlaps, off, labels: blocks.filter((b) => b.kind === 'label').length }
  })

const cellCentre = (page, i) =>
  page.evaluate((i) => {
    const el = document.querySelector(`[data-arch="${i}"]`)
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, on: el.classList.contains('is-on') }
  }, i)

/** Live Index on desktop: the tour, the catalogue, the dialog, context loss. */
export async function checkIndexLive({ browser, BASE, out, check, watch, introDone, DRAW_COUNTER }) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addInitScript(DRAW_COUNTER)
  const page = await ctx.newPage()
  const errors = watch(page, 'index')
  await page.goto(BASE)
  await introDone(page)
  await page.mouse.move(1300, 120)

  const h2 = await page.getByRole('heading', { level: 2, name: 'Index', exact: true }).count()
  const env = await page.evaluate(() => ({
    live: document.documentElement.classList.contains('index-live'),
    split: document.querySelector('[data-index-title]').getAttribute('aria-hidden'),
    items: document.querySelectorAll('#index [data-index-list] > li').length,
  }))
  check('index: live mode (pinned parallèle in WebGL)', env.live)
  check('index: h2 accessible name is exactly "Index" (split copy hidden)', h2 === 1 && env.split === 'true')
  check('index: 24 arches in the list', env.items === 24, String(env.items))

  const tour = [
    ['release', -0.06],
    ['handoff', 0.0],
    ['tile', 0.119],
    ['rise', 0.25],
    ['axo', 0.36],
    ['elev', 0.53],
    ['truck', 0.62],
    ['true', 0.705],
    ['gather', 0.78],
    ['hold', HOLD_P],
    ['fold', 0.975],
    ['exit', 1.06],
  ]
  const seen = {}
  const draws = {}
  for (const [name, p] of tour) {
    await toIndex(page, p)
    await page.screenshot({ path: `${out}/index-${name}.png` })
    seen[name] = await readIndex(page)
    draws[name] = await page.evaluate(() => Math.max(...window.__draws.frames.slice(-30)))
  }
  check('index: the stage keeps drawing through the hand-off (no blank frame)', ['release', 'handoff', 'tile'].every((n) => draws[n] > 0), JSON.stringify(draws))
  check('index: plan beat reads Plan at θ 90°, 24 arches', seen.tile.view === 'Plan' && seen.tile.tilt === '90.0°' && seen.tile.on === 24, JSON.stringify(seen.tile))
  check('index: rise tilts to isometric (θ 35.3°)', seen.axo.view === 'Axonometric' && seen.axo.tilt === '35.3°', JSON.stringify(seen.axo))
  const b = seen.elev.bottoms
  check(
    'index: the parallèle — 24 arches on one ground line',
    seen.elev.view === 'Elevation' && seen.elev.tilt === '0.0°' && b.length === 24 && Math.max(...b) - Math.min(...b) <= 2,
    JSON.stringify({ view: seen.elev.view, n: b.length, spread: Math.max(...b) - Math.min(...b) }),
  )
  check('index: same scale reads a true drawing scale (1:N)', /^1:[\d,]+$/.test(seen.true.scale) && Number(seen.true.scale.slice(2).replace(/,/g, '')) > 500, seen.true.scale)
  check('index: controls live only in the hold', seen.hold.hold && seen.hold.controls && !seen.elev.controls && !seen.fold.controls && !seen.tile.controls, JSON.stringify({ hold: seen.hold.controls, elev: seen.elev.controls, fold: seen.fold.controls }))
  check('index: fold returns to plan', seen.fold.view === 'Plan' || Number.parseFloat(seen.fold.tilt) > 70, JSON.stringify(seen.fold))
  check('index: header theme stays light', Object.values(seen).every((s) => s.theme === 'light'))
  const maxDraws = Math.max(...Object.values(draws))
  check('index: under 25 draw calls per frame at every beat', maxDraws > 0 && maxDraws < 25, JSON.stringify(draws))

  // ── Catalogue ──
  await toIndex(page, HOLD_P)
  const pressedView = () => page.evaluate(() => [...document.querySelectorAll('[data-i-view-btn]')].map((b) => b.getAttribute('aria-pressed')).join(''))
  await page.click('[data-i-view-btn="0"]')
  await page.waitForTimeout(1500)
  const vPlan = [await pressedView(), (await readIndex(page)).view]
  await page.click('[data-i-view-btn="2"]')
  await page.waitForTimeout(1500)
  const vElev = [await pressedView(), (await readIndex(page)).view]
  await page.screenshot({ path: `${out}/index-cat-elev.png` })
  await page.click('[data-i-view-btn="1"]')
  await page.waitForTimeout(1500)
  check('index: view buttons toggle aria-pressed and the projection', vPlan[0] === 'truefalsefalse' && vPlan[1] === 'Plan' && vElev[0] === 'falsefalsetrue' && vElev[1] === 'Elevation', JSON.stringify({ vPlan, vElev }))

  const order = () => page.evaluate(() => [...document.querySelectorAll('#index [data-index-list] > li')].map((li) => li.id))
  const before = await order()
  await page.click('[data-i-sort-btn="era"]')
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${out}/index-cat-sort-mid.png` })
  await page.waitForTimeout(1800)
  const after = await order()
  const said = await page.evaluate(() => document.querySelector('[data-index-live]').textContent)
  check(
    'index: sort by era reorders the list, keeps all 24, and is announced',
    after.join() !== before.join() && new Set(after).size === 24 && said === 'Sorted by era. 24 arches.' && (await readIndex(page)).sort === 'Era',
    JSON.stringify({ first: after.slice(0, 3), said }),
  )

  await page.click('[data-i-filter="pointed"]')
  await page.waitForTimeout(2400)
  const filtered = await page.evaluate(() => {
    const pointed = [...document.querySelectorAll('#index [data-family="pointed"]')]
    return {
      count: document.querySelector('[data-i-count]').textContent,
      inert: pointed.every((el) => el.inert && !el.classList.contains('is-on')),
      said: document.querySelector('[data-index-live]').textContent,
    }
  })
  await page.screenshot({ path: `${out}/index-cat-filter.png` })
  check('index: hiding Pointed leaves 18 arches; the six are inert', filtered.count === '18' && filtered.inert && filtered.said === 'Pointed hidden. 18 arches.', JSON.stringify(filtered))

  await page.click('[data-i-scale-btn="true"]')
  await page.waitForTimeout(2400)
  const trueScale = (await readIndex(page)).scale
  await page.screenshot({ path: `${out}/index-cat-true.png` })
  check('index: Scale True shows a drawing scale', /^1:/.test(trueScale), trueScale)
  await page.click('[data-i-scale-btn="fit"]')
  await page.click('[data-i-filter="pointed"]')
  await page.click('[data-i-sort-btn="family"]')
  await page.waitForTimeout(2800)

  // Hover: solid + construction, cursor label, readout.
  const c7 = await cellCentre(page, 6)
  await page.mouse.move(c7.x, c7.y, { steps: 5 })
  await page.waitForTimeout(1200)
  const hover = await page.evaluate(() => ({
    cursor: document.querySelector('.cursor__label')?.textContent.trim(),
    readout: document.querySelector('[data-index-readout]').classList.contains('is-on'),
    active: document.querySelector('#a-07').classList.contains('is-active'),
  }))
  await page.screenshot({ path: `${out}/index-cat-hover.png` })
  check('index: hovering A-07 reads "Open · A-07" with its readout', hover.cursor?.startsWith('Open · A-07') && hover.readout && hover.active, JSON.stringify(hover))
  const hoverDraws = await page.evaluate(() => Math.max(...window.__draws.frames.slice(-30)))
  check('index: under 25 draw calls in the catalogue', hoverDraws > 0 && hoverDraws < 25, String(hoverDraws))

  // Click → dialog.
  await page.mouse.click(c7.x, c7.y)
  await page.waitForTimeout(1800)
  const opened = await page.evaluate(() => {
    const d = document.querySelector('[data-study-dialog]')
    return {
      open: d.open,
      hash: location.hash,
      focusInside: d.contains(document.activeElement),
      stopped: document.documentElement.classList.contains('lenis-stopped'),
      title: document.querySelector('[data-study-name]').textContent.trim(),
      setout: !document.querySelector('[data-view="4"]').hidden,
    }
  })
  await page.screenshot({ path: `${out}/index-dialog-orbit.png` })
  check('index: clicking A-07 opens its dialog (#index/a-07, focus inside, scroll locked)', opened.open && opened.hash === '#index/a-07' && opened.focusInside && opened.stopped && opened.title === 'Equilateral', JSON.stringify(opened))
  const pressed = []
  for (const v of [1, 2, 3, 4]) {
    await page.click(`[data-view="${v}"]`)
    await page.waitForTimeout(1500)
    await page.screenshot({ path: `${out}/index-dialog-view-${v}.png` })
    pressed.push(await page.evaluate(() => [...document.querySelectorAll('[data-view]:not([hidden])')].map((b) => b.getAttribute('aria-pressed')).join('')))
  }
  check(
    'index: dialog has a Set-out view; views toggle aria-pressed',
    opened.setout && pressed.join(' ') === 'falsetruefalsefalsefalse falsefalsetruefalsefalse falsefalsefalsetruefalse falsefalsefalsefalsetrue',
    pressed.join(' '),
  )
  await page.keyboard.press('Escape')
  await page.waitForTimeout(1400)
  const closed = await page.evaluate(() => ({
    open: document.querySelector('[data-study-dialog]').open,
    hash: location.hash,
    stopped: document.documentElement.classList.contains('lenis-stopped'),
  }))
  check('index: Esc closes the dialog and unlocks scroll', !closed.open && closed.hash === '' && !closed.stopped, JSON.stringify(closed))

  // Keyboard: Tab to an arch, Enter opens it; focus returns on close.
  await page.mouse.move(5, 450)
  await page.focus('[data-arch-open="11"]')
  await page.waitForTimeout(800)
  const kb = await page.evaluate(() => ({
    active: document.querySelector('#a-12').classList.contains('is-active'),
    ring: getComputedStyle(document.activeElement).outlineStyle !== 'none',
  }))
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1600)
  const kbOpen = await page.evaluate(() => [document.querySelector('[data-study-dialog]').open, document.querySelector('[data-study-name]').textContent.trim()])
  await page.keyboard.press('Escape')
  await page.waitForTimeout(1400)
  const kbBack = await page.evaluate(() => document.activeElement?.getAttribute('data-arch-open'))
  check('index: keyboard focus engages an arch; Enter opens it; focus returns', kb.active && kb.ring && kbOpen[0] && kbOpen[1] === 'Trefoil' && kbBack === '11', JSON.stringify({ kb, kbOpen, kbBack }))

  // Layout in the hold and on the plan: no collisions, nothing off screen.
  for (const [name, p] of [['handoff', 0.0], ['tile', 0.1], ['elev', 0.53], ['hold', HOLD_P]]) {
    await toIndex(page, p)
    if (name === 'hold') {
      const c = await cellCentre(page, 6)
      await page.mouse.move(c.x, c.y, { steps: 3 })
      await page.waitForTimeout(900)
    }
    const o = await indexOverlaps(page)
    check(`index 1440×900 ${name}: HUD, controls, readout, caption and labels clear`, o.overlaps.length === 0 && o.off.length === 0 && (name === 'handoff' || o.labels > 0), JSON.stringify(o))
  }

  // Context loss in the hold → the catalogue poster stands in.
  await page.mouse.move(5, 450)
  await toIndex(page, HOLD_P)
  await page.evaluate(() => document.querySelector('.gl canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
  await page.waitForTimeout(1500)
  const lost = await page.evaluate(() => ({
    fallback: document.documentElement.classList.contains('gl-fallback'),
    bg: getComputedStyle(document.querySelector('[data-index-pin]')).backgroundImage,
    list: getComputedStyle(document.querySelector('[data-index-list]')).display,
  }))
  const posterOk = await page.evaluate(() => fetch('/poster/index-axo-desktop.jpg').then((r) => r.ok))
  await page.screenshot({ path: `${out}/index-context-lost.png` })
  check('index: context loss shows the catalogue poster', lost.fallback && lost.bg.includes('index-axo-desktop') && lost.list === 'none' && posterOk, JSON.stringify(lost))

  check('index: no page errors', errors.length === 0, errors.join(' | '))
  await ctx.close()
}

/** /#index/a-12 lands in the catalogue and opens the arch. */
export async function checkIndexDeepLink({ browser, BASE, out, check, watch }) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const errors = watch(page, 'index-deeplink')
  await page.goto(`${BASE}#index/a-12`)
  const ok = await page
    .waitForFunction(() => document.querySelector('[data-study-dialog]')?.open, null, { timeout: 30_000 })
    .then(() => true)
    .catch(() => false)
  await page.waitForTimeout(1600)
  const env = await page.evaluate(() => ({
    title: document.querySelector('[data-study-name]').textContent.trim(),
    hold: document.getElementById('index').classList.contains('is-hold'),
  }))
  await page.screenshot({ path: `${out}/index-deeplink-a-12.png` })
  check('index deep link: #index/a-12 opens Trefoil in the catalogue', ok && env.title === 'Trefoil' && env.hold, JSON.stringify({ ok, ...env }))
  await page.keyboard.press('Escape')
  await page.waitForTimeout(1200)
  const after = await page.evaluate(() => [document.querySelector('[data-study-dialog]').open, location.hash])
  check('index deep link: Esc closes to #index', !after[0] && after[1] === '#index', JSON.stringify(after))
  check('index deep link: no page errors', errors.length === 0, errors.join(' | '))
  await ctx.close()
}

/** Touch: the first tap selects, the second opens; the sheet fits the 4 × 6 layout. */
export async function checkIndexTouch({ browser, BASE, out, check, watch, introDone }) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const page = await ctx.newPage()
  const errors = watch(page, 'index-touch')
  await page.goto(BASE)
  await introDone(page)
  for (const [name, p] of [['handoff', 0.0], ['tile', 0.1], ['elev', 0.53], ['hold', HOLD_P]]) {
    await toIndex(page, p)
    await page.screenshot({ path: `${out}/index-mobile-${name}.png` })
    const o = await indexOverlaps(page)
    check(`index 390×844 ${name}: HUD, controls, readout, caption and labels clear`, o.overlaps.length === 0 && o.off.length === 0 && (name === 'handoff' || o.labels > 0), JSON.stringify(o))
  }
  const c = await cellCentre(page, 6)
  await page.touchscreen.tap(c.x, c.y)
  await page.waitForTimeout(1200)
  const sel = await page.evaluate(() => ({
    readout: document.querySelector('[data-index-readout]').classList.contains('is-on'),
    active: document.querySelector('#a-07').classList.contains('is-active'),
    open: document.querySelector('[data-study-dialog]').open,
  }))
  await page.screenshot({ path: `${out}/index-mobile-select.png` })
  await page.touchscreen.tap(c.x, c.y)
  await page.waitForTimeout(1800)
  const opened = await page.evaluate(() => [document.querySelector('[data-study-dialog]').open, location.hash])
  await page.screenshot({ path: `${out}/index-mobile-dialog.png` })
  check('index touch: first tap selects A-07, second tap opens it', sel.readout && sel.active && !sel.open && opened[0] && opened[1] === '#index/a-07', JSON.stringify({ sel, opened }))
  await page.click('[data-study-close]')
  await page.waitForTimeout(1200)
  check('index touch: no page errors', errors.length === 0, errors.join(' | '))
  await ctx.close()
}

/** Laptop and tablet viewports: hand-off, plan, elevation and hold stay collision-free. */
export async function checkIndexLayouts({ browser, BASE, out, check, introDone }) {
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
    await page.mouse.move(5, h / 2)
    for (const [name, p] of [['handoff', 0.0], ['tile', 0.1], ['elev', 0.53], ['hold', HOLD_P]]) {
      await toIndex(page, p)
      await page.screenshot({ path: `${out}/index-${w}x${h}-${name}.png` })
      const o = await indexOverlaps(page)
      check(`index ${w}×${h} ${name}: HUD, controls, readout, caption and labels clear`, o.overlaps.length === 0 && o.off.length === 0, JSON.stringify(o))
    }
    await ctx.close()
  }
}

/** Static catalogue (reduced motion, no WebGL, no JS): 24 readable cards matching content.ts. */
export async function checkStaticIndex(page, label, { js = true, out, check }) {
  const arches = loadArches()
  const cards = await page.evaluate(() =>
    [...document.querySelectorAll('#index [data-index-list] > li')].map((li) => ({
      id: li.id,
      name: li.querySelector('.arch__name')?.textContent.trim(),
      code: li.querySelector('.arch__code')?.textContent.trim(),
      rise: li.querySelector('[data-arch-rise]')?.textContent.trim(),
      span: li.querySelector('[data-arch-span]')?.textContent.replace(/ /g, ' ').trim(),
      shown: getComputedStyle(li).display !== 'none' && li.getBoundingClientRect().height > 100,
      fig: getComputedStyle(li.querySelector('.arch__fig')).backgroundImage,
    })),
  )
  const live = await page.evaluate(() => document.documentElement.classList.contains('index-live'))
  check(`${label}: index is static (no pin, not live)`, !live)
  check(`${label}: 24 arch cards, all visible`, cards.length === 24 && cards.every((c) => c.shown), String(cards.filter((c) => c.shown).length))
  const wrong = arches.filter((a, i) => {
    const c = cards[i]
    return !c || c.id !== a.id || c.name !== a.name || c.code !== a.code || c.rise !== a.rise || c.span !== a.span
  })
  check(`${label}: card data equals content.ts (codes, names, rise, span)`, arches.length === 24 && wrong.length === 0, wrong.map((a) => a.code).join(','))
  const sprite = await page.evaluate(() => fetch('/poster/index-sprite.jpg').then((r) => r.ok))
  check(`${label}: cards crop the elevation plate`, sprite && cards.every((c) => c.fig.includes('index-sprite')))
  const controls = await page.evaluate(() => {
    const c = document.querySelector('[data-index-controls]')
    return { shown: !c.hidden && getComputedStyle(c).display !== 'none', open: [...document.querySelectorAll('[data-arch-open]')].filter((b) => !b.hidden).length }
  })
  if (!js) {
    check(`${label}: catalogue controls and open buttons hidden without JS`, !controls.shown && controls.open === 0, JSON.stringify(controls))
    return
  }
  check(`${label}: sort and filter controls shown; every card opens`, controls.shown && controls.open === 24, JSON.stringify(controls))
  await page.click('[data-i-sort-btn="era"]')
  await page.click('[data-i-filter="flat"]')
  await page.waitForTimeout(300)
  const sorted = await page.evaluate(() => ({
    first: document.querySelector('#index [data-index-list] > li').id,
    hidden: [...document.querySelectorAll('#index [data-family="flat"]')].every((li) => getComputedStyle(li).display === 'none'),
  }))
  check(`${label}: sort reorders the cards, filter hides a family`, sorted.first !== 'a-01' && sorted.hidden, JSON.stringify(sorted))
  await page.click('[data-i-filter="flat"]')
  await page.click('[data-i-sort-btn="family"]')
  await page.locator('[data-arch-open="6"]').scrollIntoViewIfNeeded()
  await page.click('[data-arch-open="6"]')
  await page.waitForTimeout(500)
  const dlg = await page.evaluate(() => {
    const sprite = document.querySelector('[data-study-sprite]')
    return {
      open: document.querySelector('[data-study-dialog]').open,
      hash: location.hash,
      title: document.querySelector('[data-study-name]').textContent.trim(),
      sprite: !sprite.hidden && getComputedStyle(sprite).display !== 'none',
      poster: !document.querySelector('[data-study-poster]').hidden,
    }
  })
  if (out) await page.screenshot({ path: `${out}/${label}-index-dialog.png` })
  check(`${label}: arch dialog opens with its plate crop`, dlg.open && dlg.hash === '#index/a-07' && dlg.title === 'Equilateral' && dlg.sprite && !dlg.poster, JSON.stringify(dlg))
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  const back = await page.evaluate(() => [document.querySelector('[data-study-dialog]').open, document.activeElement?.getAttribute('data-arch-open')])
  check(`${label}: Esc closes the arch dialog and returns focus`, !back[0] && back[1] === '6', JSON.stringify(back))
}
