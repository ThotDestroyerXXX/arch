import { gsap } from 'gsap'
import { burstAt, chapterAt } from '../construct/schedule'
import { state } from '../state'
import { floorAt } from '../work/schedule'
import type { Sfx } from '../work/schedule'
import { onSfx } from '../work/sfx'
import { ARCHES, FAMILIES } from '../index/content'
import { storeyAt } from '../about/frame'

/** Base pitch per arch typology (Hz): Roman A1, Gothic B1, Parabolic G1, Brutalist E1. */
const TYPE_PITCH = [55, 61.74, 49, 41.2]
/** Section A–A: the drone steps down a scale as the descent goes down the storeys (A1 → D1). */
const STOREY_PITCH = [55, 49, 43.65, 41.2, 36.71]
const LEVEL = 0.16
/** Construction ticks: at most 16 a second, however fast the scroll. */
const TICK_GAP = 1 / 16

interface Graph {
  ctx: AudioContext
  master: GainNode
  filter: BiquadFilterNode
  /** Dry bus for the pencil ticks (skips the drone's lowpass). */
  ticks: GainNode
  /** Dry bus for the Work construction one-shots. */
  hits: GainNode
  white: AudioBuffer
  oscs: OscillatorNode[]
  noise: AudioBufferSourceNode
  lfo: OscillatorNode
}

function brownNoise(ctx: AudioContext): AudioBuffer {
  const length = ctx.sampleRate * 2
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  let last = 0
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1
    last = (last + 0.02 * white) / 1.02
    data[i] = last * 3.5
  }
  return buffer
}

function buildGraph(): Graph {
  const ctx = new AudioContext()
  const master = ctx.createGain()
  master.gain.value = 0

  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 520
  filter.Q.value = 0.8

  const comp = ctx.createDynamicsCompressor()
  filter.connect(master).connect(comp).connect(ctx.destination)
  const ticks = ctx.createGain()
  ticks.gain.value = 0.32
  ticks.connect(master)
  const hits = ctx.createGain()
  hits.gain.value = 0.55
  hits.connect(master)
  const white = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const wd = white.getChannelData(0)
  for (let i = 0; i < wd.length; i++) wd[i] = Math.random() * 2 - 1

  const base = TYPE_PITCH[0]
  const voices: Array<[OscillatorType, number, number, number]> = [
    ['sine', 0.5, 0, 0.55], // sub
    ['triangle', 1, -6, 0.32],
    ['triangle', 1.5, 7, 0.16], // fifth
    ['sine', 2.002, 0, 0.08],
  ]
  const oscs = voices.map(([type, ratio, detune, gain]) => {
    const osc = ctx.createOscillator()
    osc.type = type
    osc.frequency.value = base * ratio
    osc.detune.value = detune
    const g = ctx.createGain()
    g.gain.value = gain
    osc.connect(g).connect(filter)
    osc.start()
    return osc
  })

  // "Concrete air": band-passed brown noise.
  const noise = ctx.createBufferSource()
  noise.buffer = brownNoise(ctx)
  noise.loop = true
  const band = ctx.createBiquadFilter()
  band.type = 'bandpass'
  band.frequency.value = 380
  band.Q.value = 0.6
  const noiseGain = ctx.createGain()
  noiseGain.gain.value = 0.22
  noise.connect(band).connect(noiseGain).connect(filter)
  noise.start()

  // Slow breathing on the filter.
  const lfo = ctx.createOscillator()
  lfo.frequency.value = 0.07
  const lfoGain = ctx.createGain()
  lfoGain.gain.value = 140
  lfo.connect(lfoGain).connect(filter.frequency)
  lfo.start()

  return { ctx, master, filter, ticks, hits, white, oscs, noise, lfo }
}

/** A decaying sine sweep: the body of thuds, slams and steps. */
function body(g: Graph, at: number, from: number, to: number, gain: number, decay: number): void {
  const osc = g.ctx.createOscillator()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(from, at)
  osc.frequency.exponentialRampToValueAtTime(to, at + decay)
  const env = g.ctx.createGain()
  env.gain.setValueAtTime(0.0001, at)
  env.gain.exponentialRampToValueAtTime(gain, at + 0.006)
  env.gain.exponentialRampToValueAtTime(0.0001, at + decay)
  osc.connect(env).connect(g.hits)
  osc.start(at)
  osc.stop(at + decay + 0.02)
}

/** Filtered noise burst: grit, shatter, pour, cut. */
function grit(g: Graph, at: number, type: BiquadFilterType, freq: number, q: number, gain: number, attack: number, decay: number): void {
  const src = g.ctx.createBufferSource()
  src.buffer = g.white
  const f = g.ctx.createBiquadFilter()
  f.type = type
  f.frequency.value = freq
  f.Q.value = q
  const env = g.ctx.createGain()
  env.gain.setValueAtTime(0.0001, at)
  env.gain.exponentialRampToValueAtTime(gain, at + attack)
  env.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay)
  src.connect(f).connect(env).connect(g.hits)
  src.start(at, Math.random() * 0.5)
  src.stop(at + attack + decay + 0.02)
}

