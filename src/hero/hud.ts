import { gsap } from 'gsap'
import { TYPES } from '../gl/archProfiles'
import { state } from '../state'

const GLYPHS = '▚▞#/\\<>01×+'
const INTERVAL = 0.1 // seconds between DOM writes (≤ 10 Hz)

export function pad(n: number, int: number, dec: number): string {
  const sign = n < 0 ? '−' : '+'
  const [i, d] = Math.abs(n).toFixed(dec).split('.')
  return `${sign}${i.padStart(int, '0')}${dec ? `.${d}` : ''}`
}

/** Writes text only when it changes, to avoid needless style/layout work. */
export function writer(el: HTMLElement | null): (text: string) => void {
  let last = el?.textContent ?? ''
  return (text: string) => {
    if (!el || text === last) return
    last = text
    el.textContent = text
  }
}

export function formatAngle(deg: number): string {
  return `${pad(deg, 3, 3)}°`
}

/** Label that decodes through drafting glyphs when it changes (0.32 s). */
export function scrambler(write: (text: string) => void): { to: (label: string) => void; kill: () => void } {
  let tween: gsap.core.Tween | null = null
  return {
    to: (label: string) => {
      tween?.kill()
      const proxy = { p: 0 }
      tween = gsap.to(proxy, {
        p: 1,
        duration: 0.32,
        ease: 'none',
        onUpdate: () => {
          const settled = Math.floor(proxy.p * label.length)
          let out = label.slice(0, settled)
          for (let i = settled; i < label.length; i++) out += GLYPHS[(Math.random() * GLYPHS.length) | 0]
          write(out)
        },
        onComplete: () => write(label),
      })
    },
    kill: () => tween?.kill(),
  }
}

export interface HudHandle {
  /** Begin live updates (after the intro). */
  start: () => void
  destroy: () => void
}

export function createHud(root: HTMLElement): HudHandle {
  const q = (sel: string) => root.querySelector<HTMLElement>(sel)
  const typeEl = q('[data-hud-type]')
  const write = {
    x: writer(q('[data-hud-x]')),
    y: writer(q('[data-hud-y]')),
    morph: writer(q('[data-hud-morph]')),
    depth: writer(q('[data-hud-depth]')),
    portal: writer(q('[data-hud-portal]')),
    count: writer(q('[data-hud-count]')),
    type: writer(typeEl),
  }

  let acc = 0
  let lastType = -1
  let running = false
  const scramble = scrambler(write.type)

  const update = (_time: number, deltaMs: number) => {
    acc += deltaMs / 1000
    if (acc < INTERVAL) return
    acc = 0
    const h = state.hud
    const p = state.pointer
    write.x(formatAngle(p.active ? p.x * (h.hfov / 2) : 0))
    write.y(formatAngle(p.active ? p.y * (h.vfov / 2) : 0))
    write.morph(h.morph.toFixed(2))
    write.depth(`${h.depth.toFixed(1).padStart(5, '0')} m`)
    write.portal(String(h.portal).padStart(2, '0'))
    write.count(String(h.count))
    if (h.type !== lastType) {
      lastType = h.type
      scramble.to(TYPES[h.type])
    }
  }

  return {
    start: () => {
      if (running) return
      running = true
      gsap.ticker.add(update)
    },
    destroy: () => {
      running = false
      gsap.ticker.remove(update)
      scramble.kill()
    },
  }
}
