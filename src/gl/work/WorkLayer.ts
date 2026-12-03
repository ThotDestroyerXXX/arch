import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NormalBlending,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Sphere,
  Vector2,
  Vector3,
  Vector4,
} from 'three'
import type { Material } from 'three'
import { state } from '../../state'
import {
  EYE,
  FLOORS,
  FLOOR_GAP,
  HALL_H,
  PIT,
  SHAFT_R,
  SLAM_IMPACT,
  W,
  bayLandsAt,
  clamp01,
  ease,
  floorY,
  gatherAt,
  lin,
  sfxMarkers,
  smooth,
  stampAt,
} from '../../work/schedule'
import type { Sfx } from '../../work/schedule'
import { emitSfx } from '../../work/sfx'
import { PALETTE, groundUniform } from '../palette'
import type { Layer } from '../Stage'
import { SAMPLES, createStrokeGeometry } from '../construct/strokes'
import type { Sketch } from '../construct/strokes'
import strokeVert from '../construct/shaders/stroke.vert.glsl?raw'
import strokeFrag from '../construct/shaders/stroke.frag.glsl?raw'
import concrete from '../shaders/concrete.glsl?raw'
import { createBlockGeometry } from './blocks'
import type { Block, V3 } from './blocks'
import { planHalf, poseAt } from './rig'
import type { Pose } from './rig'
import { AQUEDUCT, GATE, PLAN, SHELL, buildAqueduct, buildGate, buildIris, buildNave, buildPlan, computeStats } from './studies'
import blockVert from './shaders/block.vert.glsl?raw'
import blockFrag from './shaders/block.frag.glsl?raw'
import shellVert from './shaders/shell.vert.glsl?raw'
import shellFrag from './shaders/shell.frag.glsl?raw'
import groundVert from './shaders/ground.vert.glsl?raw'
import groundFrag from './shaders/ground.frag.glsl?raw'
import shaftVert from './shaders/shaft.vert.glsl?raw'
import shaftFrag from './shaders/shaft.frag.glsl?raw'
import streakVert from './shaders/streak.vert.glsl?raw'
import streakFrag from './shaders/streak.frag.glsl?raw'

const FOG = 0.028
/** Landscape overlay: fraction of the width the model moves left to clear the data panel. */
const PANEL_SHIFT = 0.14
const LIGHT = new Vector3(-0.45, 0.72, 0.55).normalize()
const [Y1, Y2, Y3, Y4] = [floorY(0), floorY(1), floorY(2), floorY(3)]
/** Visible windows (progress) of each piece of the world. */
const SHOW = {
  page: [-1, W.Fall[1] + 0.012],
  floor1: [-1, W['Re-stack'][1] + 0.005],
  aqueduct: [0.012, W.Shatter[1]],
  ribs: [0.012, W.Invert[0] + 0.012],
  fabric: [W.Shatter[0], W.Invert[0] + 0.012],
  floor2: [W.Crack[0], W.Invert[1]],
  shell: [W.Crack[0], W.Drop[1] + 0.008],
  floor3: [W.Sag[0], W.Drop[1] + 0.008],
  floor4: [W.Spin[0], 2],
  gate: [W.Drop[0], 2],
  plan: [W.Rise[0], 2],
} as const

/**
 * Overlay framing per study. Orbit: target, distance, default yaw offset from `front`
 * (the yaw that looks at the study's face). Drawings: `elev` and `section` are yaw offsets
 * from `front`; the plan is oriented like the elevation. `fit` (w × h metres) frames the
 * drawings: elevation/plan width, section width, and height.
 */
interface OrbitCfg {
  target: V3
  front: number
  yaw: number
  elev: number
  section: number
  fit: { elev: number; section: number; plan: number; h: number; depth: number }
}
const ORBIT: OrbitCfg[] = [
  {
    target: [0, 0, 0],
    front: AQUEDUCT.frame.yaw,
    yaw: -0.6,
    elev: 0,
    section: Math.PI / 2,
    fit: { elev: 16.5, section: 5, plan: 16.5, h: 7.6, depth: 4 },
  },
  {
    target: [0, Y2 + 5.2, -21],
    front: 0,
    yaw: 0.75,
    elev: Math.PI / 2,
    section: 0,
    fit: { elev: 33, section: 9, plan: 33, h: 11.5, depth: 9 },
  },
  {
    target: [SHELL.centre[0], Y3 + 2.2, SHELL.centre[2]],
    front: 0,
    yaw: 0.6,
    elev: 0,
    section: 0,
    fit: { elev: 10.5, section: 10.5, plan: 10.5, h: 5.6, depth: 10.5 },
  },
  {
    target: [GATE.frame.pos[0], Y4 + 2.8, GATE.frame.pos[2]],
    front: 0,
    yaw: -0.5,
    elev: 0,
    section: Math.PI / 2,
    fit: { elev: 10.5, section: 9, plan: 10.5, h: 6.4, depth: 9 },
  },
]
{
  // Aqueduct: orbit the first five bays.
  const a = AQUEDUCT.frame
  const local: V3 = [7.5, 3.4, 0]
  const c = Math.cos(a.yaw)
  const s = Math.sin(a.yaw)
  ORBIT[0].target = [a.pos[0] + c * local[0], a.pos[1] + local[1], a.pos[2] - s * local[0]]
}