/** Work construction one-shots (src/work/schedule.ts sfxMarkers). */
function oneShot(g: Graph, kind: Sfx): void {
  const now = g.ctx.currentTime
  switch (kind) {
    case 'thud': // a voussoir ring landing
      body(g, now, 120, 48, 0.55, 0.22)
      grit(g, now, 'lowpass', 900, 0.7, 0.12, 0.003, 0.08)
      break
    case 'shatter':
      grit(g, now, 'highpass', 2400, 0.6, 0.45, 0.002, 0.5)
      body(g, now, 90, 40, 0.4, 0.3)
      break
    case 'clack': // stone on stone, timber on timber
      body(g, now, 900 + Math.random() * 300, 500, 0.18, 0.05)
      break
    case 'creak': // chain links taking load: slow FM
      {
        const car = g.ctx.createOscillator()
        const mod = g.ctx.createOscillator()
        const modGain = g.ctx.createGain()
        car.type = 'sawtooth'
        car.frequency.value = 180
        mod.frequency.setValueAtTime(7, now)
        mod.frequency.linearRampToValueAtTime(3, now + 1.1)
        modGain.gain.value = 60
        mod.connect(modGain).connect(car.frequency)
        const f = g.ctx.createBiquadFilter()
        f.type = 'bandpass'
        f.frequency.value = 700
        f.Q.value = 4
        const env = g.ctx.createGain()
        env.gain.setValueAtTime(0.0001, now)
        env.gain.exponentialRampToValueAtTime(0.12, now + 0.25)
        env.gain.exponentialRampToValueAtTime(0.0001, now + 1.2)
        car.connect(f).connect(env).connect(g.hits)
        car.start(now)
        mod.start(now)
        car.stop(now + 1.25)
        mod.stop(now + 1.25)
      }
      break
    case 'whoosh':
      {
        const src = g.ctx.createBufferSource()
        src.buffer = g.white
        const f = g.ctx.createBiquadFilter()
        f.type = 'bandpass'
        f.Q.value = 1.4
        f.frequency.setValueAtTime(300, now)
        f.frequency.exponentialRampToValueAtTime(2600, now + 0.6)
        f.frequency.exponentialRampToValueAtTime(400, now + 1.2)
        const env = g.ctx.createGain()
        env.gain.setValueAtTime(0.0001, now)
        env.gain.exponentialRampToValueAtTime(0.35, now + 0.5)
        env.gain.exponentialRampToValueAtTime(0.0001, now + 1.25)
        src.connect(f).connect(env).connect(g.hits)
        src.start(now)
        src.stop(now + 1.3)
      }
      break
    case 'step':
      body(g, now, 70, 45, 0.35, 0.12)
      grit(g, now, 'bandpass', 1800, 2, 0.08, 0.002, 0.05)
      break
    case 'slam':
      body(g, now, 70, 28, 1, 0.7)
      grit(g, now, 'lowpass', 1400, 0.5, 0.5, 0.002, 0.45)
      break
    case 'pour':
      grit(g, now, 'lowpass', 500, 0.9, 0.3, 0.4, 1.2)
      break
    case 'cut':
      grit(g, now, 'bandpass', 3200, 6, 0.25, 0.01, 0.35)
      body(g, now + 0.3, 110, 40, 0.5, 0.3)
      break
    case 'land':
      body(g, now, 220, 110, 0.25, 0.6)
      body(g, now + 0.12, 330, 165, 0.16, 0.7)
      break
  }
}

/** A pencil tick: a short, bright blip with a fast exponential decay. */
function tick(g: Graph, accent: boolean): void {
  const { ctx } = g
  const now = ctx.currentTime
  const osc = ctx.createOscillator()
  osc.type = 'sine'
  osc.frequency.value = (accent ? 1320 : 2200) + Math.random() * 240
  const env = ctx.createGain()
  env.gain.setValueAtTime(0.0001, now)
  env.gain.exponentialRampToValueAtTime(accent ? 0.5 : 0.3, now + 0.004)
  env.gain.exponentialRampToValueAtTime(0.0001, now + (accent ? 0.12 : 0.05))
  osc.connect(env).connect(g.ticks)
  osc.start(now)
  osc.stop(now + 0.14)
}

/**
 * Opt-in ambient drone, synthesised with Web Audio (no audio files).
 * Off by default; the AudioContext is created on the first click.
 */
