/**
 * The live miniatures: each storey of Section A–A re-renders the real geometry of its
 * section with that section's own builder and shader, at the finished state, scaled into
 * the storey and parked under one Object3D per storey (the exploded view and the drawers
 * move those). Signal is switched off everywhere: in About the route is the one orange
 * element.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  NormalBlending,
  ShaderMaterial,
  Sphere,
  Vector2,
  Vector3,
  Vector4,
} from 'three'
import type { Material } from 'three'
import { CORRIDOR, archDefines } from '../archProfiles'
import { PALETTE, groundUniform } from '../palette'
import { createPortalGeometry } from '../portalGeometry'
import portalVert from '../shaders/portal.vert.glsl?raw'
import portalFrag from '../shaders/portal.frag.glsl?raw'
import concrete from '../shaders/concrete.glsl?raw'
import { buildBrutalist, buildGothic, buildParabolic, buildRoman } from '../construct/chapters'
import { CHAPTERS, STRING_LINES } from '../../construct/schedule'
import { Sketch, createStrokeGeometry } from '../construct/strokes'
import type { StrokeDef, V3 as SV3 } from '../construct/strokes'
import strokeVert from '../construct/shaders/stroke.vert.glsl?raw'
import strokeFrag from '../construct/shaders/stroke.frag.glsl?raw'
import { createBlockGeometry } from '../work/blocks'
import type { Block } from '../work/blocks'
import { SHELL, buildAqueduct, buildGate, buildNave } from '../work/studies'
import blockVert from '../work/shaders/block.vert.glsl?raw'
import blockFrag from '../work/shaders/block.frag.glsl?raw'
import shellVert from '../work/shaders/shell.vert.glsl?raw'
import shellFrag from '../work/shaders/shell.frag.glsl?raw'
import { floorY } from '../../work/schedule'
import { FRONT, STOREYS, worldY } from '../../about/layout'

type U = Record<string, { value: unknown }>

const LIGHT = new Vector3(-0.45, 0.72, 0.55).normalize()

/** Corridor: portals along x, faces toward +x (the section view looks from the right). */
export const CORRIDOR_MINI = { count: 20, scale: 0.8, x0: 18.2 }
/** Drawing office: the four constructions side by side on the board. */
const OFFICE = { scale: 0.75, x: [-14.4, -4.8, 4.8, 14.4], z: -FRONT + 0.1, lift: 0.55, box: { x: 5.4, y0: -0.4, y1: 4.9 } }
const SAMPLES = 32

export interface StudyRef {
  mesh: Mesh
  u: U
}

export interface StrokeSet {
  mesh: Mesh
  material: ShaderMaterial
  xf: Vector4[]
  t: Vector4[]
}

/** Clip a segment to an axis-aligned rectangle in x/y (Liang–Barsky); null if outside. */
function clipSegment(a: SV3, b: SV3, x0: number, x1: number, y0: number, y1: number): [SV3, SV3] | null {
  let t0 = 0
  let t1 = 1
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const tests: Array<[number, number]> = [
    [-dx, a[0] - x0],
    [dx, x1 - a[0]],
    [-dy, a[1] - y0],
    [dy, y1 - a[1]],
  ]
  for (const [pp, q] of tests) {
    if (pp === 0) {
      if (q < 0) return null
      continue
    }
    const r = q / pp
    if (pp < 0) t0 = Math.max(t0, r)
    else t1 = Math.min(t1, r)
    if (t0 > t1) return null
  }
  const at = (t: number): SV3 => [a[0] + dx * t, a[1] + dy * t, a[2] + (b[2] - a[2]) * t]
  return [at(t0), at(t1)]
}

/**
 * The four constructions as one grouped sketch: group = chapter, channel 0 = its own
 * progress 0 → 1 (stroke windows remapped from the construction section's timeline).
 */
