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
import { state } from '../../state'
import { COUNT as TYPES } from '../../index/content'
import { MARGIN_LAND, MARGIN_PORT, WORK_K, createFrame as createIndexFrame, frameAt as indexFrameAt } from '../../index/layout'
import { ARCHIVE_S, CUT_OPEN, archiveX, createFrame, frameAt, storeyAt } from '../../about/frame'
import type { AboutFrame } from '../../about/frame'
import { B, HOLD_AT, PORTAL_BEAT, SLAM_AT, SLICE, STOP, clamp01, nightOf, smooth, stopWindow } from '../../about/schedule'
import { DATUM_Y, EARTH_X, FRONT, PORTAL, STOREYS, storeyBox, worldY } from '../../about/layout'
import { PALETTE, groundUniform } from '../palette'
import type { Layer } from '../Stage'
import { OrthoRig } from '../ortho'
import type { Box, Fit } from '../ortho'
import { createStrokeGeometry } from '../construct/strokes'
import type { Sketch } from '../construct/strokes'
import strokeVert from '../construct/shaders/stroke.vert.glsl?raw'
import strokeFrag from '../construct/shaders/stroke.frag.glsl?raw'
import concrete from '../shaders/concrete.glsl?raw'
import { createBlockGeometry } from '../work/blocks'
import { PLAN } from '../work/studies'
import { emitSfx } from '../../work/sfx'
import { buildDrawings } from '../index/drawings'
import { PLINTH_H, STONES, TEX_H, TEX_W, stoneTexture } from '../index/profiles'
import stoneVert from '../index/shaders/stone.vert.glsl?raw'
import stoneFrag from '../index/shaders/stone.frag.glsl?raw'
import groundFrag from '../index/shaders/ground.frag.glsl?raw'
import groundVert from '../work/shaders/ground.vert.glsl?raw'
import { CUT_ENDS, GROUPS, G, buildMassing, buildOverlay, markAnchors } from './building'
import { Miniatures } from './miniatures'
import massVert from './shaders/mass.vert.glsl?raw'
import massFrag from './shaders/mass.frag.glsl?raw'

type U = Record<string, { value: unknown }>

const LIGHT = new Vector3(-0.45, 0.72, 0.55).normalize()
const SAMPLES = 24
const PX_PER_M_96DPI = 1 / 0.000264583
/** Drawer: a hovered storey slides out toward the viewer (m). */
const DRAWER_Z = 2.6

interface StrokeSet {
  mesh: Mesh
  material: ShaderMaterial
  xf: Vector4[]
  t: Vector4[]
}

/**
 * "About": Section A–A. The whole site drawn as one building cut open, five storeys
 * deep, each storey a live miniature of its section. Starts from the Index's final plan
 * sheet pixel for pixel (its 24 footprints become the archive), pulls out into the
 * section, slices it open, explodes it, draws the route, then descends storey by storey
 * to the foundation portal. Driven by state.about (src/about/schedule.ts, frame.ts).
 */