export function createSound(button: HTMLButtonElement): () => void {
  if (!('AudioContext' in window)) return () => {}

  const stateLabel = button.querySelector<HTMLElement>('[data-sound-state]')
  let graph: Graph | null = null
  let enabled = false
  let lastType = -1
  let lastPitch = 0
  let acc = 0
  let seenTicks = state.construct.ticks
  let lastTick = 0
  let lastHit = 0
  let suspendTimer = 0

  button.hidden = false

  const render = () => {
    button.setAttribute('aria-pressed', String(enabled))
    if (stateLabel) stateLabel.textContent = enabled ? 'On' : 'Off'
  }

  const update = (_time: number, deltaMs: number) => {
    if (!graph || !enabled) return
    const { ctx, oscs, filter } = graph
    const now = ctx.currentTime
    const c = state.construct

    // Ticks every frame (rate-limited), the drone at 10 Hz.
    if (c.ticks !== seenTicks) {
      const fresh = c.ticks - seenTicks
      seenTicks = c.ticks
      if (fresh > 0 && now - lastTick >= TICK_GAP) {
        lastTick = now
        tick(graph, fresh > 1)
      }
    }

    acc += deltaMs
    if (acc < 100) return
    acc = 0

    // In the drawings the chapter sets the pitch; in the corridor, the nearest portal;
    // in the descent, the floor's typology.
    const drawing = c.active && c.handoff > 0.5
    const chapter = drawing ? chapterAt(c.progress) : null
    const w = state.work
    const floor = w.active && w.progress > 0.04 ? Math.min(3, Math.max(0, floorAt(w.progress))) : -1
    // In the Index, the family of the arch under the pointer (same order as the typologies).
    const ix = state.index
    const hot = ix.active ? (ix.hover >= 0 ? ix.hover : ix.select >= 0 ? ix.select : ix.overlay.arch) : -1
    const family = hot >= 0 ? FAMILIES.findIndex((f) => f.id === ARCHES[hot].family) : -1
    // In Section A–A, the storey the descent is on (or the one hovered in the overview).
    const ab = state.about
    const abHot = ab.hold ? (ab.hover >= 0 ? ab.hover : ab.select) : -1
    const storey = ab.active && ab.progress > 0.02 ? (abHot >= 0 ? abHot : storeyAt(ab.progress)) : -1
    const typology = family >= 0 ? family : floor >= 0 ? floor : chapter ? chapter.index : state.hud.type
    const type = storey >= 0 ? 10 + storey : typology
    // Lights out drops the drone a fourth; lights on brings it back.
    const dark = state.dark * (1 - c.invert)
    const pitch = storey >= 0 ? STOREY_PITCH[storey] : TYPE_PITCH[typology] * (1 - 0.25 * dark)
    if (type !== lastType || Math.abs(pitch - lastPitch) > 0.05) {
      lastType = type
      lastPitch = pitch
      const ratios = [0.5, 1, 1.5, 2.002]
      oscs.forEach((osc, i) => osc.frequency.setTargetAtTime(pitch * ratios[i], now, 1.1))
    }
    const speed = Math.min(Math.abs(state.scroll.velocity) / 2500, 1)
    const burst = drawing ? burstAt(c.progress) : 0
    const cutoff =
      (520 + speed * 2600 + (state.fly.approach + state.fly.pass) * 450) * (1 - 0.5 * dark) + burst * 1400 + w.speed * 1800
    filter.frequency.setTargetAtTime(cutoff, now, 0.25)
  }

  const fadeTo = (level: number, time = 0.6) => {
    if (!graph) return
    graph.master.gain.setTargetAtTime(level, graph.ctx.currentTime, time / 3)
  }

  const enable = async () => {
    graph ??= buildGraph()
    window.clearTimeout(suspendTimer)
    await graph.ctx.resume()
    seenTicks = state.construct.ticks
    fadeTo(LEVEL, 1.2)
    gsap.ticker.add(update)
    onSfx((kind) => {
      if (!graph || !enabled) return
      // Rate-limit like the ticks: a fast scrub never machine-guns.
      const now = graph.ctx.currentTime
      if (now - lastHit < 0.045) return
      lastHit = now
      oneShot(graph, kind)
    })
  }

  const disable = () => {
    if (!graph) return
    fadeTo(0, 0.5)
    gsap.ticker.remove(update)
    onSfx(null)
    const g = graph
    suspendTimer = window.setTimeout(() => void g.ctx.suspend(), 900)
  }

  const onClick = () => {
    enabled = !enabled
    render()
    if (enabled) void enable()
    else disable()
  }

  const onVisibility = () => {
    if (!enabled || !graph) return
    if (document.hidden) disable()
    else void enable()
  }

  button.addEventListener('click', onClick)
  document.addEventListener('visibilitychange', onVisibility)
  render()

  return () => {
    button.removeEventListener('click', onClick)
    document.removeEventListener('visibilitychange', onVisibility)
    gsap.ticker.remove(update)
    onSfx(null)
    window.clearTimeout(suspendTimer)
    if (graph) {
      graph.oscs.forEach((o) => o.stop())
      graph.noise.stop()
      graph.lfo.stop()
      void graph.ctx.close()
      graph = null
    }
    enabled = false
    render()
    button.hidden = true
  }
}
