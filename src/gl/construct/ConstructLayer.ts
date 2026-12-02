import { Color, DoubleSide, Mesh, NormalBlending, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3, Vector4 } from 'three'
import type { InstancedBufferAttribute, InstancedBufferGeometry } from 'three'
import { state } from '../../state'
import { INVERT, STRING_LINES, burstAt, chapterAlpha, chapterAt, finaleAlpha, orbitAt, smooth, warpAt, zoomAt } from '../../construct/schedule'
import { ARCH_DIMS } from '../archProfiles'
import { ELEVATION_FOV, elevationFrame } from '../elevation'
import type { ElevationFrame } from '../elevation'
import { PALETTE } from '../palette'
import type { Layer } from '../Stage'
import { buildBrutalist, buildFinale, buildGothic, buildIntro, buildParabolic, buildRoman } from './chapters'
import type { Drawing } from './chapters'
import { KIND, MODE, SAMPLES, createStrokeGeometry } from './strokes'
import type { SnapPoint, StrokeDef } from './strokes'
import strokeVert from './shaders/stroke.vert.glsl?raw'
import strokeFrag from './shaders/stroke.frag.glsl?raw'
import fieldVert from './shaders/field.vert.glsl?raw'
import fieldFrag from './shaders/field.frag.glsl?raw'

const SNAP_RADIUS = 28 // css px
const LENS = { radius: 150, push: 22 } // css px

interface Part {
  drawing: Drawing
  mesh: Mesh
  material: ShaderMaterial
  geometry: InstancedBufferGeometry
  /** Markers sorted by time, for sound ticks. */
  ticks: number[]
}

/**
 * "How to draw an arch": construction strokes + moiré field in the elevation plane,
 * drawn into the shared stage after the corridor. Everything is driven by
 * state.construct.progress through src/construct/schedule.ts.
 */
export class ConstructLayer implements Layer {
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(ELEVATION_FOV, 1, 0.1, 200)

  private readonly coarse: boolean
  private readonly common: Record<string, { value: unknown }>
  private readonly parts: Part[] = []
  private readonly fieldMaterial: ShaderMaterial
  private readonly fieldGeometry = new PlaneGeometry(2, 2)
  private readonly live: { geometry: InstancedBufferGeometry; material: ShaderMaterial; mesh: Mesh }
  private readonly frame: ElevationFrame = { x: 0, y: 0, distance: 1, halfHeight: 1 }

  /** Current plane half-height in view (world units); differs from the frame while zoomed. */
  private halfH = 1
  private width = 1
  private height = 1
  private dpr = 1
  private lens = 0
  private lastProgress = 0
  private readonly v = new Vector3()
  private readonly target = new Vector3()

  constructor(coarse: boolean) {
    this.coarse = coarse
    const bone = new Color(PALETTE.bone)
    const ink = new Color(PALETTE.ink)

    this.common = {
      uProgress: { value: 0 },
      uResolution: { value: new Vector2(1, 1) },
      uDpr: { value: 1 },
      uPointer: { value: new Vector3(-1e4, -1e4, 0) },
      uLensRadius: { value: LENS.radius },
      uLensPush: { value: LENS.push },
      uInvert: { value: 0 },
      uBone: { value: bone },
      uInk: { value: ink },
      uSignal: { value: new Color(PALETTE.signal) },
      uSnapId: { value: -1 },
    }

    // ── Moiré field (behind the strokes) ──
    this.fieldMaterial = new ShaderMaterial({
      vertexShader: fieldVert,
      fragmentShader: fieldFrag,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uResolution: this.common.uResolution,
        uDpr: this.common.uDpr,
        uPointer: this.common.uPointer,
        uLensRadius: this.common.uLensRadius,
        uLensPush: this.common.uLensPush,
        uInvert: this.common.uInvert,
        uBone: this.common.uBone,
        uInk: this.common.uInk,
        uRings: { value: new Vector4() },
        uRingCentres: { value: new Vector4() },
        uLines: { value: new Vector4() },
        uLinesPhase: { value: 0 },
        uGrid: { value: new Vector4() },
        uAlpha: { value: 0 },
      },
    })
    const field = new Mesh(this.fieldGeometry, this.fieldMaterial)
    field.frustumCulled = false
    field.renderOrder = 0
    this.scene.add(field)

