import { gsap } from 'gsap'
import { formatAngle, scrambler, writer } from '../hero/hud'
import { state } from '../state'
import { CHAPTERS, INVERT, TOTAL_STEPS, chapterAt, readoutAt, stepAt } from './schedule'
import type { Readout } from './schedule'

const INTERVAL = 0.1 // ≤ 10 Hz DOM writes

/**
 * Live readouts for the pinned section: HUD (step, operation, R, θ), the current
 * chapter's numbers, the rail's active link, and the lights-on class. Values come from
 * schedule.ts, so they count with the drawing.
 *
 * The animated digits are aria-hidden copies; each value's final text stays readable
 * for assistive tech in an .sr-only sibling.
 */
export function createConstructHud(section: HTMLElement): () => void {
  const q = (sel: string) => section.querySelector<HTMLElement>(sel)
  const write = {
    step: writer(q('[data-c-step]')),
    steps: writer(q('[data-c-steps]')),
    op: writer(q('[data-c-op]')),
    r: writer(q('[data-c-r]')),
    theta: writer(q('[data-c-theta]')),
  }
  const op = scrambler(write.op)
  write.steps(String(TOTAL_STEPS).padStart(2, '0'))

  const chapters = CHAPTERS.map((ch) => section.querySelector<HTMLElement>(`[data-chapter="${ch.id}"]`)!)
  const links = CHAPTERS.map((ch) => section.querySelector<HTMLAnchorElement>(`[data-rail-link="${ch.id}"]`))

  // Split every value into an sr-only final copy + an aria-hidden live copy.
  const restore: Array<() => void> = []
  const values = chapters.map((el) =>
    Array.from(el.querySelectorAll<HTMLElement>('[data-read]')).map((live) => {
      const final = live.textContent ?? ''
      const sr = document.createElement('span')
      sr.className = 'sr-only'
      sr.textContent = final
      live.before(sr)
      live.setAttribute('aria-hidden', 'true')
      restore.push(() => {
        sr.remove()
        live.removeAttribute('aria-hidden')
        live.textContent = final
      })
      return writer(live)
    }),
  )

  const readout: Readout = { values: ['', '', '', ''], r: 0, theta: 0 }
  const step = { n: 0, op: '' }
  let acc = INTERVAL
  let lastOp = ''
  let lastChapter = -2
  let lit = false

  const update = (_t: number, deltaMs: number) => {
    acc += deltaMs / 1000
    if (acc < INTERVAL) return
    acc = 0
    const p = state.construct.progress

    stepAt(p, step)
    write.step(String(step.n).padStart(2, '0'))
    if (step.op !== lastOp) {
      lastOp = step.op
      op.to(step.op)
    }

    const ch = chapterAt(p)
    const index = ch ? ch.index : -1
    if (ch) {
      readoutAt(ch, p, readout)
      values[ch.index].forEach((w, i) => w(readout.values[i]))
      write.r(readout.r.toFixed(3))
      write.theta(formatAngle(readout.theta))
    }

    if (index !== lastChapter) {
      lastChapter = index
      chapters.forEach((el, i) => el.classList.toggle('is-current', i === index))
      links.forEach((a, i) => {
        a?.classList.toggle('is-active', i === index)
        if (i === index) a?.setAttribute('aria-current', 'step')
        else a?.removeAttribute('aria-current')
      })
    }

    const nowLit = p >= (INVERT.start + INVERT.end) / 2
    if (nowLit !== lit) {
      lit = nowLit
      section.classList.toggle('is-lit', lit)
    }
  }

  gsap.ticker.add(update)

  return () => {
    gsap.ticker.remove(update)
    op.kill()
    restore.forEach((fn) => fn())
    section.classList.remove('is-lit')
    chapters.forEach((el) => el.classList.remove('is-current'))
    links.forEach((a) => {
      a?.classList.remove('is-active')
      a?.removeAttribute('aria-current')
    })
  }
}