export function buildOffice(counted?: { strokes: number; points: number }): Sketch {
  const out = new Sketch()
  const drawings = [buildRoman(), buildGothic(), buildParabolic(STRING_LINES), buildBrutalist()]
  // As the construction section counts them: drawn strokes (not the aids, kind 3) and points.
  if (counted) {
    counted.strokes = drawings.reduce((n, d) => n + d.sketch.strokes.filter((s) => s.kind !== 3).length, 0)
    counted.points = drawings.reduce((n, d) => n + d.sketch.points.length, 0)
  }
  const { x: bx, y0, y1 } = OFFICE.box
  drawings.forEach((d, i) => {
    const ch = CHAPTERS[i]
    const span = ch.end - ch.start
    const remap = (t: number) => Math.min(1, Math.max(0, (t - ch.start) / span))
    for (const s of d.sketch.strokes) {
      // Only what belongs to this chapter's window (aids of later chapters are skipped).
      if (s.t1 < ch.start - 1e-4 || s.t0 > ch.end + 1e-4) continue
      let p0 = s.p0
      let p1 = s.p1
      if (s.kind === 0) {
        const c = clipSegment(s.p0, s.p1, -bx, bx, y0, y1)
        if (!c) continue
        ;[p0, p1] = c
      }
      const def: StrokeDef = {
        ...s,
        p0,
        p1,
        t0: remap(s.t0),
        t1: Math.max(remap(s.t1), remap(s.t0) + 1e-3),
        fade: s.fade ? [remap(s.fade[0]), Math.max(remap(s.fade[1]), remap(s.fade[0]) + 1e-3), s.fade[2]] : null,
        group: i,
        channel: 0,
      }
      out.strokes.push(def)
    }
  })
  return out
}

/** Per-storey groups holding every miniature, plus the handles the layer drives. */
export class Miniatures {
  readonly storeys: Group[] = []
  readonly materials: Material[] = []
  readonly geometries: BufferGeometry[] = []
  readonly common: U

  readonly portals: { mesh: Mesh; u: U }
  readonly office: StrokeSet
  readonly aqueduct: StudyRef
  readonly ribs: StudyRef
  readonly fabric: StudyRef
  readonly shell: StudyRef
  readonly gate: StudyRef

  private morph = 0
  /** The drawing office's strokes and construction points, and the four studies' blocks. */
  readonly counts = { strokes: 0, points: 0, blocks: 0 }

  constructor(coarse: boolean) {
    this.common = {
      uGround: groundUniform,
      uBone: { value: new Color(PALETTE.bone) },
      uConcrete: { value: new Color(PALETTE.concrete) },
      uConcreteDark: { value: new Color(PALETTE.concreteDark) },
      uInk: { value: new Color(PALETTE.ink) },
      uSignal: { value: new Color(PALETTE.signal) },
      uLightDir: { value: LIGHT },
      uLineWidth: { value: 1 },
      uFogDensity: { value: 0 },
      uDpr: { value: 1 },
      uClip: { value: new Vector4(0, 0, 0, 1e9) },
    }
    for (let i = 0; i < STOREYS.length; i++) this.storeys.push(new Group())

    // ── L01: the corridor ──
    this.portals = this.createPortals()
    const corridor = new Group()
    corridor.add(this.portals.mesh)
    corridor.rotation.y = Math.PI / 2
    corridor.scale.setScalar(CORRIDOR_MINI.scale)
    corridor.position.set(CORRIDOR_MINI.x0, worldY(STOREYS[0].floor), 0)
    this.storeys[0].add(corridor)

    // ── L02: the drawing office (bone on the ink board) ──
    this.office = this.createStrokes(buildOffice(this.counts), 4)
    this.storeys[1].add(this.office.mesh)

    // ── L03: the four studies, one per floor of the shaft ──
    const floors = STOREYS[2].floors!
    const aq = buildAqueduct()
    this.aqueduct = this.blockMesh(aq.blocks, 'STUDY_AQUEDUCT')
    this.place(this.aqueduct.mesh, [-(-1.9 + 41) / 2, 0, 0], 0.513, 0, [0, worldY(floors[0]), -1.2])
    this.aqueduct.u.uBuild.value = 1

    const nave = buildNave()
    this.ribs = this.blockMesh(nave.ribs, 'STUDY_RIBS', true)
    this.fabric = this.blockMesh(nave.fabric, 'STUDY_FABRIC')
    const naveGroup = new Group()
    naveGroup.add(this.ribs.mesh, this.fabric.mesh)
    this.place(naveGroup, [0, -floorY(1), 21], 0.368, Math.PI / 2, [0, worldY(floors[1]), -0.6])
    for (const r of [this.ribs, this.fabric]) {
      r.u.uBuild.value = 1
      r.u.uBuild2.value = 1
      r.u.uBuild3.value = 1
    }

    this.shell = this.createShell(coarse)
    this.place(this.shell.mesh, [-SHELL.centre[0], -SHELL.centre[1], -SHELL.centre[2]], 0.78, 0, [0, worldY(floors[2]), -0.8])

    const gate = buildGate()
    this.gate = this.blockMesh(gate.blocks, 'STUDY_GATE')
    this.place(this.gate.mesh, [0, 0, 0], 0.7, 0, [0, worldY(floors[3]), -0.9])
    this.gate.u.uBuild.value = 1
    this.gate.u.uPour.value = 5.55
    this.gate.u.uBuild3.value = 1
    this.counts.blocks = aq.blocks.length + nave.ribs.length + nave.fabric.length + gate.blocks.length
  }