/** Study bounds for the pointer hit rect (world-space AABB corners). */
interface Bounds {
  min: V3
  max: V3
  frame?: { pos: V3; yaw: number }
}
const BOUNDS: Bounds[] = [
  { min: [-1.9, 0, -0.9], max: [41, 6.85, 0.9], frame: AQUEDUCT.frame },
  { min: [-3.7, Y2, -36.5], max: [3.7, Y2 + 10.6, -5.5] },
  { min: [SHELL.centre[0] - 4.6, Y3, SHELL.centre[2] - 4.6], max: [SHELL.centre[0] + 4.6, Y3 + 5, SHELL.centre[2] + 4.6] },
  { min: [-4.8, 0, -4.2], max: [4.8, 5.6, 4.2], frame: GATE.frame },
]

type U = Record<string, { value: unknown }>

interface StrokeSet {
  mesh: Mesh
  material: ShaderMaterial
  geometry: InstancedBufferGeometry
}

function strokeUniforms(): U {
  return {
    uProgress: { value: 0 },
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
  }
}

/**
 * "Work": the descent down the shaft. The ground irises open; four floors, four studies
 * built from the kit of parts, each with its own transition; the plan sheet at the
 * bottom. Driven by state.work.progress through src/work/schedule.ts; the fullscreen
 * study overlay takes over the camera through state.work.overlay.
 */
export class WorkLayer implements Layer {
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(50, 1, 0.05, 420)

  private readonly coarse: boolean
  private readonly common: U
  private readonly materials: Material[] = []
  private readonly geometries: Array<BufferGeometry> = []
  private readonly strokeSets: StrokeSet[] = []

  private readonly floors: Array<{ mesh: Mesh; u: U }> = []
  private readonly shaft: Mesh
  private readonly iris: { mesh: Mesh; u: U; lines: StrokeSet }
  private readonly aqueduct: { mesh: Mesh; u: U; xray: StrokeSet }
  private readonly ribs: { mesh: Mesh; u: U }
  private readonly fabric: { mesh: Mesh; u: U }
  private readonly shell: { mesh: Mesh; u: U }
  private readonly gate: { mesh: Mesh; u: U; formwork: Mesh; fu: U; rebar: StrokeSet }
  private readonly plan: StrokeSet
  private readonly streaks: { mesh: Mesh; u: U }
  /** Lens uniform shared by the materials it cuts (aqueduct, gate) and their x-ray. */
  private readonly lens = new Vector4(0, 0, 0, 0)
  private readonly noLens = new Vector4(0, 0, 0, 0)

  private width = 1
  private height = 1
  private dpr = 1
  private planHeight = 50
  private readonly pose: Pose = { pos: [0, 0, 0], look: [0, 0, 0], fov: 50, roll: 0 }
  private readonly bend = { x: 0, y: 0 }
  private readonly orbit = { yaw: 0, pitch: 0.32, zoom: 1, study: -1, fov: 40, dist: 20 }
  /** Horizontal heading of the orbit camera (screen-up in the top-down plan view). */
  private readonly heading = new Vector3(0, 0, -1)
  private readonly markers = sfxMarkers()
  private lastP = 0
  private lastY = 0
  private speed = 0

  private readonly v = new Vector3()
  private readonly f = new Vector3()
  private readonly up = new Vector3()
  private readonly right = new Vector3()
  private readonly look = new Vector3()

  constructor(coarse: boolean) {
    this.coarse = coarse
    this.common = {
      uGround: groundUniform,
      uBone: { value: new Color(PALETTE.bone) },
      uConcrete: { value: new Color(PALETTE.concrete) },
      uConcreteDark: { value: new Color(PALETTE.concreteDark) },
      uInk: { value: new Color(PALETTE.ink) },
      uSignal: { value: new Color(PALETTE.signal) },
      uLightDir: { value: LIGHT },
      uLineWidth: { value: 1 },
      uFogDensity: { value: FOG },
      uDpr: { value: 1 },
      uClip: { value: new Vector4(0, 0, 0, 1e9) },
    }

    // ── Floors: the page (y = 0) and four levels ──
    const plane = new PlaneGeometry(420, 420)
    plane.rotateX(-Math.PI / 2)
    this.geometries.push(plane)
    for (let i = 0; i <= 4; i++) {
      const u: U = {
        ...this.common,
        uGrid: { value: i === 0 ? 0 : 1 },
        uHole: { value: new Vector4(0, 0, 0, 0) },
        uRings: { value: [new Vector4(), new Vector4(), new Vector4(), new Vector4()] },
        uAlpha: { value: 1 },
      }
      const mat = this.track(
        new ShaderMaterial({ vertexShader: groundVert, fragmentShader: concrete + groundFrag, side: DoubleSide, uniforms: u }),
      )
      const mesh = new Mesh(plane, mat)
      mesh.position.y = i === 0 ? 0 : floorY(i - 1)
      mesh.frustumCulled = false
      mesh.renderOrder = 0
      this.scene.add(mesh)
      this.floors.push({ mesh, u })
    }

    // ── Shaft wall ──
    const cyl = new CylinderGeometry(SHAFT_R, SHAFT_R, -Y4, 72, 1, true)
    cyl.translate(0, Y4 / 2, 0)
    this.geometries.push(cyl)
    const shaftMat = this.track(
      new ShaderMaterial({
        vertexShader: shaftVert,
        fragmentShader: concrete + shaftFrag,
        side: BackSide,
        uniforms: { ...this.common, uGap: { value: FLOOR_GAP }, uHallH: { value: HALL_H }, uBottom: { value: Y4 }, uAlpha: { value: 1 } },
      }),
    )
    this.shaft = new Mesh(cyl, shaftMat)
    this.shaft.frustumCulled = false
    this.shaft.renderOrder = 1
    this.scene.add(this.shaft)

    // ── Iris ──
    const iris = buildIris()
    const irisMesh = this.blockMesh(iris.blocks, 'STUDY_IRIS')
    this.iris = { mesh: irisMesh.mesh, u: irisMesh.u, lines: this.strokes(iris.lines, false) }
    this.iris.lines.mesh.rotation.x = -Math.PI / 2
    this.iris.lines.mesh.position.y = 0.002

    // ── ST-01 Aqueduct ──
    const aq = buildAqueduct()
    const aqMesh = this.blockMesh(aq.blocks, 'STUDY_AQUEDUCT', true)
    this.aqueduct = { ...aqMesh, xray: this.strokes(aq.xray, true) }
    for (const m of [this.aqueduct.mesh, this.aqueduct.xray.mesh]) {
      m.position.set(...AQUEDUCT.frame.pos)
      m.rotation.y = AQUEDUCT.frame.yaw
    }
    this.aqueduct.u.uFloorY.value = Y1
    this.aqueduct.u.uSignalOn.value = 1

    // ── ST-02 Nave ──
    const nave = buildNave()
    this.ribs = this.blockMesh(nave.ribs, 'STUDY_RIBS', false, true)
    this.fabric = this.blockMesh(nave.fabric, 'STUDY_FABRIC')
    this.ribs.u.uFloorY.value = Y2
    this.fabric.u.uFloorY.value = Y2

    // ── ST-03 Shell ──
    this.shell = this.createShell()

    // ── ST-04 Gate ──
    const gate = buildGate()
    const g = this.blockMesh(gate.blocks, 'STUDY_GATE', true)
    const fw = this.blockMesh(gate.formwork, 'STUDY_FORMWORK')
    const fwMat = fw.mesh.material as ShaderMaterial
    fwMat.transparent = true
    fwMat.depthWrite = false
    fw.mesh.renderOrder = 6
    this.gate = { mesh: g.mesh, u: g.u, formwork: fw.mesh, fu: fw.u, rebar: this.strokes(gate.rebar, true) }
    for (const m of [this.gate.mesh, this.gate.formwork, this.gate.rebar.mesh]) {
      m.position.set(...GATE.frame.pos)
    }
    this.gate.u.uFloorY.value = Y4
    this.gate.fu.uFloorY.value = Y4

    // ── Plan sheet ──
    this.plan = this.strokes(buildPlan(), false)
    this.plan.mesh.rotation.x = -Math.PI / 2
    this.plan.mesh.position.y = Y4 + 0.03

    // ── Fall streaks ──
    this.streaks = this.createStreaks()

    if (import.meta.env.DEV) this.checkStats()
  }