export class AboutLayer implements Layer {
  readonly scene = new Scene()
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.5, 4000)

  private readonly materials: Material[] = []
  private readonly geometries: BufferGeometry[] = []
  private readonly texture: DataTexture
  private readonly common: U
  private readonly mu: U
  private readonly su: U
  private readonly ground: { mesh: Mesh; u: U }
  private readonly stones: Mesh
  private readonly planSet: StrokeSet
  private readonly overlay: StrokeSet
  private readonly minis: Miniatures
  private readonly frame: AboutFrame = createFrame()
  private readonly ixFrame = createIndexFrame()
  private readonly anchors = markAnchors()

  private width = 1
  private height = 1
  private dpr = 1
  private readonly rig = new OrthoRig()
  private readonly fitA: Fit = { target: new Vector3(), halfH: 1 }
  private readonly fitB: Fit = { target: new Vector3(), halfH: 1 }
  private readonly v = new Vector3()
  private readonly planBox: Box = { x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0 }
  private readonly poster: number
  private lastP = 0
  private lastCut = -1e4

  constructor(coarse: boolean) {
    this.poster = state.about.solo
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

    // ── The Index's sheet, for the hand-off (same shader, same metres) ──
    const plane = new PlaneGeometry(6000, 6000)
    plane.rotateX(-Math.PI / 2)
    this.geometries.push(plane)
    const gu: U = {
      ...this.common,
      uGridXf: { value: new Vector3(1 / WORK_K, PLAN.centre[0], PLAN.centre[1]) },
      uGrid: { value: 1 },
    }
    const gmesh = new Mesh(plane, this.track(new ShaderMaterial({ vertexShader: groundVert, fragmentShader: concrete + groundFrag, uniforms: gu })))
    gmesh.frustumCulled = false
    gmesh.renderOrder = 0
    this.scene.add(gmesh)
    this.ground = { mesh: gmesh, u: gu }

    // ── Massing: one instanced draw ──
    const blocks = buildMassing()
    const mg = createBlockGeometry(blocks)
    this.geometries.push(mg)
    this.mu = {
      ...this.common,
      uNightCol: { value: new Color(PALETTE.night) },
      uStorey: { value: Array.from({ length: 6 }, () => new Vector4(0, 0, 0, 1)) },
      uPlanCut: { value: 1e4 },
      uCut: { value: CUT_OPEN },
      uFront: { value: FRONT },
      uNight: { value: 0 },
      uGlow: { value: 0 },
      uOpen: { value: 0 },
    }
    const mass = new Mesh(mg, this.track(new ShaderMaterial({ vertexShader: massVert, fragmentShader: concrete + massFrag, side: DoubleSide, uniforms: this.mu })))
    mass.frustumCulled = false
    mass.renderOrder = 1
    this.scene.add(mass)

    // ── Archive: the Index's 24 × 18 stones, one draw ──
    this.texture = new DataTexture(stoneTexture(), TEX_W, TEX_H, RGBAFormat, FloatType)
    this.texture.minFilter = NearestFilter
    this.texture.magFilter = NearestFilter
    this.texture.needsUpdate = true
    const vec4s = () => Array.from({ length: TYPES }, () => new Vector4())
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
    this.stones = new Mesh(this.stoneGeometry(), this.track(new ShaderMaterial({ vertexShader: stoneVert, fragmentShader: concrete + stoneFrag, side: DoubleSide, uniforms: this.su })))
    this.stones.frustumCulled = false
    this.stones.renderOrder = 2
    this.scene.add(this.stones)

    // ── Drawings: the Index's plan footprints (hand-off), and the section overlay ──
    this.planSet = this.strokes(buildDrawings().ground, TYPES, true, 1, PALETTE.ink)
    const ov = buildOverlay()
    this.overlay = this.strokes(ov.sketch, GROUPS, true, 6, PALETTE.signal)

    // ── Miniatures ──
    this.minis = new Miniatures(coarse)
    this.minis.storeys.forEach((g) => this.scene.add(g))
    this.minis.materials.forEach((m) => this.materials.push(m))
    this.minis.geometries.forEach((g) => this.geometries.push(g))

    // The cards' numbers, read from the builders (validated against index.html).
    const c = state.about.counts
    c.portals = state.hud.count
    c.stones = (this.stones.geometry as InstancedBufferGeometry).instanceCount
    Object.assign(c, this.minis.counts)
  }

  private track<T extends Material>(m: T): T {
    this.materials.push(m)
    return m
  }

  /** One quad prism per instance; shapes come from the stone texture (as in the Index). */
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
    for (let k = 0; k < 4; k++) {
      const base = vert.length / 4
      const k1 = (k + 1) % 4
      vert.push(k, 1, 2 + k, 0, k1, 1, 2 + k, 0, k1, 0, 2 + k, 0, k, 0, 2 + k, 0)
      uv.push(0, 0, 1, 0, 1, 1, 0, 1)
      index.push(base, base + 2, base + 1, base, base + 3, base + 2)
    }
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array((vert.length / 4) * 3), 3))
    g.setAttribute('aVert', new BufferAttribute(new Float32Array(vert), 4))
    g.setAttribute('aUv', new BufferAttribute(new Float32Array(uv), 2))
    g.setIndex(index)
    const ids = new Float32Array(TYPES * STONES * 2)
    for (let t = 0; t < TYPES; t++) for (let k = 0; k < STONES; k++) ids.set([t, k], (t * STONES + k) * 2)
    g.setAttribute('aId', new InstancedBufferAttribute(ids, 2))
    g.instanceCount = TYPES * STONES
    g.boundingSphere = new Sphere(new Vector3(), 1e5)
    this.geometries.push(g)
    return g
  }

  private strokes(sketch: Sketch, groups: number, depthTest: boolean, order: number, signal: string): StrokeSet {
    const geometry = createStrokeGeometry(sketch.strokes, SAMPLES)
    this.geometries.push(geometry)
    const xf = Array.from({ length: groups }, () => new Vector4(0, 0, 0, 1))
    const t = Array.from({ length: groups }, () => new Vector4())
    const material = this.track(
      new ShaderMaterial({
        vertexShader: strokeVert,
        fragmentShader: strokeFrag,
        defines: { SAMPLES: SAMPLES.toFixed(1), GROUPED: '', GROUPS: String(groups) },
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
          uSignal: { value: new Color(signal) },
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
    this.rig.width = width
    this.rig.height = height
    this.syncResolution()
  }

  private syncResolution(): void {
    for (const s of [this.planSet, this.overlay]) {
      ;(s.material.uniforms.uResolution.value as Vector2).set(this.width * this.dpr, this.height * this.dpr)
      s.material.uniforms.uDpr.value = this.dpr
    }
    this.minis.setPixelRatio(this.dpr, this.width, this.height)
  }

  // ── Frame ──

  update(dt: number): boolean {
    const ab = state.about
    const solo = this.poster
    if (solo < 0) {
      if (!ab.active) return false
      if (ab.progress <= 0 && ab.handoff <= 0) return false
    }
    const portrait = this.width < this.height
    const p = solo >= 0 ? HOLD_AT : ab.progress
    const f = frameAt(p, portrait, this.frame)
    const dusk = solo === 0 ? 0.92 : solo === 1 ? 0 : ab.dusk
    const live = solo < 0

    // ── Pointer: the hold's cut and the storey drawers ──
    if (live) {
      f.cut = f.cut + (ab.cutUser - f.cut) * ab.cutHold
      for (let i = 0; i < 5; i++) f.storey[i].z += ab.drawer[i] * DRAWER_Z
    }

    // ── Index hand-off: the sheet, footprints, and the arches into the archive ──
    const ixf = indexFrameAt(1, state.index.cat, portrait, this.ixFrame)
    const uTo = this.su.uTo.value as Vector4[]
    const uFrom = this.su.uFrom.value as Vector4[]
    const uAnim = this.su.uAnim.value as Vector4[]
    const off3 = f.storey[3]
    // The plan frame grows with the arches as they zip out to the archive's line.
    const pb = this.planBox
    Object.assign(pb, ixf.cam.box)
    for (let i = 0; i < TYPES; i++) {
      const g = ixf.types[i].to
      // Zip: the outer columns come in first; rise: the centre first.
      const order = Math.abs(i - (TYPES - 1) / 2) / ((TYPES - 1) / 2)
      const zi = smooth(0, 1, clamp01((f.zip - (1 - order) * 0.3) / 0.7))
      const ri = smooth(0, 1, clamp01((f.rise - order * 0.35) / 0.65))
      const x = g.x + (archiveX(i) - g.x) * zi
      const z = g.z * (1 - zi)
      const s = g.s * Math.pow(ARCHIVE_S / g.s, zi)
      uTo[i].set(x + off3.x, off3.y, z + off3.z, s)
      uFrom[i].copy(uTo[i])
      uAnim[i].set(1, 1, 1 - ri, 1)
      this.planSet.xf[i].set(x + off3.x, off3.y, z + off3.z, s)
      pb.x0 = Math.min(pb.x0, x - 0.9 * s)
      pb.x1 = Math.max(pb.x1, x + 0.9 * s)
      const vis = ixf.types[i].plan
      this.planSet.t[i].set(vis * f.footprints, vis * f.frames, 0, 0)
    }
    const handoff = f.grid > 0.001 || f.footprints > 0.001
    this.ground.mesh.visible = f.grid > 0.001
    this.ground.u.uGrid.value = f.grid
    this.planSet.mesh.visible = handoff

    // ── Massing ──
    const st = this.mu.uStorey.value as Vector4[]
    for (let k = 0; k < 6; k++) st[k].set(f.storey[k].x, f.storey[k].y, f.storey[k].z, f.storey[k].w)
    this.mu.uPlanCut.value = f.planCut
    this.mu.uCut.value = f.cut
    this.mu.uNight.value = nightOf(dusk)
    const fall = live ? ab.fall : 0
    this.mu.uOpen.value = Math.max(f.open, fall > 0 ? 1 : 0)
    this.mu.uGlow.value = Math.min(1, f.glow + fall)

    // ── Overlay: route, datums, dimensions, ground line, outline, A–A ──
    const ov = this.overlay
    for (let i = 0; i < 5; i++) {
      const o = f.storey[i]
      ov.xf[i].set(o.x, o.y, o.z, 1)
      ov.t[i].set(f.route, f.datums[i], f.dims[i], 0)
    }
    ov.t[G.site].set(f.site, 0, 0, 0)
    ov.t[G.outline].set(f.outline, 0, 0, 0)
    const hold = live ? ab.cutHold : 0
    const cutX = Math.max(-EARTH_X - 1, Math.min(EARTH_X + 1, f.cut))
    ov.xf[G.cut].set(cutX, 0, 0, 1)
    ov.t[G.cut].set(Math.max(f.cutLine > 1.29 ? 1.3 : f.cutLine, 0) * (1 - hold) + hold * 1, 0, 0, 0)
    ov.material.uniforms.uInvert.value = 1 - smooth(0.4, 0.7, dusk)
    this.planSet.material.uniforms.uInvert.value = 1

    // ── Miniatures: with their storey, once the plan cut has passed it ──
    // (The office's strokes take the storey offset through their group transforms.)
    for (let i = 0; i < 5; i++) {
      const g = this.minis.storeys[i]
      const o = f.storey[i]
      if (i !== 1) g.position.set(o.x, o.y, o.z)
      g.visible = f.planCut > worldY(STOREYS[i].top) - 0.2
    }
    this.minis.update(dt, state.time, solo >= 0, f.storey[1])

    // ── Camera ──
    this.rig.basis(f.yaw, f.pitch)
    const fa = f.a.plan ? this.rig.fit(pb, portrait ? MARGIN_PORT : MARGIN_LAND, this.fitA) : this.rig.fit(f.a.box, f.a.m, this.fitA)
    const fb = this.rig.fit(f.b.box, f.b.m, this.fitB)
    const target = this.v.copy(fa.target).lerp(fb.target, f.w)
    let halfH = fa.halfH * Math.pow(fb.halfH / fa.halfH, f.w)
    // The fall: in through the portal (the cover takes over at the end).
    if (fall > 0 && p >= B.portal[0]) {
      const e = fall * fall
      const y = worldY(STOREYS[4].floor) + PORTAL.spring * 0.7
      target.lerp(this.tmp.set(PORTAL.x, y, -FRONT), e)
      halfH *= 1 - 0.9 * e
    }
    if (f.shake !== 0) target.addScaledVector(this.rig.up, f.shake * halfH)
    this.rig.place(this.camera, target, halfH, 140, live ? ab.scrollOut : 0)
    if (live) ab.cut = f.cut

    if (live) this.fireSfx(p, f)
    this.writeCells(f, p)
    this.writeMarks(f, p)
    this.writeReadouts(f, p, halfH)
    return true
  }

  private readonly tmp = new Vector3()

  /** One-shot sounds as the scroll crosses a beat (forward only, not on jumps). */
  private fireSfx(p: number, f: AboutFrame): void {
    const last = this.lastP
    const cross = (at: number) => last < at && p >= at && p - last < 0.03
    // The building is drawn up: a thud as the plan cut tops each storey.
    for (let i = 4; i >= 0; i--) {
      const y = worldY(STOREYS[i].top)
      if (this.lastCut < y && f.planCut >= y && p - last < 0.03) emitSfx('thud')
    }
    if (cross(SLICE.sweep[0])) emitSfx('cut')
    if (cross(SLAM_AT)) emitSfx('slam')
    for (let i = 0; i < 5; i++) if (cross(stopWindow(i)[0] + STOP * 0.3)) emitSfx('step')
    if (cross(PORTAL_BEAT.open[0])) emitSfx('clack')
    if (cross(PORTAL_BEAT.open[0] + 0.03)) emitSfx('land')
    this.lastP = p
    this.lastCut = f.planCut
  }

  private project(x: number, y: number, z: number): { x: number; y: number } {
    this.v.set(x, y, z).project(this.camera)
    return { x: (this.v.x * 0.5 + 0.5) * this.width, y: (1 - (this.v.y * 0.5 + 0.5)) * this.height }
  }

  /** Storey rects (CSS px) for the pointer and the drawers. */
  private writeCells(f: AboutFrame, p: number): void {
    const cells = state.about.cells
    const shown = p > B.slice[1] - 0.01
    for (let i = 0; i < 5; i++) {
      const b = storeyBox(i)
      const o = f.storey[i]
      let x0 = Infinity
      let x1 = -Infinity
      let y0 = Infinity
      let y1 = -Infinity
      for (let k = 0; k < 8; k++) {
        const s = this.project((k & 1 ? b.x1 : b.x0) + o.x, (k & 2 ? b.y1 : b.y0) + o.y, (k & 4 ? b.z1 : b.z0) + o.z)
        x0 = Math.min(x0, s.x)
        x1 = Math.max(x1, s.x)
        y0 = Math.min(y0, s.y)
        y1 = Math.max(y1, s.y)
      }
      const c = cells[i]
      c.x = x0
      c.y = y0
      c.w = x1 - x0
      c.h = y1 - y0
      c.valid = shown && x1 > 0 && x0 < this.width && y1 > 0 && y0 < this.height
    }
    // The cut's screen axis: x of the front face's left and right ends, mid-height.
    const ym = DATUM_Y - 16
    const a = this.project(-EARTH_X, ym, FRONT)
    const b = this.project(EARTH_X, ym, FRONT)
    state.about.axis.x0 = a.x
    state.about.axis.x1 = b.x
    state.about.levels.y0 = this.project(0, DATUM_Y, FRONT).y
    state.about.levels.y1 = this.project(0, DATUM_Y - 10, FRONT).y
  }

  /** Level datums (and storey tags in the exploded view), the A–A marks. */
  private writeMarks(f: AboutFrame, p: number): void {
    const marks = state.about.marks
    const tour = f.stop >= 0 || p >= B.portal[0]
    for (let i = 0; i < 5; i++) {
      const a = this.anchors[i]
      const o = f.storey[i]
      const s = this.project(a[0] + o.x, a[1] + o.y, a[2] + o.z)
      const m = marks[i]
      m.x = s.x
      m.y = s.y
      m.valid = p > 0 && !tour && f.datums[i] > 0.6 && s.x > 0 && s.x < this.width && s.y > 0 && s.y < this.height
    }
    const cm = state.about.cutMark
    const x = Math.max(-EARTH_X - 1, Math.min(EARTH_X + 1, f.cut))
    const top = this.project(x, CUT_ENDS.top, CUT_ENDS.z)
    const bottom = this.project(x, CUT_ENDS.bottom, CUT_ENDS.z)
    cm.x = top.x
    cm.top = top.y
    cm.bottom = bottom.y
    const lineOn = (f.cutLine > 0.5 && f.cutLine < 1.12) || state.about.cutHold > 0.5
    cm.valid = lineOn && f.cut > -EARTH_X - 0.5 && f.cut < EARTH_X + 0.5
  }

  private writeReadouts(f: AboutFrame, p: number, halfH: number): void {
    const r = state.about.read
    r.view = f.op
    r.scale = ((2 * halfH) / this.height) * PX_PER_M_96DPI
    const storey = storeyAt(p)
    r.storey = storey
    // In section the HUD reads the datum, ▽ ±0.00; framing a storey, its floor.
    r.level = storey >= 0 ? STOREYS[storey].floor : 0
  }

  dispose(): void {
    this.materials.forEach((m) => m.dispose())
    this.geometries.forEach((g) => g.dispose())
    this.texture.dispose()
  }
}