  /** Wrap `obj` so its local `origin` lands at `at`, scaled by s and turned by yaw. */
  private place(obj: Mesh | Group, origin: [number, number, number], s: number, yaw: number, at: [number, number, number]): void {
    const inner = new Group()
    inner.position.set(...origin)
    inner.add(obj)
    const outer = new Group()
    outer.add(inner)
    outer.scale.setScalar(s)
    outer.rotation.y = yaw
    outer.position.set(...at)
    this.storeys[2].add(outer)
  }

  private track<T extends Material>(m: T): T {
    this.materials.push(m)
    return m
  }

  private createPortals(): { mesh: Mesh; u: U } {
    const n = CORRIDOR_MINI.count
    const geometry = createPortalGeometry(n)
    this.geometries.push(geometry)
    const u: U = {
      uGround: groundUniform,
      uBone: this.common.uBone,
      uInk: this.common.uInk,
      uConcrete: this.common.uConcrete,
      uConcreteDark: this.common.uConcreteDark,
      uSignal: this.common.uSignal,
      uLightDir: this.common.uLightDir,
      uLineWidth: this.common.uLineWidth,
      uTravel: { value: 0 },
      uSpacing: { value: CORRIDOR.spacing },
      uLeadZ: { value: 0 },
      uDepth: { value: CORRIDOR.frameDepth },
      uBend: { value: new Vector2() },
      uFogDensity: { value: 0 },
      uDark: { value: 0 },
      uCount: { value: n },
      uOffset: { value: 0 },
      uZFront: { value: 0 },
      uMorphBase: { value: 0 },
      uMorphStep: { value: 3 / (n - 1) },
      uTwist: { value: 0 },
      uAxisY: { value: CORRIDOR.axisY },
      uExtrude: { value: 1 },
      uSpread: { value: 1 },
      uDraw: { value: 1 },
      uFill: { value: 1 },
      uOuter: { value: new Vector2(CORRIDOR.outerHalfWidth, CORRIDOR.outerHeight) },
      // No signal portal here; a sliver of flatten keeps the near-camera grit off.
      uHighlightEvery: { value: 1e4 },
      uHighlightPhase: { value: 0.5 },
      uFlatten: { value: 0.002 },
      uFlatZ: { value: 0 },
      uAlpha: { value: 1 },
    }
    const defines = { BEND_K: CORRIDOR.bendK.toFixed(5), BEND_KY: CORRIDOR.bendKY.toFixed(5), ...archDefines() }
    const material = this.track(
      new ShaderMaterial({ vertexShader: portalVert, fragmentShader: concrete + portalFrag, defines, side: DoubleSide, uniforms: u }),
    )
    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.renderOrder = 2
    return { mesh, u }
  }

  private blockMesh(blocks: Block[], define: string, alt = false): StudyRef {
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
      uFloorY: { value: -1e3 },
      uSignalOn: { value: 0 },
      uSeams: { value: 1 },
      uAlpha: { value: 1 },
      uLens: { value: new Vector4(0, 0, 0, 0) },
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
    mesh.renderOrder = 2
    return { mesh, u }
  }