    // ── Drawings: intro overlay, four chapters, finale ──
    const drawings = [
      buildIntro(),
      buildRoman(),
      buildGothic(),
      buildParabolic(STRING_LINES),
      buildBrutalist(),
      buildFinale(),
    ]
    drawings.forEach((drawing, i) => this.parts.push(this.createPart(drawing, i + 1)))

    // ── Live compass: a dashed circle through the cursor and its radius ──
    const liveStrokes: StrokeDef[] = [0, 1].map((i) => ({
      kind: i === 0 ? KIND.arc : KIND.line,
      p0: [0, 0, 0],
      p1: [0, 0, 0],
      p2: [0, 0, 0],
      t0: -2,
      t1: -2,
      fade: null,
      width: 1,
      mode: MODE.aid,
      dash: i === 0 ? 96 : 20,
      id: -1,
    }))
    const liveGeometry = createStrokeGeometry(liveStrokes)
    const liveMaterial = this.strokeMaterial()
    const liveMesh = new Mesh(liveGeometry, liveMaterial)
    liveMesh.frustumCulled = false
    liveMesh.renderOrder = 20
    liveMesh.visible = false
    this.scene.add(liveMesh)
    this.live = { geometry: liveGeometry, material: liveMaterial, mesh: liveMesh }
  }

  private strokeMaterial(): ShaderMaterial {
    return new ShaderMaterial({
      vertexShader: strokeVert,
      fragmentShader: strokeFrag,
      defines: { SAMPLES: SAMPLES.toFixed(1) },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: NormalBlending,
      side: DoubleSide,
      uniforms: {
        ...this.common,
        uAlpha: { value: 0 },
        uWarp: { value: 0 },
        uWarpPhase: { value: 0 },
      },
    })
  }

  private createPart(drawing: Drawing, order: number): Part {
    const geometry = createStrokeGeometry(drawing.sketch.strokes)
    const material = this.strokeMaterial()
    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.renderOrder = order
    mesh.visible = false
    this.scene.add(mesh)
    const ticks = drawing.sketch.points.map((p) => p.t).sort((x, y) => x - y)
    return { drawing, mesh, material, geometry, ticks }
  }

  prepareCompile(): void {
    // update() re-hides whatever shouldn't be drawn on the next frame.
    this.parts.forEach((p) => (p.mesh.visible = true))
    this.live.mesh.visible = true
  }

  setPixelRatio(dpr: number): void {
    this.dpr = dpr
    ;(this.common.uDpr as { value: number }).value = dpr
    this.syncResolution()
  }

  resize(width: number, height: number): void {
    this.width = width
    this.height = height
    this.camera.aspect = width / height
    elevationFrame(this.camera.aspect, this.frame)
    this.syncResolution()
  }

  private syncResolution(): void {
    ;(this.common.uResolution.value as Vector2).set(this.width * this.dpr, this.height * this.dpr)
  }

  update(dt: number): boolean {
    const c = state.construct
    if (!c.active || c.handoff <= 0) {
      this.lastProgress = c.progress
      return false
    }
    const p = c.progress
    const u = this.common
    ;(u.uProgress as { value: number }).value = p
    ;(u.uInvert as { value: number }).value = c.invert

    this.placeCamera(p)

    // Drawing visibility.
    const alphas = [
      c.handoff * (p < 0.1 ? 1 : 0),
      chapterAlpha(0, p),
      chapterAlpha(1, p),
      chapterAlpha(2, p),
      chapterAlpha(3, p),
      finaleAlpha(p),
    ]
    // Poster capture: only the chapter being photographed.
    if (c.solo >= 0) alphas.forEach((_, i) => (alphas[i] = i === c.solo + 1 ? 1 : 0))
    this.parts.forEach((part, i) => {
      const a = alphas[i]
      part.mesh.visible = a > 0.001
      part.material.uniforms.uAlpha.value = a
    })
    const brutal = this.parts[4].material.uniforms
    brutal.uWarp.value = warpAt(p)
    brutal.uWarpPhase.value = p * 60

    this.updateField(p)
    this.updatePointer(dt, p)
    this.countTicks(p)
    return true
  }

  /**
   * Elevation framing. The parabolic chapter pulls back (ground line fixed on screen) to keep
   * the tangents' meeting point in view; the brutalist chapter swings into a wide
   * three-quarter view and back.
   */
  private placeCamera(p: number): void {
    const f = this.frame
    const solo = state.construct.solo
    // Posters show the whole construction: the parabola stays pulled back.
    const z = solo >= 0 ? (solo === 2 ? 1 : 0) : smooth(0, 1, zoomAt(p))
    const groundNdc = -f.y / f.halfHeight
    const top = 2 * ARCH_DIMS.parabolic.rise + 0.25
    const zoomedHalf = Math.max(f.halfHeight, top / (0.78 - groundNdc))
    const halfZ = f.halfHeight + (zoomedHalf - f.halfHeight) * z
    const yZ = -groundNdc * halfZ
    // Posters are also the static figures: centred.
    const xZ = solo >= 0 ? 0 : (f.x * halfZ) / f.halfHeight

    const o = orbitAt(p)
    const e = o * o * (3 - 2 * o)
    const cam = this.camera
    const fov = ELEVATION_FOV + 18 * e
    const halfH = halfZ * (1 - 0.12 * e)
    this.halfH = halfH
    const dist = halfH / Math.tan((fov * Math.PI) / 360)
    const yaw = -0.62 * e
    const pitch = 0.3 * e
    const centre = this.target.set(xZ, yZ + (2.2 - yZ) * e, -1.2 * e)
    cam.position.set(
      centre.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      centre.y + Math.sin(pitch) * dist,
      centre.z + Math.cos(yaw) * Math.cos(pitch) * dist,
    )
    cam.lookAt(centre)
    cam.updateMatrixWorld()
    cam.fov = fov
    // Pin released: shift the view so the drawing scrolls up with the page.
    const out = state.construct.scrollOut
    if (out > 0) cam.setViewOffset(this.width, this.height, 0, out, this.width, this.height)
    else if (cam.view?.enabled) cam.clearViewOffset()
    cam.updateProjectionMatrix()
  }

  private updateField(p: number): void {
    const f = this.fieldMaterial.uniforms
    const burst = burstAt(p)
    const ch = chapterAt(p)
    const dpr = this.dpr
    const lit = 1 - smooth(INVERT.start, INVERT.end, p)

    // Ring families from the chapter's compass centres.
    let ringA = 0
    let ringB = 0
    if (ch) {
      const local = (p - ch.start) / (ch.end - ch.start)
      const bell = smooth(0.05, 0.3, local) * (1 - smooth(0.75, 1, local))
      if (ch.id === 'roman') ringA = 0.16 * bell
      if (ch.id === 'gothic') {
        const peak = smooth(0.15, 0.4, local) * (1 - smooth(0.6, 0.85, local))
        ringA = 0.1 * bell + 0.2 * peak
        ringB = ringA
      }
      const rings = this.parts[ch.index + 1].drawing.rings
      this.toScreenPx(rings[0], 0)
      this.toScreenPx(rings[1], 2)
    }
    ;(f.uRings.value as Vector4).set(ringA, ringB, (this.coarse ? 16 : 13) * dpr, p * 140)

    // Parallel-line moiré: always faintly present, flaring at every hand-over.
    const par = ch?.id === 'parabolic' ? smooth(0.52, 0.58, p) * (1 - smooth(0.7, 0.74, p)) : 0
    const base = state.construct.solo >= 0 ? 0 : 0.035 + 0.2 * burst + 0.12 * par
    const spin = p * 9 + burst * 0.6
    ;(f.uLines.value as Vector4).set(base, spin, spin + 0.035 + 0.05 * burst, (14 - 6 * burst) * dpr)
    f.uLinesPhase.value = p * 90

    // Drafting grid in the elevation plane (fades while the camera orbits).
    const o = orbitAt(p)
    const pxPerUnit = (this.height * dpr) / (2 * this.halfH)
    this.v.set(0, 0, 0).project(this.camera)
    const ox = (this.v.x * 0.5 + 0.5) * this.width * dpr
    const oy = (this.v.y * 0.5 + 0.5) * this.height * dpr
    ;(f.uGrid.value as Vector4).set(0.07 * (1 - o), 0.6 * pxPerUnit, ox, oy)

    f.uAlpha.value = state.construct.handoff * (0.35 + 0.65 * lit) * (state.construct.solo >= 0 ? 0.6 : 1)
  }

  /** Writes a plane point's drawing-buffer px into uRingCentres (slot 0 = A, 2 = B). */
  private toScreenPx(point: readonly [number, number, number], slot: 0 | 2): void {
    this.v.set(point[0], point[1], point[2]).project(this.camera)
    const rc = this.fieldMaterial.uniforms.uRingCentres.value as Vector4
    const x = (this.v.x * 0.5 + 0.5) * this.width * this.dpr
    const y = (this.v.y * 0.5 + 0.5) * this.height * this.dpr
    if (slot === 0) rc.set(x, y, rc.z, rc.w)
    else rc.set(rc.x, rc.y, x, y)
  }

  /** Lens spring, compass readings, snap target and the live compass strokes. */
  private updatePointer(dt: number, p: number): void {
    const c = state.construct
    const ptr = state.pointer
    const engaged = ptr.active && !this.coarse && c.invert < 0.5 && p > 0.02
    const k = dt > 0 ? 1 - Math.exp(-dt * 6) : 1
    this.lens += ((engaged ? 1 : 0) - this.lens) * k

    const dpr = this.dpr
    // Compass centre of the current drawing, in css px.
    const ch = chapterAt(p)
    const part = ch ? this.parts[ch.index + 1] : null
    const compass = c.compass
    if (part) {
      const cc = part.drawing.compass
      this.v.set(cc[0], cc[1], cc[2]).project(this.camera)
      compass.x = (this.v.x * 0.5 + 0.5) * this.width
      compass.y = (1 - (this.v.y * 0.5 + 0.5)) * this.height
      compass.pxPerUnit = this.height / (2 * this.halfH)
      compass.active = true
    } else {
      compass.active = false
    }

    // Nearest visible construction point within reach.
    const snap = c.snap
    snap.active = false
    snap.id = -1
    if (engaged && part) {
      let best = SNAP_RADIUS * SNAP_RADIUS
      for (const pt of part.drawing.sketch.points as SnapPoint[]) {
        if (pt.t > p) continue
        this.v.copy(pt.p).project(this.camera)
        const x = (this.v.x * 0.5 + 0.5) * this.width
        const y = (1 - (this.v.y * 0.5 + 0.5)) * this.height
        const d2 = (x - ptr.px) ** 2 + (y - ptr.py) ** 2
        if (d2 < best) {
          best = d2
          snap.active = true
          snap.id = pt.id
          snap.x = x
          snap.y = y
        }
      }
    }
    ;(this.common.uSnapId as { value: number }).value = snap.id

    // The lens centres on the snapped point (which therefore stays put under the cursor
    // ring) or on the pointer.
    const lx = snap.active ? snap.x : ptr.px
    const ly = snap.active ? snap.y : ptr.py
    ;(this.common.uPointer.value as Vector3).set(lx * dpr, (this.height - ly) * dpr, this.lens)

    // Live compass: circle through the cursor about the chapter's centre (elevation only).
    const show = engaged && compass.active && orbitAt(p) < 0.05
    this.live.mesh.visible = show
    if (show && part) {
      const cc = part.drawing.compass
      const dx = (ptr.px - compass.x) / compass.pxPerUnit
      const dy = (compass.y - ptr.py) / compass.pxPerUnit
      const r = Math.hypot(dx, dy)
      const g = this.live.geometry
      const p0 = g.getAttribute('aP0') as InstancedBufferAttribute
      const p1 = g.getAttribute('aP1') as InstancedBufferAttribute
      p0.setXYZ(0, cc[0], cc[1], cc[2])
      p1.setXYZ(0, r, 0, Math.PI * 2)
      p0.setXYZ(1, cc[0], cc[1], cc[2])
      p1.setXYZ(1, cc[0] + dx, cc[1] + dy, cc[2])
      p0.needsUpdate = true
      p1.needsUpdate = true
      this.live.material.uniforms.uAlpha.value = 0.55 * this.lens
    }
  }

  /** One sound tick per construction point the scroll draws (forward only). */
  private countTicks(p: number): void {
    const last = this.lastProgress
    this.lastProgress = p
    if (p <= last) return
    let n = 0
    for (const part of this.parts) {
      for (const t of part.ticks) {
        if (t > p) break
        if (t > last) n++
      }
    }
    if (n > 0) state.construct.ticks += Math.min(n, 4)
  }

  dispose(): void {
    this.parts.forEach((p) => {
      p.geometry.dispose()
      p.material.dispose()
    })
    this.live.geometry.dispose()
    this.live.material.dispose()
    this.fieldGeometry.dispose()
    this.fieldMaterial.dispose()
  }
}