  // ───────────────────────── construction helpers ─────────────────────────

  private track<T extends Material>(m: T): T {
    this.materials.push(m)
    return m
  }

  private blockMesh(blocks: Block[], define: string, lensed = false, alt = false): { mesh: Mesh; u: U } {
    const geometry = createBlockGeometry(blocks, { alt })
    this.geometries.push(geometry)
    const u: U = {
      ...this.common,
      uBuild: { value: 0 },
      uBuild2: { value: 0 },
      uBuild3: { value: 0 },
      uExplode: { value: 0 },
      uFall: { value: new Vector3() },
      uPour: { value: 0 },
      uFloorY: { value: 0 },
      uSignalOn: { value: 0 },
      uSeams: { value: 1 },
      uAlpha: { value: 1 },
      uLens: { value: lensed ? this.lens : this.noLens },
    }
    const material = this.track(
      new ShaderMaterial({
        vertexShader: blockVert,
        fragmentShader: concrete + blockFrag,
        defines: { [define]: '' },
        side: DoubleSide,
        uniforms: u,
      }),
    )
    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.renderOrder = 3
    this.scene.add(mesh)
    return { mesh, u }
  }

  private strokes(sketch: Sketch, lensMask: boolean): StrokeSet {
    const geometry = createStrokeGeometry(sketch.strokes)
    const material = new ShaderMaterial({
      vertexShader: strokeVert,
      fragmentShader: strokeFrag,
      defines: lensMask ? { SAMPLES: SAMPLES.toFixed(1), LENS_MASK: '' } : { SAMPLES: SAMPLES.toFixed(1) },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: NormalBlending,
      side: DoubleSide,
      uniforms: strokeUniforms(),
    })
    this.track(material)
    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.renderOrder = 10
    this.scene.add(mesh)
    const set = { mesh, material, geometry }
    this.strokeSets.push(set)
    return set
  }

