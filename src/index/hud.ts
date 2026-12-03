import { gsap } from 'gsap'
import { scrambler, writer } from '../hero/hud'
import { state } from '../state'
import { SORTS } from './content'
import { beatAt, inHold } from './schedule'

const INTERVAL = 0.1 // ≤ 10 Hz text writes
/** Code label box (CSS px, with a little air): labels that would collide are dropped. */
const LABEL_W = 44
const LABEL_H = 20
const LABEL_DY = 6

const CAPTIONS: Record<string, string> = {
  tile: 'Plan. Twenty-four footprints on one sheet.',
  rise: 'Axonometric. Each arch rises on its centring, springer to key.',
  drop: 'Elevation. One ground line, one module of span each.',
  scale: 'Same scale. Every arch at its real span.',
  gather: 'Back to one module. The sheet folds into its grid.',
  hold: '',
  fold: 'Plan again. The arches sink into their footprints.',
}

/**
 * Live readouts for the Index: view, scale, count, sort and tilt in the HUD; the beat
 * caption; the hold state; and the arch hit targets and code labels, which follow the
 * cells the layer projects each frame.
 */
export function createIndexHud(section: HTMLElement): () => void {
  const q = (sel: string) => section.querySelector<HTMLElement>(sel)
  const write = {
    view: writer(q('[data-i-view]')),
    scale: writer(q('[data-i-scale]')),
    count: writer(q('[data-i-count]')),
    sort: writer(q('[data-i-sort]')),
    tilt: writer(q('[data-i-tilt]')),
  }
  const view = scrambler(write.view)
  const caption = scrambler(writer(q('[data-index-caption]')))
  const items = Array.from(section.querySelectorAll<HTMLElement>('[data-arch]'))
  const on = items.map(() => false)
  const active = items.map(() => false)
  const labelO = items.map(() => -1)
  const want = items.map(() => false)
  const placed: number[] = []
  const rank: number[] = items.map((_, i) => i)

  let acc = INTERVAL
  let lastView = ''
  let lastBeat = ''
  let lastHold = false

  let hot = -1
  const size = (i: number) => Math.round(state.index.cells[i].w / 12)
  const byPriority = (a: number, b: number) =>
    a === hot ? -1 : b === hot ? 1 : size(b) - size(a) || state.index.cat.slot[a] - state.index.cat.slot[b]

  const update = (_t: number, deltaMs: number) => {
    const ix = state.index
    const live = ix.active && ix.progress > 0

    // Hit targets and labels: every frame (they ride the camera).
    hot = ix.hover >= 0 ? ix.hover : ix.select
    // Labels in priority order (the active arch, the larger drawings, then the sheet's
    // order); each one that would overlap a label already placed is dropped.
    rank.sort(byPriority)
    placed.length = 0
    for (const i of rank) {
      const c = ix.cells[i]
      want[i] = false
      if (!live || !c.valid || ix.cat.slot[i] < 0) continue
      const x = c.lx - LABEL_W / 2
      const y = c.y + c.h + LABEL_DY
      let free = true
      for (let k = 0; k < placed.length && free; k += 2) {
        free = Math.abs(placed[k] - x) >= LABEL_W || Math.abs(placed[k + 1] - y) >= LABEL_H
      }
      if (!free) continue
      want[i] = true
      placed.push(x, y)
    }
    items.forEach((el, i) => {
      const c = ix.cells[i]
      const show = live && c.valid
      if (show !== on[i]) {
        on[i] = show
        el.classList.toggle('is-on', show)
      }
      if (!show) return
      el.style.transform = `translate(${c.x.toFixed(1)}px, ${(c.y + ix.scrollOut).toFixed(1)}px)`
      el.style.width = `${c.w.toFixed(1)}px`
      el.style.height = `${c.h.toFixed(1)}px`
      el.style.setProperty('--lx', `${(c.lx - c.x).toFixed(1)}px`)
      const o = want[i] ? 1 : 0
      if (o !== labelO[i]) {
        labelO[i] = o
        el.style.setProperty('--label-o', String(o))
      }
      const a = i === hot
      if (a !== active[i]) {
        active[i] = a
        el.classList.toggle('is-active', a)
      }
    })

    acc += deltaMs / 1000
    if (acc < INTERVAL) return
    acc = 0
    if (!ix.active) return

    const hold = inHold(ix.progress)
    if (hold !== lastHold) {
      lastHold = hold
      ix.hold = hold
      section.classList.toggle('is-hold', hold)
    }

    const r = ix.read
    if (r.view !== lastView) {
      lastView = r.view
      view.to(r.view)
    }
    write.scale(r.scale > 0 ? `1:${Math.round(r.scale).toLocaleString('en-GB')}` : 'Fit')
    write.count(String(ix.cat.count).padStart(2, '0'))
    write.sort(SORTS.find((s) => s.id === ix.cat.sort)?.name ?? 'Family')
    write.tilt(`${r.tilt.toFixed(1)}°`)

    const beat = beatAt(ix.progress).id
    if (beat !== lastBeat) {
      lastBeat = beat
      if (CAPTIONS[beat]) caption.to(CAPTIONS[beat])
    }
  }

  gsap.ticker.add(update)

  return () => {
    gsap.ticker.remove(update)
    view.kill()
    caption.kill()
    items.forEach((el) => {
      el.classList.remove('is-on', 'is-active')
      el.style.transform = ''
      el.style.width = ''
      el.style.height = ''
      el.style.removeProperty('--label-o')
      el.style.removeProperty('--lx')
    })
    section.classList.remove('is-hold')
    state.index.hold = false
  }
}
