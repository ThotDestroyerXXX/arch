import { gsap } from 'gsap'
import { scrambler, writer } from '../hero/hud'
import { state } from '../state'
import { STOREYS, formatLevel } from './layout'
import { CUT_CLOSED, CUT_OPEN, storeyAt } from './frame'
import { B, beatAt, cardAt, inHold, nightOf } from './schedule'

const INTERVAL = 0.1 // ≤ 10 Hz text writes
const NOW_INTERVAL = 0.25 // live numbers at 4 Hz

const CAPTIONS: Record<string, string> = {
  pull: 'Section. The building rises around the archive.',
  slice: 'Section A–A. The plane cuts every storey open.',
  explode: 'Exploded. Five storeys, one building.',
  route: 'Your route. In at the corridor, down to the foundations.',
  hold: 'Drag the cut. Hover a storey; click to go there.',
}
const HOLD_TOUCH = 'Drag the cut. Tap a storey; tap again to go there.'

/** The Stage's ground (bone → night, mixed in linear light, as three does) for the scrims. */
const BONE = [0xe8, 0xe4, 0xdc]
const NIGHT = [0x0e, 0x0e, 0x0d]
const toLin = (c: number) => {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const toSrgb = (v: number) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))
function groundAt(dusk: number): string {
  const k = nightOf(dusk)
  const c = BONE.map((b, i) => toSrgb(toLin(b) + (toLin(NIGHT[i]) - toLin(b)) * k))
  return `rgb(${c[0]} ${c[1]} ${c[2]})`
}

/**
 * Live readouts for About: view, scale, level and storey in the HUD; the beat caption;
 * the storey cards (one per stop of the descent, or the hovered storey's drawer in the
 * hold); the rail; the level datums and A–A marks, which follow what the layer projects;
 * the cut slider's value; the foundations' live numbers; night (.is-night).
 */
