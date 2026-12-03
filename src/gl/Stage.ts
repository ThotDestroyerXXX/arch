import { gsap } from 'gsap'
import { Color, WebGLRenderer } from 'three'
import type { Camera, Scene } from 'three'
import { state } from '../state'
import { nightOf } from '../about/schedule'
import { PALETTE, groundUniform } from './palette'

/** One scene drawn into the shared stage. Layers draw in the order they were added. */
export interface Layer {
  readonly scene: Scene
  readonly camera: Camera
  /** Advance by dt (seconds) and push uniforms. Return false to skip drawing this frame. */
  update(dt: number): boolean
  resize(width: number, height: number): void
  /** Hairline widths are authored in CSS px; layers scale them by the device pixel ratio. */
  setPixelRatio(dpr: number): void
  /** three only compiles visible objects: show everything once so every program is built. */
  prepareCompile?(): void
  dispose(): void
}

export interface StageOptions {
  /** Fixed, full-viewport host behind the page content. */
  host: HTMLElement
  /** The loop only runs while one of these intersects the viewport. */
  sections: HTMLElement[]
  /** Coarse pointer (touch): lower DPR cap. */
  coarse: boolean
  onContextLost: () => void
  onContextRestored: () => void
}

const BONE = new Color(PALETTE.bone)
const NIGHT = new Color(PALETTE.night)

/**
 * The single WebGL context of the site: one fixed canvas behind the hero and the
 * construction section, so the hand-off between them has no seam. Owns the renderer,
 * the loop, visibility/resize/context-loss handling and adaptive quality; layers own
 * their scenes.
 */
export class Stage {
  readonly canvas: HTMLCanvasElement
  readonly coarse: boolean

  private readonly opts: StageOptions
  private readonly renderer: WebGLRenderer
  private readonly layers: Layer[] = []
  private readonly compiled = new Map<Layer, Promise<void>>()
  private readonly visible = new Set<Element>()
  private readonly io: IntersectionObserver
  private readonly ro: ResizeObserver

  private dprCap: number
  private width = 1
  private height = 1
  private lost = false
  private disposed = false
  private running = false
  private resizeTimer = 0

  private sampleFrames = 0
  private sampleTime = 0
  private adapted = false

  constructor(opts: StageOptions) {
    this.opts = opts
    this.coarse = opts.coarse
    this.dprCap = opts.coarse ? 1.25 : 1.75

    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap)
    this.renderer = new WebGLRenderer({
      antialias: dpr < 2,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    })
    this.renderer.setPixelRatio(dpr)
    this.renderer.autoClear = false
    // Counted per frame (all layers), published for the About colophon's live numbers.
    this.renderer.info.autoReset = false

    this.canvas = this.renderer.domElement
    this.canvas.setAttribute('aria-hidden', 'true')
    this.canvas.className = 'gl__canvas'
    // three sets an inline display:block, which would beat `.gl-fallback .gl { display: none }`
    // and leave a lost-context canvas covering the posters.
    this.canvas.style.removeProperty('display')
    opts.host.appendChild(this.canvas)

