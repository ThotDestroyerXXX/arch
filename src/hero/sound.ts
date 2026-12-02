import { gsap } from 'gsap'
import { burstAt, chapterAt } from '../construct/schedule'
import { state } from '../state'

/** Base pitch per arch typology (Hz): Roman A1, Gothic B1, Parabolic G1, Brutalist E1. */
const TYPE_PITCH = [55, 61.74, 49, 41.2]
const LEVEL = 0.16
/** Construction ticks: at most 16 a second, however fast the scroll. */
const TICK_GAP = 1 / 16

interface Graph {
  ctx: AudioContext
  master: GainNode
  filter: BiquadFilterNode
  /** Dry bus for the pencil ticks (skips the drone's lowpass). */
  ticks: GainNode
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

  return { ctx, master, filter, ticks, oscs, noise, lfo }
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

    // In the drawings the chapter sets the pitch; in the corridor, the nearest portal.
    const drawing = c.active && c.handoff > 0.5
    const chapter = drawing ? chapterAt(c.progress) : null
    const type = chapter ? chapter.index : state.hud.type
    // Lights out drops the drone a fourth; lights on brings it back.
    const dark = state.dark * (1 - c.invert)
    const pitch = TYPE_PITCH[type] * (1 - 0.25 * dark)
    if (type !== lastType || Math.abs(pitch - lastPitch) > 0.05) {
      lastType = type
      lastPitch = pitch
      const ratios = [0.5, 1, 1.5, 2.002]
      oscs.forEach((osc, i) => osc.frequency.setTargetAtTime(pitch * ratios[i], now, 1.1))
    }
    const speed = Math.min(Math.abs(state.scroll.velocity) / 2500, 1)
    const burst = drawing ? burstAt(c.progress) : 0
    const cutoff = (520 + speed * 2600 + (state.fly.approach + state.fly.pass) * 450) * (1 - 0.5 * dark) + burst * 1400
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
  }

  const disable = () => {
    if (!graph) return
    fadeTo(0, 0.5)
    gsap.ticker.remove(update)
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