export function createAboutHud(section: HTMLElement, coarse: boolean): () => void {
  const q = (sel: string) => section.querySelector<HTMLElement>(sel)
  const qa = (sel: string) => Array.from(section.querySelectorAll<HTMLElement>(sel))
  const write = {
    view: writer(q('[data-a-view]')),
    scale: writer(q('[data-a-scale]')),
    level: writer(q('[data-a-level]')),
    storey: writer(q('[data-a-storey]')),
    draws: writer(q('[data-about-draws]')),
    frame: writer(q('[data-about-frame]')),
    dpr: writer(q('[data-about-dpr]')),
  }
  const view = scrambler(write.view)
  const caption = scrambler(writer(q('[data-about-caption]')))
  const cards = qa('[data-storey]')
  const rail = qa('[data-a-rail]')
  const marks = qa('[data-a-mark]')
  const aa = qa('[data-a-aa]')
  const cut = q('[data-about-cut]')
  const now = q('[data-about-now]')
  if (now) now.hidden = false
  if (cut) cut.hidden = false

  // The cards' numbers, rewritten from the builders' own counts once the layer exists
  // (the static copy must agree: scripts/validate-about.mjs compares the two).
  const counted = qa('[data-a-count]')
  let countsDone = false
  const writeCounts = () => {
    const c = state.about.counts as Record<string, number>
    if (!counted.every((el) => c[el.dataset.aCount ?? ''] > 0)) return
    countsDone = true
    for (const el of counted) {
      el.textContent = c[el.dataset.aCount!].toLocaleString('en-GB').replace(/,/g, ' ')
      el.dataset.aCounted = ''
    }
  }

  const cardOnState = cards.map(() => false)
  const markOn = marks.map(() => false)
  const aaOn = [false, false]
  let acc = INTERVAL
  let nowAcc = NOW_INTERVAL
  let lastView = ''
  let lastBeat = ''
  let lastHold = false
  let lastRail = -2
  let lastNight = false
  let lastRailed = false
  let lastPortal = false
  let lastCut = -1
  let lastDusk = -1
  let lastScrim = -1

  const toggle = (el: HTMLElement, on: boolean, flags: boolean[], i: number, cls = 'is-on') => {
    if (flags[i] === on) return
    flags[i] = on
    el.classList.toggle(cls, on)
  }

  const update = (_t: number, deltaMs: number) => {
    const ab = state.about
    const live = ab.active && (ab.progress > 0 || ab.handoff > 0)
    const p = ab.progress
    const shift = ab.scrollOut

    // Scrims under the header and rail take the ground's colour as it darkens.
    if (Math.abs(ab.dusk - lastDusk) > 0.002) {
      lastDusk = ab.dusk
      section.style.setProperty('--about-ground', groundAt(ab.dusk))
    }
    const scrim = live ? Math.round(Math.min(1, Math.max(0, (p - 0.05) / 0.05)) * 100) / 100 : 0
    if (scrim !== lastScrim) {
      lastScrim = scrim
      section.style.setProperty('--about-scrim', String(scrim))
    }

    // Datums and A–A marks: every frame (they ride the camera).
    marks.forEach((el, i) => {
      const m = ab.marks[i]
      const on = live && m.valid
      toggle(el, on, markOn, i)
      if (on) el.style.transform = `translate(${(m.x - 6).toFixed(1)}px, ${(m.y - shift - 16).toFixed(1)}px) translateX(-100%)`
    })
    const cm = ab.cutMark
    aa.forEach((el, i) => {
      const on = live && cm.valid
      toggle(el, on, aaOn, i)
      if (on) el.style.transform = `translate(${(cm.x - 4).toFixed(1)}px, ${((i === 0 ? cm.top - 22 : cm.bottom + 8) - shift).toFixed(1)}px)`
    })

    // Cards: the descent's stop, the portal's colophon, or the hovered storey in the hold.
    const hold = live && inHold(p)
    const hot = ab.hover >= 0 ? ab.hover : ab.select
    const show = !live ? -1 : hold ? hot : cardAt(p)
    cards.forEach((el, i) => toggle(el, show === i, cardOnState, i))

    acc += deltaMs / 1000
    nowAcc += deltaMs / 1000
    if (nowAcc >= NOW_INTERVAL && live && p >= B.tour[0]) {
      nowAcc = 0
      const s = state.stage
      write.draws(String(s.draws))
      write.frame(`${s.frameMs.toFixed(1)} ms`)
      write.dpr(String(Math.round(s.dpr * 100) / 100))
    }
    if (acc < INTERVAL) return
    acc = 0
    if (!countsDone) writeCounts()
    if (!ab.active) return

    if (hold !== lastHold) {
      lastHold = hold
      ab.hold = hold
      section.classList.toggle('is-hold', hold)
      if (!hold) {
        ab.hover = -1
        ab.select = -1
      }
    }
    const railed = live && p >= B.hold[0] - 0.004
    if (railed !== lastRailed) {
      lastRailed = railed
      section.classList.toggle('is-railed', railed)
    }
    // The colophon is split on small screens: the rules at the L05 stop, the credit and
    // the way back in at the portal.
    const portal = live && p >= B.portal[0]
    if (portal !== lastPortal) {
      lastPortal = portal
      section.classList.toggle('is-portal', portal)
    }
    const night = ab.dusk > 0.5
    if (night !== lastNight) {
      lastNight = night
      section.classList.toggle('is-night', night)
    }

    const r = ab.read
    if (r.view !== lastView) {
      lastView = r.view
      view.to(r.view)
    }
    write.scale(r.scale > 0 ? `1:${Math.max(1, Math.round(r.scale / 10) * 10).toLocaleString('en-GB')}` : '—')
    // In the hold the hovered storey's own level; else the layer's (the stop's floor).
    write.level(formatLevel(hold && hot >= 0 ? STOREYS[hot].floor : r.level))
    const storey = hold && hot >= 0 ? hot : storeyAt(p)
    write.storey(storey >= 0 ? STOREYS[storey].code : '—')

    const active = hold && hot >= 0 ? hot : storey
    if (active !== lastRail) {
      lastRail = active
      rail.forEach((el, i) => {
        el.classList.toggle('is-active', i === active)
        if (i === active) el.setAttribute('aria-current', 'step')
        else el.removeAttribute('aria-current')
      })
    }

    // The slider reads the cut (0 % = closed, 100 % = open across the whole section).
    if (cut) {
      const pct = Math.round(((ab.cut - CUT_CLOSED) / (CUT_OPEN - CUT_CLOSED)) * 100)
      const v = Math.max(0, Math.min(100, pct))
      if (v !== lastCut) {
        lastCut = v
        cut.setAttribute('aria-valuenow', String(v))
        cut.setAttribute('aria-valuetext', `Open across ${v}%`)
      }
    }

    const beat = beatAt(p).id
    if (beat !== lastBeat) {
      lastBeat = beat
      const text = beat === 'hold' && coarse ? HOLD_TOUCH : CAPTIONS[beat]
      if (text) caption.to(text)
    }
  }

  gsap.ticker.add(update)

  return () => {
    gsap.ticker.remove(update)
    view.kill()
    caption.kill()
    ;[...cards, ...marks, ...aa].forEach((el) => {
      el.classList.remove('is-on')
      el.style.transform = ''
    })
    rail.forEach((el) => {
      el.classList.remove('is-active')
      el.removeAttribute('aria-current')
    })
    section.classList.remove('is-hold', 'is-railed', 'is-night', 'is-portal')
    section.style.removeProperty('--about-ground')
    section.style.removeProperty('--about-scrim')
    if (now) now.hidden = true
    if (cut) cut.hidden = true
    state.about.hold = false
  }
}