    this.canvas.addEventListener('webglcontextlost', this.onContextLost)
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored)
    document.addEventListener('visibilitychange', this.updateLoop)

    // IntersectionObserver only reports changed entries, so keep the visible set.
    this.io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) this.visible.add(e.target)
          else this.visible.delete(e.target)
        }
        opts.host.classList.toggle('is-off', this.visible.size === 0)
        this.updateLoop()
      },
      { threshold: 0 },
    )
    opts.sections.forEach((s) => this.io.observe(s))

    this.ro = new ResizeObserver(() => {
      window.clearTimeout(this.resizeTimer)
      this.resizeTimer = window.setTimeout(this.resize, 80)
    })
    this.ro.observe(opts.host)
    this.resize()
  }

  add(layer: Layer): void {
    this.layers.push(layer)
    layer.setPixelRatio(this.renderer.getPixelRatio())
    layer.resize(this.width, this.height)
  }

  /**
   * Compile shaders off the main thread (KHR_parallel_shader_compile where available)
   * before a layer's first frame. Memoised per layer, so calling again after add() only
   * compiles the new layer.
   */
  compile(): Promise<void> {
    const jobs = this.layers.map((layer) => {
      let job = this.compiled.get(layer)
      if (!job) {
        layer.prepareCompile?.()
        job = this.renderer.compileAsync(layer.scene, layer.camera).then(() => undefined)
        this.compiled.set(layer, job)
      }
      return job
    })
    return Promise.all(jobs).then(() => undefined)
  }

  start(): void {
    this.running = true
    this.updateLoop()
  }

  /** Deterministic single frame (poster capture). */
  renderStill(): void {
    this.draw(0)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    gsap.ticker.remove(this.tick)
    window.clearTimeout(this.resizeTimer)
    this.io.disconnect()
    this.ro.disconnect()
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost)
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored)
    document.removeEventListener('visibilitychange', this.updateLoop)
    this.layers.forEach((l) => l.dispose())
    this.layers.length = 0
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.canvas.remove()
    this.opts.host.classList.remove('is-off')
  }

  private readonly updateLoop = (): void => {
    const shouldRun = this.running && this.visible.size > 0 && !document.hidden && !this.lost && !this.disposed
    gsap.ticker.remove(this.tick)
    if (shouldRun) gsap.ticker.add(this.tick)
  }

  private readonly resize = (): void => {
    if (this.disposed) return
    const rect = this.opts.host.getBoundingClientRect()
    this.width = Math.max(1, Math.round(rect.width))
    this.height = Math.max(1, Math.round(rect.height))
    this.renderer.setSize(this.width, this.height, false)
    this.layers.forEach((l) => l.resize(this.width, this.height))
  }

  private readonly tick = (_time: number, deltaMs: number): void => {
    this.draw(Math.min(deltaMs / 1000, 1 / 20))
    this.adaptQuality(deltaMs)
    const s = state.stage
    s.frameMs += (Math.min(deltaMs, 100) - s.frameMs) * 0.1
  }

  private draw(dt: number): void {
    state.time += dt
    // Bone → night as the lights go out, back to bone when they come on again.
    const ground = groundUniform.value
    // About: dusk falls again on the way down to the foundations.
    ground.copy(BONE).lerp(NIGHT, state.dark).lerp(BONE, state.construct.invert).lerp(NIGHT, nightOf(state.about.dusk))

    const r = this.renderer
    r.info.reset()
    r.setClearColor(ground, 1)
    r.clear()
    for (const layer of this.layers) {
      if (!layer.update(dt)) continue
      r.clearDepth()
      r.render(layer.scene, layer.camera)
    }
    state.stage.draws = r.info.render.calls
    state.stage.dpr = r.getPixelRatio()
  }

  /** One-shot: drop DPR to 1 if the first second after the intro runs slow. */
  private adaptQuality(deltaMs: number): void {
    if (this.adapted || state.intro.spread < 1) return
    this.sampleFrames++
    if (this.sampleFrames < 20) return
    this.sampleTime += deltaMs
    if (this.sampleFrames < 80) return
    this.adapted = true
    const avg = this.sampleTime / 60
    if (avg > 28 && this.renderer.getPixelRatio() > 1) {
      this.dprCap = 1
      this.renderer.setPixelRatio(1)
      this.layers.forEach((l) => l.setPixelRatio(1))
      this.resize()
    }
  }

  private readonly onContextLost = (event: Event): void => {
    event.preventDefault()
    this.lost = true
    this.updateLoop()
    this.opts.onContextLost()
  }

  private readonly onContextRestored = (): void => {
    this.lost = false
    this.resize()
    this.updateLoop()
    this.opts.onContextRestored()
  }
}
