import {
  BufferAttribute,
  Color,
  DataTexture,
  DoubleSide,
  FloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NearestFilter,
  NormalBlending,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Sphere,
  Vector2,
  Vector3,
  Vector4,
} from 'three'
import type { BufferGeometry, Material } from 'three'
import { ARCHES, COUNT } from '../../index/content'
import { EY, STARRED, WORK_K, createFrame, frameAt, gridDims } from '../../index/layout'
import type { Cat } from '../../index/layout'
import { B, HOLD_AT, clamp01, smooth } from '../../index/schedule'
import { state } from '../../state'
import { PALETTE, groundUniform } from '../palette'
import type { Layer } from '../Stage'
import { createStrokeGeometry } from '../construct/strokes'
import type { Sketch } from '../construct/strokes'
import strokeVert from '../construct/shaders/stroke.vert.glsl?raw'
import strokeFrag from '../construct/shaders/stroke.frag.glsl?raw'
import concrete from '../shaders/concrete.glsl?raw'
import { PLAN } from '../work/studies'
import { PLAN_END, planHalf } from '../work/rig'
import { emitSfx } from '../../work/sfx'
import { buildDrawings } from './drawings'
import { EXTENT, PLINTH_H, PROFILES, STONES, TEX_H, TEX_W, stoneTexture } from './profiles'
import stoneVert from './shaders/stone.vert.glsl?raw'
import stoneFrag from './shaders/stone.frag.glsl?raw'
import groundFrag from './shaders/ground.frag.glsl?raw'
import groundVert from '../work/shaders/ground.vert.glsl?raw'

type U = Record<string, { value: unknown }>

const LIGHT = new Vector3(-0.45, 0.72, 0.55).normalize()
const SAMPLES = 24
/** Usable part of the screen for the sheet (fractions): HUD on top, copy and controls below. */
const MARGIN_LAND = { l: 0.05, r: 0.05, t: 0.13, b: 0.2 }
const MARGIN_PORT = { l: 0.05, r: 0.05, t: 0.13, b: 0.27 }
/** In the catalogue hold the controls take the bottom (two rows; four on phones). */
const MARGIN_LAND_HOLD = { l: 0.05, r: 0.05, t: 0.13, b: 0.24 }
const MARGIN_PORT_HOLD = { l: 0.05, r: 0.05, t: 0.13, b: 0.34 }
/** Dialog: the model keeps the part of the screen the panel leaves. */
const MARGIN_DIALOG_LAND = { l: 0.04, r: 0.4, t: 0.12, b: 0.1 }
const MARGIN_DIALOG_PORT = { l: 0.06, r: 0.06, t: 0.08, b: 0.62 }
const PX_PER_M_96DPI = 1 / 0.000264583

interface StrokeSet {
  mesh: Mesh
  material: ShaderMaterial
  xf: Vector4[]
  t: Vector4[]
}

interface Fit {
  target: Vector3
  halfH: number
}

/**
 * "Index": the parallèle. 24 arch types drawn as one kit of stones on one sheet; the
 * camera is orthographic (plan → axonometric → elevation), like the drawings it imitates.
 * Starts from Work's plan sheet pixel for pixel and folds back to a plan at the end.
 * Driven by state.index (src/index/schedule.ts, layout.ts); the catalogue writes the
 * order, filter, view and scale; the arch dialog takes over the camera.
 */
