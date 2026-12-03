// Renders the procedural scenes in ?poster mode (canvas only, deterministic frame) and saves
// the static fallbacks used under prefers-reduced-motion, without WebGL, or before JS boots.
//
//   node scripts/capture-poster.mjs [name-filter]      e.g. `construct` or `hero-mobile`
//
// Output (public/poster/):
//   hero-{desktop,mobile}.jpg              the corridor
//   construct-{1..4}-{desktop,mobile}.jpg  each chapter's finished construction
//   work-{1..4}-{desktop,mobile}.jpg       each study, built, mid-hold
//   work-plan-{desktop,mobile}.jpg         the plan sheet at the bottom of the shaft
//   index-axo-{desktop,mobile}.jpg         the Index catalogue in axonometric (context lost)
//   index-sprite.jpg                       6 × 4 elevations, one per static card (each cell
//                                          1.716 × 2.239 modules: the viewport keeps that)
//   about-night-{desktop,mobile}.jpg       Section A–A at night, cut open, the route drawn
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const outDir = fileURLToPath(new URL('../public/poster/', import.meta.url))
const PORT = 5188

const DESKTOP = { viewport: { width: 1920, height: 1080 }, scale: 1, coarse: false }
const MOBILE = { viewport: { width: 390, height: 844 }, scale: 2, coarse: true }
const filter = process.argv[2] ?? ''
const targets = [
  { name: 'hero-desktop', query: 'poster', ...DESKTOP },
  { name: 'hero-mobile', query: 'poster', ...MOBILE },
  ...[1, 2, 3, 4].flatMap((n) => [
    { name: `construct-${n}-desktop`, query: `poster=construct-${n}`, ...DESKTOP },
    { name: `construct-${n}-mobile`, query: `poster=construct-${n}`, ...MOBILE },
  ]),
  ...['1', '2', '3', '4', 'plan'].flatMap((n) => [
    { name: `work-${n}-desktop`, query: `poster=work-${n}`, ...DESKTOP },
    { name: `work-${n}-mobile`, query: `poster=work-${n}`, ...MOBILE },
  ]),
  { name: 'index-axo-desktop', query: 'poster=index-axo', ...DESKTOP },
  { name: 'index-axo-mobile', query: 'poster=index-axo', ...MOBILE },
  { name: 'index-sprite', query: 'poster=index-sprite', viewport: { width: 1380, height: 1200 }, scale: 2, coarse: false },
  { name: 'about-night-desktop', query: 'poster=about-night', ...DESKTOP },
  { name: 'about-night-mobile', query: 'poster=about-night', ...MOBILE },
].filter((t) => t.name.includes(filter))

await mkdir(outDir, { recursive: true })
const server = await createServer({ root, server: { port: PORT, strictPort: true }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})

try {
  for (const t of targets) {
    const context = await browser.newContext({
      viewport: t.viewport,
      deviceScaleFactor: t.scale,
      hasTouch: t.coarse,
      isMobile: t.coarse,
    })
    const page = await context.newPage()
    page.on('pageerror', (e) => console.error(`[${t.name}] pageerror: ${e.message}`))
    await page.goto(`http://localhost:${PORT}/?${t.query}`)
    await page.waitForFunction(() => window.__archPosterReady === true, null, { timeout: 60_000 })
    const path = `${outDir}${t.name}.jpg`
    await page.screenshot({ path, type: 'jpeg', quality: 84 })
    console.log(`saved ${path}`)
    await context.close()
  }
} finally {
  await browser.close()
  await server.close()
}
