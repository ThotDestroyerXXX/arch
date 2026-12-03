import { gsap } from 'gsap'
import { pad, scrambler, writer } from '../hero/hud'
import { state } from '../state'
import { STUDIES, formatKn } from './content'
import { FLOORS, W, buildAt, floorAt, holdAt, phaseAt } from './schedule'

const INTERVAL = 0.1 // ≤ 10 Hz DOM writes
/** Counter maxima, as built: bays, rib stones, strings, lifts. */
const COUNTS = [14, 312, 48, 9]

/**
 * Live readouts for the descent: level, floor, operation and load in the HUD; the
 * current floor's counters; the rail's active link; plan labels on the sheet.
 * Animated digits are aria-hidden copies; final values stay in .sr-only siblings.
 */
export function createWorkHud(section: HTMLElement): () => void {
  const q = (sel: string) => section.querySelector<HTMLElement>(sel)
  const write = {
    level: writer(q('[data-w-level]')),
    floor: writer(q('[data-w-floor]')),
    op: writer(q('[data-w-op]')),
    load: writer(q('[data-w-load]')),
  }
  const op = scrambler(write.op)
  const floors = Array.from(section.querySelectorAll<HTMLElement>('[data-floor]'))
  const links = Array.from(section.querySelectorAll<HTMLAnchorElement>('[data-w-rail]'))
  const labels = Array.from(section.querySelectorAll<HTMLElement>('[data-plan-label]'))

  const restore: Array<() => void> = []
  const values = floors.map((el) =>
    (['count', 'load'] as const).map((key) => {
      const live = el.querySelector<HTMLElement>(`[data-wread="${key}"]`)!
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

  let acc = INTERVAL
  let lastOp = ''
  let lastFloor = -2
  let lastHold = -2

  const update = (_t: number, deltaMs: number) => {
    const w = state.work
    // Plan labels follow the sheet every frame (they ride the camera's final rise). The
    // projection already includes the exit offset, and the pin itself moves up by the
    // same amount after the pin ends, so that offset is added back here.
    if (w.progress > W.Plan[0] - 0.01) {
      labels.forEach((el, i) => {
        el.style.transform = `translate(${w.plan[i].x.toFixed(1)}px, ${(w.plan[i].y + w.scrollOut).toFixed(1)}px)`
      })
    }

    acc += deltaMs / 1000
    if (acc < INTERVAL) return
    acc = 0
    if (!w.active) return
    const p = w.progress

    write.level(`${pad(w.level, 2, 2)} m`)
    const floor = floorAt(p)
    write.floor(String(Math.max(0, Math.min(4, floor + 1))).padStart(2, '0'))
    const phase = phaseAt(p).op
    if (phase !== lastOp) {
      lastOp = phase
      op.to(phase)
    }

    // Load: everything built so far, floor by floor.
    let load = 0
    STUDIES.forEach((s, i) => {
      const b = buildAt(i, p)
      load += s.load * b.built
      if (i !== floor) return
      const count = i === 0 || i === 3 ? b.count : Math.round(b.count * COUNTS[i])
      values[i][0](String(count))
      values[i][1](formatKn(s.load * b.built))
    })
    write.load(formatKn(load))

    const hold = holdAt(p)
    if (floor !== lastFloor || hold !== lastHold) {
      lastFloor = floor
      lastHold = hold
      const current = floor >= 0 && floor < 4 ? floor : -1
      floors.forEach((el, i) => {
        el.classList.toggle('is-current', i === current)
        el.classList.toggle('is-hold', i === hold)
      })
      links.forEach((a, i) => {
        a.classList.toggle('is-active', i === current)
        if (i === current) a.setAttribute('aria-current', 'step')
        else a.removeAttribute('aria-current')
      })
      section.classList.toggle('is-plan', floor >= 4)
      section.dataset.mechanic = hold >= 0 ? FLOORS[hold].mechanic : ''
    }
  }

  gsap.ticker.add(update)

  return () => {
    gsap.ticker.remove(update)
    op.kill()
    restore.forEach((fn) => fn())
    floors.forEach((el) => el.classList.remove('is-current', 'is-hold'))
    links.forEach((a) => {
      a.classList.remove('is-active')
      a.removeAttribute('aria-current')
    })
    labels.forEach((el) => (el.style.transform = ''))
    section.classList.remove('is-plan')
    delete section.dataset.mechanic
  }
}