  private createShell(coarse: boolean): StudyRef {
    const n = coarse ? 40 : 56
    const pos = new Float32Array((n + 1) * (n + 1) * 3)
    const index: number[] = []
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) pos.set([i / n, j / n, 0], (j * (n + 1) + i) * 3)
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
      uSag: { value: 1.8 },
      uFlip: { value: 1 },
      uBreathe: { value: 0.035 },
      uRipple: { value: 0.35 },
      uPhase: { value: 0 },
      uTime: { value: 0 },
      uSpin: { value: 0 },
      uFill: { value: 1 },
      uChain: { value: 0 },
      uStrings: { value: SHELL.strings },
      uCrest: { value: 0 },
      uAlpha: { value: 1 },
    }
    const material = this.track(
      new ShaderMaterial({ vertexShader: shellVert, fragmentShader: concrete + shellFrag, side: DoubleSide, transparent: true, uniforms: u }),
    )
    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.renderOrder = 2
    return { mesh, u }
  }

  private createStrokes(sketch: Sketch, groups: number): StrokeSet {
    const geometry = createStrokeGeometry(sketch.strokes, SAMPLES)
    this.geometries.push(geometry)
    const xf = Array.from({ length: groups }, () => new Vector4(0, 0, 0, 1))
    const t = Array.from({ length: groups }, () => new Vector4(1, 1, 1, 1))
    const material = this.track(
      new ShaderMaterial({
        vertexShader: strokeVert,
        fragmentShader: strokeFrag,
        defines: { SAMPLES: SAMPLES.toFixed(1), GROUPED: '', GROUPS: String(groups) },
        transparent: true,
        depthTest: true,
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
          // Bone on the ink board; the finished profiles stay bone (no signal here).
          uInvert: { value: 0 },
          uBone: { value: new Color(PALETTE.bone) },
          uInk: { value: new Color(PALETTE.ink) },
          uSignal: { value: new Color(PALETTE.bone) },
          uSnapId: { value: -1 },
          uAlpha: { value: 1 },
          uGroupXf: { value: xf },
          uGroupT: { value: t },
        },
      }),
    )
    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.renderOrder = 3
    return { mesh, material, xf, t }
  }

  setPixelRatio(dpr: number, width: number, height: number): void {
    ;(this.common.uLineWidth as { value: number }).value = dpr
    ;(this.common.uDpr as { value: number }).value = dpr
    const m = this.office.material.uniforms
    ;(m.uResolution.value as Vector2).set(width * dpr, height * dpr)
    m.uDpr.value = dpr
  }

  /**
   * Idle loops (only while drawn): the corridor's morph drifts along it, the office's
   * constructions draw on and off in turn, the shell breathes. `frozen`: posters and
   * validation get the finished state.
   */
  update(dt: number, time: number, frozen: boolean, office: { x: number; y: number; z: number }): void {
    this.morph = frozen ? 0 : this.morph + dt * 0.16
    this.portals.u.uMorphBase.value = this.morph
    // Office: chapter groups at their spot on the board, plus the storey offset.
    const y = worldY(STOREYS[1].floor) + OFFICE.lift
    for (let i = 0; i < 4; i++) {
      this.office.xf[i].set(OFFICE.x[i] + office.x, y + office.y, OFFICE.z + office.z, OFFICE.scale)
      let k = 1
      if (!frozen) {
        // 10 s cycle per chapter, staggered: draw (60 %), hold, rewind.
        const ph = (time / 10 + i * 0.25) % 1
        k = ph < 0.6 ? ph / 0.6 : ph < 0.85 ? 1 : 1 - (ph - 0.85) / 0.15
        k = Math.max(0.0001, k)
      }
      this.office.t[i].set(k, k, k, k)
    }
    this.shell.u.uTime.value = frozen ? 0 : time
    this.shell.u.uPhase.value = frozen ? 0 : time * 1.4
  }

  dispose(): void {
    this.materials.forEach((m) => m.dispose())
    this.geometries.forEach((g) => g.dispose())
  }
}