  private createShell(): { mesh: Mesh; u: U } {
    const n = this.coarse ? 48 : 72
    const pos = new Float32Array((n + 1) * (n + 1) * 3)
    const index: number[] = []
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) pos.set([i / n, j / n, 0], (j * (n + 1) + i) * 3)
    }
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i
        index.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1)
      }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(pos, 3))
    geometry.setIndex(index)
    geometry.boundingSphere = new Sphere(new Vector3(), 1e4)
    this.geometries.push(geometry)
    const u: U = {
      ...this.common,
      uNetCentre: { value: new Vector3(...SHELL.netCentre) },
      uShellCentre: { value: new Vector3(...SHELL.centre) },
      uHalf: { value: SHELL.half },
      uEdgeRise: { value: SHELL.edgeRise },
      uRise: { value: SHELL.rise },
      uSag: { value: 0 },
      uFlip: { value: 0 },
      uBreathe: { value: 0 },
      uRipple: { value: 0 },
      uPhase: { value: 0 },
      uTime: { value: 0 },
      uSpin: { value: 0 },
      uFill: { value: 1 },
      uChain: { value: 0 },
      uStrings: { value: SHELL.strings },
      uCrest: { value: 0 },
      uAlpha: { value: 1 },
    }
    // Transparent so the net's strings blend by coverage; opaque (alpha 1) as a shell.
    const material = this.track(
      new ShaderMaterial({ vertexShader: shellVert, fragmentShader: concrete + shellFrag, side: DoubleSide, transparent: true, uniforms: u }),
    )
    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.renderOrder = 4
    this.scene.add(mesh)
    return { mesh, u }
  }

  private createStreaks(): { mesh: Mesh; u: U } {
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0]), 3))
    g.setIndex([0, 2, 1, 1, 2, 3])
    const count = this.coarse ? 60 : 130
    const data = new Float32Array(count * 4)
    let s = 7
    const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
    for (let i = 0; i < count; i++) data.set([rand() * Math.PI * 2, 1.6 + rand() * 5.2, rand(), 0.4 + rand() * 0.9], i * 4)
    g.setAttribute('aStreak', new InstancedBufferAttribute(data, 4))
    g.instanceCount = count
    g.boundingSphere = new Sphere(new Vector3(), 1e4)
    this.geometries.push(g)
    const u: U = {
      uInk: this.common.uInk,
      uDpr: this.common.uDpr,
      uResolution: { value: new Vector2(1, 1) },
      uLength: { value: 0 },
      uAlpha: { value: 0 },
    }
    const material = this.track(
      new ShaderMaterial({
        vertexShader: streakVert,
        fragmentShader: streakFrag,
        transparent: true,
        depthWrite: false,
        uniforms: u,
      }),
    )
    const mesh = new Mesh(g, material)
    mesh.frustumCulled = false
    mesh.renderOrder = 12
    this.scene.add(mesh)
    return { mesh, u }
  }

  /** Dev: the numbers printed on the page must match the geometry. */
  private checkStats(): void {
    const stats = computeStats()
    const printed = Array.from(document.querySelectorAll<HTMLElement>('[data-study-load]')).map((el) => Number(el.dataset.studyLoad))
    stats.forEach((s, i) => {
      const load = Math.round(s.load / 10) * 10
      if (printed[i] !== undefined && printed[i] !== load) console.warn(`[ARCH] ST-0${i + 1} load on the page (${printed[i]}) ≠ geometry (${load} kN)`)
    })
    ;(window as unknown as { __archWorkStats: unknown }).__archWorkStats = stats
  }

  // ───────────────────────── Layer ─────────────────────────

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
    this.camera.aspect = width / height
    this.syncResolution()
    // Plan sheet fits the viewport (landscape: right of the copy; portrait: above it).
    const tanH = Math.tan((this.fovFor(30) * Math.PI) / 360)
    this.planHeight = planHalf(this.camera.aspect) / tanH
  }

  private syncResolution(): void {
    const w = this.width * this.dpr
    const h = this.height * this.dpr
    for (const s of this.strokeSets) {
      ;(s.material.uniforms.uResolution.value as Vector2).set(w, h)
      s.material.uniforms.uDpr.value = this.dpr
    }
    ;(this.streaks.u.uResolution.value as Vector2).set(w, h)
  }

  /** Portrait screens widen the vertical field so the studies still fit across. */
  private fovFor(fov: number): number {
    const a = this.camera.aspect
    const k = Math.min(1.8, Math.max(1, 1.25 / a))
    return (2 * Math.atan(Math.tan((fov * Math.PI) / 360) * k) * 180) / Math.PI
  }

  update(dt: number): boolean {
    const w = state.work
    const o = w.overlay
    const solo = w.solo
    const overlay = o.t > 0.0005 && o.study >= 0
    if (!w.active && solo < 0) return false
    // The Index has taken the plan sheet over (its release cross-fades the two).
    if (state.index.handoff >= 1 && !overlay && solo < 0) return false
    // During the release (before the pin) the construction drawing still owns the screen.
    if (w.progress <= 0.0004 && !overlay && solo < 0) {
      this.lastP = 0
      this.lastY = Number.NaN
      return false
    }

    let p = w.progress
    if (solo >= 0) p = solo < 4 ? (FLOORS[solo].hold[0] + FLOORS[solo].hold[1]) / 2 : 1
    const time = state.time

    this.placeCamera(p, dt, overlay)
    this.updateStudies(p, time, overlay ? o.study : -1)
    this.updateVisibility(p, overlay ? o.study : -1, solo)
    this.updatePointerUniforms(p, overlay)
    this.updateFloors(p, overlay ? o.study : -1)
    this.updateStreaks(dt, overlay || solo >= 0)
    this.updateReadouts(p, overlay)
    if (!overlay && solo < 0) this.fireSfx(p)
    else this.lastP = p
    return true
  }

  // ───────────────────────── camera ─────────────────────────

  private placeCamera(p: number, dt: number, overlay: boolean): void {
    const pose = poseAt(p, this.pose, this.planHeight)
    const cam = this.camera
    const ptr = state.pointer

    // Pointer parallax (fine) or slow sway (touch).
    let tx = 0
    let ty = 0
    if (this.coarse) {
      tx = Math.sin(state.time * 0.23) * 0.3
      ty = Math.sin(state.time * 0.17 + 1.3) * 0.15
    } else if (ptr.active && !overlay) {
      tx = ptr.x
      ty = ptr.y
    }
    const k = dt > 0 ? 1 - Math.exp(-dt * 2.4) : 1
    this.bend.x += (tx - this.bend.x) * k
    this.bend.y += (ty - this.bend.y) * k

    const pos = this.v.set(pose.pos[0], pose.pos[1], pose.pos[2])
    const look = this.look.set(pose.look[0], pose.look[1], pose.look[2])
    // Portrait: seen three-quarter the shell is wider than the screen; face it square,
    // from higher and further back (the pit below stays out of frame).
    const portrait = clamp01((1 / this.camera.aspect - 1) / 1.2)
    if (portrait > 0) {
      const hold = portrait * smooth(W.Invert[1] - 0.02, W.Invert[1], p) * (1 - smooth(W.Spin[1], W.Drop[0] + 0.012, p))
      pos.lerp(this.right.set(0, Y3 + 5, -1.2), hold)
      look.lerp(this.up.set(0, Y3 + 1.0, -16), hold)
    }
    this.f.subVectors(look, pos).normalize()
    const down = Math.abs(this.f.y)
    const vertical = smooth(0.9, 0.999, down)
    this.up.set(0, 1 - vertical, -vertical).normalize()
    this.right.crossVectors(this.f, this.up).normalize()
    const upS = this.up.copy(this.right).cross(this.f).normalize()
    // Plan view: parallax would tilt the drawing; keep it to a whisper there.
    const amt = 1 - 0.85 * smooth(W.Rise[0], W.Rise[1], p)
    pos.addScaledVector(this.right, this.bend.x * 0.35 * amt).addScaledVector(upS, this.bend.y * 0.18 * amt)
    look.addScaledVector(this.right, this.bend.x * 1.1 * amt).addScaledVector(upS, this.bend.y * 0.6 * amt)

    let fov = this.fovFor(pose.fov)
    let roll = pose.roll

    // Fullscreen study: blend to the orbit camera; fog thins so whole drawings read.
    const t = state.work.overlay.t
    const e = t * t * (3 - 2 * t)
    ;(this.common.uFogDensity as { value: number }).value = FOG * (1 - 0.82 * e)
    this.heading.set(0, 0, -1)
    if (overlay) {
      const orb = this.orbitPose(dt)
      pos.lerp(orb.pos, e)
      look.lerp(orb.look, e)
      fov += (orb.fov - fov) * e
      roll *= 1 - e
      this.heading.lerp(this.orbitHeading, e).normalize()
    }

    cam.position.copy(pos)
    this.f.subVectors(look, pos).normalize()
    const vert2 = smooth(0.9, 0.999, Math.abs(this.f.y))
    cam.up.set(this.heading.x * vert2, 1 - vert2, this.heading.z * vert2).normalize()
    cam.lookAt(look)
    if (roll !== 0) cam.rotateZ(roll)
    if (Math.abs(cam.fov - fov) > 1e-4) cam.fov = fov

    // Lens shift: content right of the copy (landscape) or above it (portrait); the overlay
    // panel pushes the model left; after the pin the plan scrolls up with the page.
    // The plan sheet is symmetric (2 × 2): centre it as the camera rises to it.
    const landscape = this.camera.aspect >= 1
    const offCentre = 0.09 * (1 - smooth(W.Rise[0], W.Rise[1], p))
    const shiftX = landscape ? this.width * (-offCentre * (1 - e) + PANEL_SHIFT * e) : 0
    const shiftY = (landscape ? 0 : this.height * (0.07 * (1 - e) + 0.27 * e)) + (state.index.live ? 0 : state.work.scrollOut)
    cam.setViewOffset(this.width, this.height, shiftX, shiftY, this.width, this.height)
    cam.updateProjectionMatrix()
    cam.updateMatrixWorld()
  }

  private readonly orbitOut = { pos: new Vector3(), look: new Vector3(), fov: 40 }
  private readonly orbitHeading = new Vector3(0, 0, -1)

  /**
   * Distance that frames `w` × `h` metres at this vertical field of view inside the part
   * of the screen the dialog leaves to the model.
   */
  private fitDistance(w: number, h: number, fov: number): number {
    const landscape = this.camera.aspect >= 1
    const usableW = landscape ? 0.62 : 0.9
    const usableH = landscape ? 0.78 : 0.4
    const tanH = Math.tan((fov * Math.PI) / 360)
    return Math.max(w / (2 * tanH * this.camera.aspect * usableW), h / (2 * tanH * usableH))
  }

  private readonly fitFwd = new Vector3()
  private readonly fitRight = new Vector3()
  private readonly fitUp = new Vector3()
  private readonly fitCorner = new Vector3()

  /**
   * Perspective fit for the free orbit: the distance at which every corner of the study's
   * box (elevation width × section width × height, centred on the target) projects inside
   * the part of the screen the dialog leaves to the model. Bisection; no allocation.
   */
  private fitBox(cfg: OrbitCfg, yaw: number, pitch: number, fov: number): number {
    const landscape = this.camera.aspect >= 1
    const uW = landscape ? 0.62 : 0.9
    const uH = landscape ? 0.78 : 0.4
    const tanV = Math.tan((fov * Math.PI) / 360)
    const tanH = tanV * this.camera.aspect
    const cp = Math.cos(pitch)
    const fwd = this.fitFwd.set(-Math.sin(yaw) * cp, -Math.sin(pitch), -Math.cos(yaw) * cp)
    const right = this.fitRight.crossVectors(fwd, this.fitUp.set(0, 1, 0)).normalize()
    const up = this.fitUp.crossVectors(right, fwd).normalize()
    const ye = cfg.front + cfg.elev
    const ax = Math.cos(ye)
    const az = -Math.sin(ye)
    const hw = cfg.fit.elev / 2
    const hd = cfg.fit.section / 2
    const hh = cfg.fit.h / 2
    const fits = (d: number) => {
      for (let i = 0; i < 8; i++) {
        const a = i & 1 ? hw : -hw
        const b = i & 2 ? hd : -hd
        const c = i & 4 ? hh : -hh
        // Corner relative to the camera (camera = target − fwd · d).
        const v = this.fitCorner.set(a * ax + b * -az, c, a * az + b * ax).addScaledVector(fwd, d)
        const z = v.dot(fwd)
        if (z < 0.5) return false
        if (Math.abs(v.dot(right)) > z * tanH * uW || Math.abs(v.dot(up)) > z * tanV * uH) return false
      }
      return true
    }
    let lo = 1
    let hi = 400
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2
      if (fits(mid)) hi = mid
      else lo = mid
    }
    return hi
  }

  /** Orbit / plan / section / elevation around the open study (smoothed toward the overlay state). */
  private orbitPose(dt: number): { pos: Vector3; look: Vector3; fov: number } {
    const o = state.work.overlay
    const cfg = ORBIT[Math.max(0, o.study)]
    const r = this.orbit
    const k = dt > 0 ? 1 - Math.exp(-dt * 6) : 1
    const orbitFov = this.fovFor(40)
    // Framed at the preset angle (recomputed each frame, so a resize refits).
    const orbitDist = this.fitBox(cfg, cfg.front + cfg.yaw, 0.32, orbitFov)
    if (r.study !== o.study) {
      r.study = o.study
      r.yaw = cfg.front + cfg.yaw
      r.pitch = 0.32
      r.zoom = 1
      r.fov = orbitFov
      r.dist = orbitDist
    }
    // View presets override the free orbit: long lens, square on.
    let yawT = cfg.front + cfg.yaw + o.yaw
    let pitchT = o.pitch
    let fovT = orbitFov
    let distT = orbitDist * o.zoom
    if (o.view !== 0) {
      fovT = 18
      const f = cfg.fit
      if (o.view === 1) {
        yawT = cfg.front + cfg.elev
        pitchT = Math.PI / 2 - 0.0015
        distT = this.fitDistance(f.plan, f.depth, fovT) * o.zoom
      } else {
        yawT = cfg.front + (o.view === 2 ? cfg.section : cfg.elev)
        pitchT = 0
        distT = this.fitDistance(o.view === 2 ? f.section : f.elev, f.h, fovT) * o.zoom
      }
      // Take the short way round to the preset.
      yawT = r.yaw + Math.atan2(Math.sin(yawT - r.yaw), Math.cos(yawT - r.yaw))
    }
    r.yaw += (yawT - r.yaw) * k
    r.pitch += (pitchT - r.pitch) * k
    // Distance and lens move together in log space, so switching views dollies smoothly.
    r.fov += (fovT - r.fov) * k
    r.dist = Math.exp(Math.log(r.dist) + (Math.log(distT) - Math.log(r.dist)) * k)
    const cp = Math.cos(r.pitch)
    const out = this.orbitOut
    out.look.set(...cfg.target)
    if (o.view === 1) out.look.y = cfg.target[1] - cfg.fit.h * 0.4
    out.pos.set(
      out.look.x + Math.sin(r.yaw) * cp * r.dist,
      out.look.y + Math.sin(r.pitch) * r.dist,
      out.look.z + Math.cos(r.yaw) * cp * r.dist,
    )
    out.fov = r.fov
    this.orbitHeading.set(-Math.sin(r.yaw), 0, -Math.cos(r.yaw))
    // Section: remove everything on the camera's side of the cut plane through the target.
    const clip = this.common.uClip.value as Vector4
    if (o.view === 2 && o.open) {
      const yaw = cfg.front + cfg.section
      const nx = Math.sin(yaw)
      const nz = Math.cos(yaw)
      clip.set(nx, 0, nz, nx * cfg.target[0] + nz * cfg.target[2])
    } else {
      clip.set(0, 0, 0, 1e9)
    }
    return out
  }

  // ───────────────────────── studies ─────────────────────────

  private updateStudies(p: number, time: number, open: number): void {
    const built = (i: number) => open === i

    // Iris.
    const irisOpen = lin(W.Iris, p)
    this.iris.u.uBuild.value = irisOpen
    this.iris.u.uSeams.value = irisOpen > 0 ? 1 : 0
    this.iris.lines.material.uniforms.uProgress.value = p

    // ST-01: stamp.
    this.aqueduct.u.uBuild.value = built(0) ? 1 : stampAt(p)
    this.aqueduct.xray.material.uniforms.uProgress.value = p

    // ST-02: crack, scatter with the falling camera, gather into ribs; piers, webs.
    const r = this.ribs.u
    r.uBuild.value = built(1) ? 1 : gatherAt(p)
    r.uBuild2.value = lin(W.Crack, p)
    r.uBuild3.value = ease([W.Shatter[0], W.Shatter[1] + 0.01], p)
    const fall = p > W.Crack[1] && p < W['Re-stack'][1] + 0.01 ? Math.min(0, this.camera.position.y - (Y1 + 3.6)) : 0
    ;(r.uFall.value as Vector3).set(0, p >= W['Re-stack'][1] + 0.01 ? -25.9 : fall, 0)
    // The boss stones turn signal only once they sit in the vault.
    r.uSignalOn.value = built(1) ? 1 : smooth(W.Spring[1], W.Vault[1], p)
    const fb = this.fabric.u
    fb.uBuild.value = built(1) ? 1 : lin([W.Spring[0], W.Spring[1] + 0.012], p)
    fb.uBuild2.value = built(1) ? 1 : lin(W.Vault, p)

    // ST-03: slab → net → sag → invert → shell.
    const s = this.shell.u
    const net = lin(W.Net, p)
    const flip = built(2) ? 1 : ease([W.Invert[0], W.Invert[1] - 0.004], p)
    s.uFlip.value = flip
    s.uSag.value = 1.55 * ease([W.Net[1] - 0.004, W.Sag[1]], p) + 0.25 * ease([W.Sag[1], W.Invert[0] + 0.01], p)
    s.uFill.value = built(2) ? 1 : Math.max(1 - net, ease([W.Invert[0] + 0.016, W.Invert[1]], p))
    s.uChain.value = net * (1 - flip)
    const shellOn = smooth(W.Invert[1] - 0.012, W.Invert[1], p)
    s.uRipple.value = (built(2) ? 0.35 : 0.35 + 0.65 * (1 - lin([W.Breathe[0], W.Spin[0] + 0.02], p))) * shellOn
    s.uBreathe.value = 0.035 * shellOn
    s.uCrest.value = shellOn
    s.uPhase.value = p * 700 + time * 1.4
    s.uTime.value = time

    // ST-04: podium slam, formwork lifts, pour, strike, cut.
    const g = this.gate.u
    g.uBuild.value = built(3) ? 1 : lin([W.Slam[0], SLAM_IMPACT], p)
    g.uPour.value = 0.6 + 4.95 * (built(3) ? 1 : ease(W.Pour, p))
    const cut = built(3) ? 1 : lin(W.Cut, p)
    g.uBuild3.value = cut
    g.uSignalOn.value = smooth(0, 0.25, cut)
    const fwu = this.gate.fu
    fwu.uBuild.value = lin(W.Formwork, p)
    fwu.uBuild2.value = built(3) ? 1 : lin(W.Strike, p)
    // Rise: the gate flattens into its own plan.
    const flat = open === 3 ? 0 : ease([W.Rise[0], W.Rise[1] - 0.006], p)
    this.gate.mesh.scale.y = 1 - 0.985 * flat
    this.gate.rebar.material.uniforms.uProgress.value = p

    // Plan sheet.
    // Hand-off to the Index: the plan un-draws while the Index draws its own over it.
    const handoff = state.index.handoff
    this.plan.material.uniforms.uProgress.value = handoff > 0 ? W.Plan[0] + (p - W.Plan[0]) * (1 - handoff) : p
  }

  private updateVisibility(p: number, open: number, solo: number): void {
    const inW = (w: readonly [number, number]) => p >= w[0] && p <= w[1]
    const overlay = open >= 0
    const only = (i: number, base: boolean) => (overlay ? open === i : base)

    this.floors[0].mesh.visible = !overlay && inW(SHOW.page)
    this.floors[1].mesh.visible = only(0, inW(SHOW.floor1))
    this.floors[2].mesh.visible = only(1, inW(SHOW.floor2))
    this.floors[3].mesh.visible = only(2, inW(SHOW.floor3))
    this.floors[4].mesh.visible = only(3, inW(SHOW.floor4))
    this.shaft.visible = !overlay && solo < 0 && p < W.Rise[0]
    this.iris.mesh.visible = !overlay && inW(SHOW.page)
    this.iris.lines.mesh.visible = !overlay && p < W.Iris[0] + 0.016
    this.aqueduct.mesh.visible = only(0, inW(SHOW.aqueduct))
    this.aqueduct.xray.mesh.visible = this.aqueduct.mesh.visible && this.lens.w > 0.001
    this.ribs.mesh.visible = only(1, inW(SHOW.ribs))
    this.fabric.mesh.visible = only(1, inW(SHOW.fabric))
    this.shell.mesh.visible = only(2, inW(SHOW.shell))
    this.gate.mesh.visible = only(3, inW(SHOW.gate))
    this.gate.formwork.visible = !overlay && inW([W.Formwork[0], W.Strike[1]])
    this.gate.rebar.mesh.visible = this.gate.mesh.visible && this.lens.w > 0.001
    this.plan.mesh.visible = !overlay && inW(SHOW.plan)
  }

  /** Lens (floors 01 + 04), explode (02), spin (03 + 04) from src/work/pointer.ts. */
  private updatePointerUniforms(p: number, overlay: boolean): void {
    const wp = state.work.pointer
    const ptr = state.pointer
    const dpr = this.dpr
    const lensOn = overlay ? 0 : wp.lens
    this.lens.set(ptr.px * dpr, (this.height - ptr.py) * dpr, wp.radius * dpr, lensOn)
    for (const set of [this.aqueduct.xray, this.gate.rebar]) {
      const u = set.material.uniforms
      ;(u.uPointer.value as Vector3).set(this.lens.x, this.lens.y, lensOn)
      u.uLensRadius.value = this.lens.z
    }
    const explode = overlay ? 0 : wp.explode
    this.ribs.u.uExplode.value = explode
    this.fabric.u.uExplode.value = explode
    const spin = overlay ? 0 : wp.spin
    this.shell.u.uSpin.value = spin
    const gateSpin = p > W.Cut[1] && p < W.Rise[0] ? spin : 0
    this.gate.mesh.rotation.y = gateSpin
    this.gate.rebar.mesh.rotation.y = gateSpin
  }

  private updateFloors(p: number, open: number): void {
    const hole = (i: number) => this.floors[i].u.uHole.value as Vector4
    const overlay = open >= 0
    hole(0).set(1, SHAFT_R, 0, 0)
    hole(1).set(overlay ? 0 : 1, SHAFT_R, 0, 0)
    hole(2).set(overlay ? 0 : 2, PIT, 0, 0)
    // Floor 3's pit stays shut under the shell and opens (a growing square) for the drop.
    const pit = PIT * ease([W.Spin[1] - 0.004, W.Drop[0] + 0.01], p)
    hole(3).set(overlay || pit < 0.01 ? 0 : 2, pit, 0, 0)
    hole(4).set(0, 0, 0, 0)

    // Stamp rings under the aqueduct's most recent bays.
    const rings1 = this.floors[1].u.uRings.value as Vector4[]
    rings1.forEach((r) => r.set(0, 0, 0, 0))
    if (!overlay) {
      const s = stampAt(p)
      const a = AQUEDUCT.frame
      const c = Math.cos(a.yaw)
      const sn = Math.sin(a.yaw)
      let slot = 0
      for (let i = 13; i >= 0 && slot < 4; i--) {
        const age = s - bayLandsAt(i)
        if (age < 0 || age > 0.14) continue
        const lx = i * AQUEDUCT.pitch
        rings1[slot++].set(a.pos[0] + c * lx, a.pos[2] - sn * lx, 0.6 + age * 70, 1 - age / 0.14)
      }
    }
    // The slam: two rings from the podium's footprint.
    const rings4 = this.floors[4].u.uRings.value as Vector4[]
    rings4.forEach((r) => r.set(0, 0, 0, 0))
    const age = p - SLAM_IMPACT
    if (!overlay && age >= 0 && age < 0.03) {
      const gp = GATE.frame.pos
      rings4[0].set(gp[0], gp[2], 5 + age * 700, 1 - age / 0.03)
      rings4[1].set(gp[0], gp[2], 5 + age * 420, (1 - age / 0.03) * 0.6)
    }
  }

  private updateStreaks(dt: number, off: boolean): void {
    const y = this.camera.position.y
    const vy = dt > 0 && Number.isFinite(this.lastY) ? (y - this.lastY) / dt : 0
    this.lastY = y
    const target = off ? 0 : smooth(2.5, 28, Math.abs(vy))
    const k = dt > 0 ? 1 - Math.exp(-dt * 10) : 1
    this.speed += (target - this.speed) * k
    state.work.speed = this.speed
    // Straight down, vertical streaks collapse to specks: fade them there.
    this.camera.getWorldDirection(this.f)
    const along = 1 - smooth(0.88, 0.97, Math.abs(this.f.y))
    this.streaks.mesh.visible = this.speed * along > 0.01
    this.streaks.u.uLength.value = 1 + this.speed * 7
    this.streaks.u.uAlpha.value = this.speed * 0.5 * along
  }

  /** Level, the current study's screen rect, plan label anchors. */
  private updateReadouts(p: number, overlay: boolean): void {
    const w = state.work
    w.level = this.camera.position.y - (p > W.Rise[0] ? 0 : EYE)

    const hold = FLOORS.findIndex((f) => p >= f.hold[0] - 0.01 && p <= f.hold[1] + 0.005)
    const hit = w.hit
    hit.valid = false
    if (hold >= 0 && !overlay) this.projectBounds(BOUNDS[hold])

    if (p > W.Plan[0] - 0.01) {
      PLAN.panels.forEach(([x, z], i) => {
        this.v.set(x - PLAN.half, Y4, z - PLAN.half).project(this.camera)
        w.plan[i].x = (this.v.x * 0.5 + 0.5) * this.width
        w.plan[i].y = (1 - (this.v.y * 0.5 + 0.5)) * this.height
      })
    }
  }

  private projectBounds(b: Bounds): void {
    const hit = state.work.hit
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    let behind = false
    const c = b.frame ? Math.cos(b.frame.yaw) : 1
    const s = b.frame ? Math.sin(b.frame.yaw) : 0
    for (let i = 0; i < 8; i++) {
      const lx = i & 1 ? b.max[0] : b.min[0]
      const ly = i & 2 ? b.max[1] : b.min[1]
      const lz = i & 4 ? b.max[2] : b.min[2]
      if (b.frame) {
        const f = b.frame.pos
        this.v.set(f[0] + c * lx + s * lz, f[1] + ly, f[2] - s * lx + c * lz)
      } else {
        this.v.set(lx, ly, lz)
      }
      this.v.applyMatrix4(this.camera.matrixWorldInverse)
      if (this.v.z > -0.1) {
        behind = true
        continue
      }
      this.v.applyMatrix4(this.camera.projectionMatrix)
      const sx = (this.v.x * 0.5 + 0.5) * this.width
      const sy = (1 - (this.v.y * 0.5 + 0.5)) * this.height
      x0 = Math.min(x0, sx)
      y0 = Math.min(y0, sy)
      x1 = Math.max(x1, sx)
      y1 = Math.max(y1, sy)
    }
    if (behind) {
      x0 = 0
      y0 = 0
      x1 = this.width
      y1 = this.height
    }
    x0 = Math.max(0, x0)
    y0 = Math.max(0, y0)
    x1 = Math.min(this.width, x1)
    y1 = Math.min(this.height, y1)
    hit.x = x0
    hit.y = y0
    hit.w = Math.max(0, x1 - x0)
    hit.h = Math.max(0, y1 - y0)
    hit.valid = hit.w > 8 && hit.h > 8
  }

  /** Sound markers crossed going forward since the last frame (a few per frame at most). */
  private fireSfx(p: number): void {
    const last = this.lastP
    this.lastP = p
    if (p <= last || p - last > 0.06) return
    let n = 0
    for (const [t, kind] of this.markers) {
      if (t > p) break
      if (t > last && n < 3) {
        emitSfx(kind as Sfx)
        n++
      }
    }
  }

  dispose(): void {
    this.geometries.forEach((g) => g.dispose())
    this.strokeSets.forEach((s) => s.geometry.dispose())
    this.materials.forEach((m) => m.dispose())
    this.scene.clear()
  }
}