export class IndexLayer implements Layer {
  readonly scene = new Scene()
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.5, 4000)

  private readonly materials: Material[] = []
  private readonly geometries: BufferGeometry[] = []
  private readonly texture: DataTexture
  private readonly common: U
  private readonly su: U
  private readonly ground: { mesh: Mesh; u: U }
  private readonly stones: Mesh
  private readonly planSet: StrokeSet
  private readonly overSet: StrokeSet
  private readonly frame = createFrame()

  private width = 1
  private height = 1
  private dpr = 1
  private readonly bend = { x: 0, y: 0 }
  private readonly fitA: Fit = { target: new Vector3(), halfH: 1 }
  private readonly fitB: Fit = { target: new Vector3(), halfH: 1 }
  private readonly right = new Vector3()
  private readonly up = new Vector3()
  private readonly fwd = new Vector3()
  private readonly v = new Vector3()
  private readonly corner = new Vector3()
  private readonly orbit = { yaw: 0.6, pitch: 0.32, zoom: 1, arch: -1 }
  private readonly soloCat: Cat
  /** Build per type last frame: a keystone landing clacks (forward scroll only, rate-limited). */
  private readonly prevBuild = new Float32Array(COUNT)
  private clackGap = 0
  private readonly poster: number

  constructor() {
    this.poster = state.index.solo
    this.common = {
      uGround: groundUniform,
      uBone: { value: new Color(PALETTE.bone) },
      uConcrete: { value: new Color(PALETTE.concrete) },
      uConcreteDark: { value: new Color(PALETTE.concreteDark) },
      uInk: { value: new Color(PALETTE.ink) },
      uSignal: { value: new Color(PALETTE.signal) },
      uLightDir: { value: LIGHT },
      uLineWidth: { value: 1 },
      uDpr: { value: 1 },
    }

    // ── Sheet: the drafting floor, in Work's metres for a seamless hand-off ──
    const plane = new PlaneGeometry(6000, 6000)
    plane.rotateX(-Math.PI / 2)
    this.geometries.push(plane)
    const gu: U = {
      ...this.common,
      uGridXf: { value: new Vector3(1 / WORK_K, PLAN.centre[0], PLAN.centre[1]) },
      uGrid: { value: 1 },
    }
    const gm = this.track(new ShaderMaterial({ vertexShader: groundVert, fragmentShader: concrete + groundFrag, uniforms: gu }))
    const gmesh = new Mesh(plane, gm)
    gmesh.frustumCulled = false
    gmesh.renderOrder = 0
    this.scene.add(gmesh)
    this.ground = { mesh: gmesh, u: gu }

    // ── Stones: 24 × 18 instances, one draw ──
    this.texture = new DataTexture(stoneTexture(), TEX_W, TEX_H, RGBAFormat, FloatType)
    this.texture.minFilter = NearestFilter
    this.texture.magFilter = NearestFilter
    this.texture.needsUpdate = true
    const vec4s = () => Array.from({ length: COUNT }, () => new Vector4())
    this.su = {
      ...this.common,
      uStones: { value: this.texture },
      uTo: { value: vec4s() },
      uFrom: { value: vec4s() },
      uAnim: { value: vec4s() },
      uMorph: { value: vec4s() },
      uSolo: { value: -1 },
      uPlinthH: { value: PLINTH_H },
      uClip: { value: new Vector4(0, 0, 0, 1e9) },
    }
    const stoneMat = this.track(
      new ShaderMaterial({ vertexShader: stoneVert, fragmentShader: concrete + stoneFrag, side: DoubleSide, uniforms: this.su }),
    )
    const sg = this.stoneGeometry()
    this.stones = new Mesh(sg, stoneMat)
    this.stones.frustumCulled = false
    this.stones.renderOrder = 2
    this.scene.add(this.stones)

    // ── Drawings: plan (on the sheet, depth-tested) and overlay (over the stones) ──
    const d = buildDrawings()
    this.planSet = this.strokes(d.ground, true, 1)
    this.overSet = this.strokes(d.overlay, false, 4)

    const poster = this.poster
    this.soloCat = {
      slot: ARCHES.map((_, i) => i),
      from: ARCHES.map((_, i) => i),
      fly: ARCHES.map(() => 1),
      sink: ARCHES.map(() => 0),
      count: COUNT,
      plan: 0,
      elev: poster === 3 ? 1 : 0,
      scale: 0,
    }
  }

  private track<T extends Material>(m: T): T {
    this.materials.push(m)
    return m
  }

  /** One quad prism per instance; shapes come from the stone texture. */
  private stoneGeometry(): InstancedBufferGeometry {
    const vert: number[] = []
    const uv: number[] = []
    const index: number[] = []
    const quadUv = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]
    // Front (z+) and back faces: corners 0–3.
    for (const [front, face] of [
      [1, 0],
      [0, 1],
    ]) {
      const base = vert.length / 4
      for (let c = 0; c < 4; c++) {
        vert.push(c, front, face, 0)
        uv.push(quadUv[c][0], quadUv[c][1])
      }
      if (front) index.push(base, base + 1, base + 2, base, base + 2, base + 3)
      else index.push(base, base + 2, base + 1, base, base + 3, base + 2)
    }
    // Sides: edge k → k+1, front then back.
    for (let k = 0; k < 4; k++) {
      const base = vert.length / 4
      const k1 = (k + 1) % 4
      vert.push(k, 1, 2 + k, 0, k1, 1, 2 + k, 0, k1, 0, 2 + k, 0, k, 0, 2 + k, 0)
      uv.push(0, 0, 1, 0, 1, 1, 0, 1)
      index.push(base, base + 2, base + 1, base, base + 3, base + 2)
    }
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(vert.length / 4 * 3), 3))
    g.setAttribute('aVert', new BufferAttribute(new Float32Array(vert), 4))
    g.setAttribute('aUv', new BufferAttribute(new Float32Array(uv), 2))
    g.setIndex(index)
    const ids = new Float32Array(COUNT * STONES * 2)
    for (let t = 0; t < COUNT; t++) for (let k = 0; k < STONES; k++) ids.set([t, k], (t * STONES + k) * 2)
    g.setAttribute('aId', new InstancedBufferAttribute(ids, 2))
    g.instanceCount = COUNT * STONES
    g.boundingSphere = new Sphere(new Vector3(), 1e5)
    this.geometries.push(g)
    return g
  }

  private strokes(sketch: Sketch, depthTest: boolean, order: number): StrokeSet {
    const geometry = createStrokeGeometry(sketch.strokes, SAMPLES)
    this.geometries.push(geometry)
    const xf = Array.from({ length: COUNT }, () => new Vector4(0, 0, 0, 1))
    const t = Array.from({ length: COUNT }, () => new Vector4())
    const material = this.track(
      new ShaderMaterial({
        vertexShader: strokeVert,
        fragmentShader: strokeFrag,
        defines: { SAMPLES: SAMPLES.toFixed(1), GROUPED: '', GROUPS: String(COUNT) },
        transparent: true,
        depthTest,
        depthWrite: false,
        blending: NormalBlending,
        side: DoubleSide,
        uniforms: {
          uProgress: { value: 1 },
          uResolution: { value: new Vector2(1, 1) },
          uDpr: { value: 1 },
          uPointer: { value: new Vector3(-1e4, -1e4, 0) },
          uLensRadius: { value: 1 },
          uLensPush: { value: 0 },
          uWarp: { value: 0 },
          uWarpPhase: { value: 0 },
          uInvert: { value: 1 },
          uBone: { value: new Color(PALETTE.bone) },
          uInk: { value: new Color(PALETTE.ink) },
          uSignal: { value: new Color(PALETTE.signal) },
          uSnapId: { value: -1 },
          uAlpha: { value: 1 },
          uGroupXf: { value: xf },
          uGroupT: { value: t },
        },
      }),
    )
    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.renderOrder = order
    this.scene.add(mesh)
    return { mesh, material, xf, t }
  }

  prepareCompile(): void {
    this.scene.traverse((o) => (o.visible = true))
  }

  setPixelRatio(dpr: number): void {
    this.dpr = dpr
    ;(this.common.uLineWidth as { value: number }).value = dpr
    ;(this.common.uDpr as { value: number }).value = dpr
    this.syncResolution()
  }

  resize(width: number, height: number): void {
    this.width = width
    this.height = height
    this.syncResolution()
  }

  private syncResolution(): void {
    for (const s of [this.planSet, this.overSet]) {
      ;(s.material.uniforms.uResolution.value as Vector2).set(this.width * this.dpr, this.height * this.dpr)
      s.material.uniforms.uDpr.value = this.dpr
    }
  }

  // ── Camera ──

  private basis(yaw: number, pitch: number): void {
    const cp = Math.cos(pitch)
    const sp = Math.sin(pitch)
    const cy = Math.cos(yaw)
    const sy = Math.sin(yaw)
    this.right.set(cy, 0, -sy)
    this.up.set(-sp * sy, cp, -sp * cy)
    this.fwd.set(-cp * sy, -sp, -cp * cy)
  }

  /**
   * Orthographic fit of a world box at the current basis, inside the usable part of the
   * screen (margins as fractions). Writes the target (on the box's mid depth) and half height.
   */
  private fit(box: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }, m: typeof MARGIN_LAND, out: Fit, pad = 1.04): Fit {
    let u0 = Infinity
    let u1 = -Infinity
    let v0 = Infinity
    let v1 = -Infinity
    let w0 = Infinity
    let w1 = -Infinity
    for (let i = 0; i < 8; i++) {
      const c = this.corner.set(i & 1 ? box.x1 : box.x0, i & 2 ? box.y1 : box.y0, i & 4 ? box.z1 : box.z0)
      const u = c.dot(this.right)
      const v = c.dot(this.up)
      const w = c.dot(this.fwd)
      u0 = Math.min(u0, u)
      u1 = Math.max(u1, u)
      v0 = Math.min(v0, v)
      v1 = Math.max(v1, v)
      w0 = Math.min(w0, w)
      w1 = Math.max(w1, w)
    }
    const aspect = this.width / this.height
    const availW = 1 - m.l - m.r
    const availH = 1 - m.t - m.b
    const halfH = Math.max((v1 - v0) / 2 / availH, (u1 - u0) / 2 / (availW * aspect)) * pad
    const du = (m.l - m.r) * halfH * aspect
    const dv = (m.b - m.t) * halfH
    const cu = (u0 + u1) / 2 - du
    const cv = (v0 + v1) / 2 - dv
    out.target
      .copy(this.right)
      .multiplyScalar(cu)
      .addScaledVector(this.up, cv)
      .addScaledVector(this.fwd, (w0 + w1) / 2)
    out.halfH = halfH
    return out
  }

  private place(target: Vector3, halfH: number, depth: number, shiftY: number): void {
    const cam = this.camera
    const aspect = this.width / this.height
    const dist = depth + 20
    cam.position.copy(target).addScaledVector(this.fwd, -dist)
    cam.up.copy(this.up)
    cam.lookAt(this.v.copy(target))
    cam.left = -halfH * aspect
    cam.right = halfH * aspect
    cam.top = halfH
    cam.bottom = -halfH
    cam.near = 0.5
    cam.far = dist * 2 + depth * 2
    cam.setViewOffset(this.width, this.height, 0, shiftY, this.width, this.height)
    cam.updateProjectionMatrix()
    cam.updateMatrixWorld()
  }

  // ── Frame ──

  update(dt: number): boolean {
    const ix = state.index
    const o = ix.overlay
    const solo = this.poster
    const overlay = o.t > 0.0005 && o.arch >= 0
    if (solo < 0 && !overlay) {
      if (!ix.active) return false
      if (ix.progress <= 0 && ix.handoff <= 0) return false
    }

    const portrait = this.width < this.height
    let p = ix.progress
    const cat: Cat = solo >= 0 ? this.soloCat : ix.cat
    if (solo === 0) p = B.tile[1] + 0.002
    else if (solo === 1 || solo === 3) p = HOLD_AT
    else if (solo === 2) p = B.drop[1] - 0.004
    const f = frameAt(p, cat, portrait, this.frame)
    const releasing = solo < 0 && p <= 0

    // ── Per-type uniforms ──
    const uTo = this.su.uTo.value as Vector4[]
    const uFrom = this.su.uFrom.value as Vector4[]
    const uAnim = this.su.uAnim.value as Vector4[]
    const uMorph = this.su.uMorph.value as Vector4[]
    const hover = solo === 3 ? -1 : ix.hover >= 0 ? ix.hover : ix.select
    for (let i = 0; i < COUNT; i++) {
      const ty = f.types[i]
      uTo[i].set(ty.to.x, ty.to.y, ty.to.z, ty.to.s)
      uFrom[i].set(ty.from.x, ty.from.y, ty.from.z, ty.from.s)
      const b = solo === 3 ? 1 : ty.build
      const solid = solo >= 0 ? 1 : ix.solid[i]
      uAnim[i].set(b, ty.fly, ty.sink, solid)
      // The key flashes signal as it lands; the active arch keeps it.
      const pr = PROFILES[i]
      // Landing time as in stone.vert; the flash is gone by the end of the build.
      const land = 0.3 + pr.stones[pr.keystone].order * 0.4 + 0.14
      const flash = b >= 1 ? 0 : smooth(land - 0.04, land, b) * (1 - smooth(land + 0.02, 0.985, b))
      if (solo < 0 && this.prevBuild[i] < land && b >= land && b - this.prevBuild[i] < 0.5 && this.clackGap <= 0) {
        emitSfx('clack')
        this.clackGap = 1 / 14
      }
      this.prevBuild[i] = b
      const active = i === hover || (overlay && i === o.arch) ? 1 : 0
      const morph = ix.morph.a === i ? ix.morph.b : ix.morph.b === i ? ix.morph.a : -1
      uMorph[i].set(Math.max(morph, 0), morph >= 0 ? ix.morph.t : 0, Math.max(flash, active), 0)

      // Drawings follow the arch (no per-stone stagger) and reveal per channel.
      const fe = ty.fly * ty.fly * (3 - 2 * ty.fly)
      const s = ty.from.s * Math.pow(ty.to.s / ty.from.s, fe)
      for (const set of [this.planSet, this.overSet]) {
        set.xf[i].set(ty.from.x + (ty.to.x - ty.from.x) * fe, ty.from.y + (ty.to.y - ty.from.y) * fe, ty.from.z + (ty.to.z - ty.from.z) * fe, s)
      }
      const planT = releasing ? (STARRED.includes(i) ? ix.handoff : 0) : ty.plan
      const centring = smooth(0.2, 0.36, b) * (1 - smooth(0.84, 0.99, b))
      const construct = solo === 3 ? 0 : overlay && i === o.arch ? Math.max(ix.construct[i], o.view === 4 ? 1 : 0) : ix.construct[i]
      const dimsT = overlay ? 0 : ty.dims
      // Footprints stay put in plan; they re-draw once a reshuffled arch has landed.
      // In the dialog only the open arch keeps its drawings.
      const keep = overlay && i !== o.arch ? 1 - smooth(0, 0.5, o.t) : 1
      // The cell frame leaves first when the dialog opens (the footprint stays).
      const planK = planT * smooth(0.85, 1, ty.fly) * keep
      this.planSet.t[i].set(planK, overlay ? planK * (1 - smooth(0, 0.5, o.t)) : planK, 0, 0)
      this.overSet.t[i].set(0, centring * (1 - ty.sink) * keep, dimsT * keep, construct)
    }
    this.clackGap -= dt
    this.su.uSolo.value = overlay && o.t > 0.02 ? o.arch : -1

    // ── Camera ──
    this.smoothBend(dt)
    const cam = f.cam
    let yaw = cam.yaw
    let pitch = cam.pitch
    // Pointer parallax: a whisper, only off the plan and elevation axes.
    const tilt = Math.sin(Math.min(pitch, Math.PI / 2 - pitch) * 2)
    yaw += this.bend.x * 0.035 * tilt
    pitch += this.bend.y * 0.025 * tilt
    this.basis(yaw, pitch)
    const m = this.margins(portrait ? MARGIN_PORT : MARGIN_LAND, portrait ? MARGIN_PORT_HOLD : MARGIN_LAND_HOLD, f.catalogue)
    const fit = this.fit(cam.box, m, this.fitA)
    let target = fit.target
    let halfH = fit.halfH
    let shiftY = 0

    // Truck: a close window sliding along the strip.
    if (cam.truck > 0) {
      const w = this.fit({ x0: cam.truckX - 2.4, x1: cam.truckX + 2.4, y0: 0, y1: EXTENT.y, z0: 0, z1: 0 }, m, this.fitB)
      target.lerp(w.target, cam.truck)
      halfH = halfH * Math.pow(w.halfH / halfH, cam.truck)
    }

    // Hand-off: Work's final plan frame, pixel for pixel (same metres per pixel, centre and
    // portrait offset), released over the tile slide.
    if (cam.handoff > 0 && solo < 0) {
      const aspect = this.width / this.height
      const hh = WORK_K * PLAN_END * planHalf(aspect)
      this.v.set(0, 0, 0)
      target.lerp(this.v, cam.handoff)
      halfH = halfH * Math.pow(hh / halfH, cam.handoff)
      shiftY = (aspect >= 1 ? 0 : this.height * 0.07) * cam.handoff
    }

    // Sprite poster: exact plate, one cell per (width / cols) × (height / rows) px.
    if (solo === 3) {
      const { cols, rows } = gridDims(portrait)
      const cw = EXTENT.x * 2 + 0.2
      this.basis(0, 0)
      target = this.v.set(0, rows * EY * 0.5 - 0.275, 0)
      halfH = Math.max(rows * EY * 0.5, (cols * cw * 0.5) / (this.width / this.height))
    }

    // Dialog: orbit the chosen arch where it stands.
    if (overlay) {
      const e = o.t * o.t * (3 - 2 * o.t)
      const orb = this.orbitPose(dt, portrait)
      target.lerp(orb.target, e)
      halfH = halfH * Math.pow(orb.halfH / halfH, e)
      shiftY *= 1 - e
      // Blend the basis toward the orbit's.
      const oy = this.orbit.yaw
      const op = this.orbit.pitch
      this.basis(yaw + (oy - yaw) * e, pitch + (op - pitch) * e)
    }

    shiftY += solo < 0 ? ix.scrollOut : 0
    const span = Math.max(cam.box.x1 - cam.box.x0, cam.box.z1 - cam.box.z0, cam.box.y1 - cam.box.y0)
    this.place(target, halfH, span + 10, shiftY)

    // Section in the dialog: cut at the arch's mid depth, seen from the front.
    const clip = this.su.uClip.value as Vector4
    if (overlay && o.view === 2 && o.t > 0.5) {
      const z = f.types[o.arch].to.z
      clip.set(0, 0, 1, z)
    } else clip.set(0, 0, 0, 1e9)

    // Sheet: drawn once Work has handed over (during the hand-off Work's floor is the sheet).
    this.ground.mesh.visible = !releasing || ix.handoff >= 1
    // The grid comes in as the camera leaves Work's frame (Work's floor has none at that
    // height), is lighter in axo, gone edge-on and quieter at true scale.
    const sp = Math.sin(pitch)
    const fromWork = solo < 0 && p < B.tile[1] ? 1 - cam.handoff : 1
    this.ground.u.uGrid.value =
      fromWork * smooth(0.03, 0.2, pitch) * (0.45 + 0.55 * sp ** 4) * (1 - 0.7 * clamp01(f.trueness * 1.5))

    this.writeCells(f)
    this.writeCompass(f, hover, halfH, pitch, overlay || solo >= 0)
    this.writeReadouts(f, halfH, overlay ? pitch : f.cam.pitch)
    return true
  }

  private readonly mix = { l: 0, r: 0, t: 0, b: 0 }

  private margins(a: typeof MARGIN_LAND, b: typeof MARGIN_LAND, t: number): typeof MARGIN_LAND {
    const m = this.mix
    m.l = a.l + (b.l - a.l) * t
    m.r = a.r + (b.r - a.r) * t
    m.t = a.t + (b.t - a.t) * t
    m.b = a.b + (b.b - a.b) * t
    return m
  }

  private smoothBend(dt: number): void {
    const p = state.pointer
    const k = 1 - Math.exp(-dt * 2.5)
    const tx = p.active ? p.x : 0
    const ty = p.active ? p.y : 0
    this.bend.x += (tx - this.bend.x) * k
    this.bend.y += (ty - this.bend.y) * k
  }

  private readonly orbitOut: Fit = { target: new Vector3(), halfH: 1 }

  /** The arch dialog: orbit / plan / section / elevation / construction, eased. */
  private orbitPose(dt: number, portrait: boolean): Fit {
    const o = state.index.overlay
    const ob = this.orbit
    if (ob.arch !== o.arch) {
      ob.arch = o.arch
      ob.yaw = o.yaw
      ob.pitch = o.pitch
      ob.zoom = o.zoom
    }
    // Presets: plan from above; section and elevation from the front; construction too.
    const presets = [
      [o.yaw, o.pitch],
      [0, Math.PI / 2 - 0.0001],
      [0, 0],
      [0, 0],
      [0, 0],
    ]
    const [ty, tp] = presets[o.view] ?? presets[0]
    const k = 1 - Math.exp(-dt * 7)
    ob.yaw += (ty - ob.yaw) * k
    ob.pitch += (tp - ob.pitch) * k
    ob.zoom += (o.zoom - ob.zoom) * k
    const ty0 = this.frame.types[o.arch].to
    const pr = PROFILES[o.arch]
    const s = ty0.s
    const b = pr.bounds
    const d = pr.depth / 2 + 0.06
    this.basis(ob.yaw, ob.pitch)
    const fit = this.fit(
      { x0: ty0.x + b.x0 * s, x1: ty0.x + b.x1 * s, y0: ty0.y - 0.2 * s, y1: ty0.y + b.y1 * s, z0: ty0.z - d * s, z1: ty0.z + d * s },
      portrait ? MARGIN_DIALOG_PORT : MARGIN_DIALOG_LAND,
      this.orbitOut,
      1.08,
    )
    fit.halfH *= ob.zoom
    return fit
  }

  /** Each visible arch's screen rect (CSS px) for the DOM hit targets and labels. */
  private writeCells(f: ReturnType<typeof createFrame>): void {
    const cells = state.index.cells
    const g = f.groundness
    for (let i = 0; i < COUNT; i++) {
      const c = cells[i]
      const ty = f.types[i]
      const pr = PROFILES[i]
      // Not yet drawn (the tile beat draws the footprints outward): no target, no label.
      if (!ty.shown || state.index.cat.slot[i] < 0 || (ty.plan < 0.3 && ty.build < 0.02)) {
        c.valid = false
        continue
      }
      const pl = ty.to
      const b = pr.bounds
      const s = pl.s
      const hx = Math.max(Math.max(b.x1, -b.x0) * s, 1.05 * g)
      const hz = Math.max((pr.depth / 2 + 0.06) * s, 1.05 * g)
      let x0 = Infinity
      let x1 = -Infinity
      let y0 = Infinity
      let y1 = -Infinity
      for (let k = 0; k < 8; k++) {
        this.v
          .set(pl.x + (k & 1 ? hx : -hx), k & 2 ? pl.y + b.y1 * s * Math.max(ty.build, 0.02) : pl.y - 0.24 * s * ty.dims, pl.z + (k & 4 ? hz : -hz))
          .project(this.camera)
        const x = (this.v.x * 0.5 + 0.5) * this.width
        const y = (1 - (this.v.y * 0.5 + 0.5)) * this.height
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
      }
      c.x = x0
      c.y = y0
      c.w = x1 - x0
      c.h = y1 - y0
      // Label anchor: under the arch's ground line, centred.
      this.v.set(pl.x, pl.y, pl.z + hz).project(this.camera)
      c.lx = (this.v.x * 0.5 + 0.5) * this.width
      c.ly = y1
      c.valid = x1 > 0 && x0 < this.width && y1 > 0 && y0 < this.height && c.w > 2
    }
  }

  /** The active arch's first compass centre on screen, for the cursor's R/θ (elevation only). */
  private writeCompass(f: ReturnType<typeof createFrame>, hot: number, halfH: number, pitch: number, off: boolean): void {
    const c = state.index.compass
    c.active = false
    if (off || hot < 0 || Math.abs(pitch) > 0.12) return
    const pr = PROFILES[hot]
    const k = pr.construction.centres[0]
    if (!k) return
    const to = f.types[hot].to
    this.v.set(to.x + k[0] * to.s, to.y + k[1] * to.s, to.z + (pr.depth / 2) * to.s).project(this.camera)
    c.x = (this.v.x * 0.5 + 0.5) * this.width
    c.y = (1 - (this.v.y * 0.5 + 0.5)) * this.height
    // One unit of the readout is one span of this arch.
    c.pxPerUnit = (to.s * this.height) / (2 * halfH)
    c.active = true
  }

  private writeReadouts(f: ReturnType<typeof createFrame>, halfH: number, pitch: number): void {
    const r = state.index.read
    const deg = (pitch * 180) / Math.PI
    r.tilt = deg
    r.view = deg > 80 ? 'Plan' : deg < 4 ? 'Elevation' : 'Axonometric'
    // Same scale, read on the largest arch shown: a module of type i is span^(1 − t)
    // metres (one metre at full trueness); the screen is read as a 96 dpi drawing.
    let span = 1
    for (let i = 0; i < COUNT; i++) if (state.index.cat.slot[i] >= 0) span = Math.max(span, ARCHES[i].span)
    const t = f.trueness
    r.scale = t > 0.04 ? ((2 * halfH) / this.height) * PX_PER_M_96DPI * Math.pow(span, 1 - t) : 0
  }

  dispose(): void {
    this.geometries.forEach((g) => g.dispose())
    this.materials.forEach((m) => m.dispose())
    this.texture.dispose()
  }
}
