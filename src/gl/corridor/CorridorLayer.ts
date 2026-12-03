import { Color, DoubleSide, Mesh, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3 } from 'three'
import type { InstancedBufferGeometry } from 'three'
import { state } from '../../state'
import { CORRIDOR, archDefines, flyDistance, morphOf, nearestPortalAhead } from '../archProfiles'
import { ELEVATION_FOV, elevationFrame } from '../elevation'
import type { ElevationFrame } from '../elevation'
import { PALETTE, groundUniform } from '../palette'
import { createPortalGeometry } from '../portalGeometry'
import type { Layer } from '../Stage'
import portalVert from '../shaders/portal.vert.glsl?raw'
import concrete from '../shaders/concrete.glsl?raw'
import portalFrag from '../shaders/portal.frag.glsl?raw'
import floorVert from '../shaders/floor.vert.glsl?raw'
import floorFrag from '../shaders/floor.frag.glsl?raw'

const DRIFT_SPEED = 0.55 // world units / s
const MORPH_SPEED = 0.26 // typologies / s
const BASE_FOV_LANDSCAPE = 50
const BASE_FOV_PORTRAIT = 64

/** The hero's Arch Morph Tunnel: instanced portals + drafting floor. */
export class CorridorLayer implements Layer {
  readonly scene = new Scene()
  readonly camera: PerspectiveCamera
  readonly count: number

  private readonly coarse: boolean
  private readonly fogDensity: number
  private readonly portalGeometry: InstancedBufferGeometry
  private readonly floorGeometry: PlaneGeometry
  private readonly portalMaterial: ShaderMaterial
  private readonly floorMaterial: ShaderMaterial
  private baseFov = BASE_FOV_LANDSCAPE
  private lensShift = 0.12
  private appliedShift = -1
  private width = 1
  private height = 1
  private readonly frame: ElevationFrame = { x: 0, y: 0, distance: 1, halfHeight: 1 }

  constructor(coarse: boolean) {
    this.coarse = coarse
    this.count = coarse ? 16 : 24
    this.fogDensity = coarse ? 0.056 : 0.045
    state.hud.count = this.count

    this.camera = new PerspectiveCamera(BASE_FOV_LANDSCAPE, 1, 0.05, 140)
    this.camera.position.set(0, CORRIDOR.eyeY, 0)

    const defines = { BEND_K: CORRIDOR.bendK.toFixed(5), BEND_KY: CORRIDOR.bendKY.toFixed(5), ...archDefines() }

    const shared = {
      uGround: groundUniform,
      uBone: { value: new Color(PALETTE.bone) },
      uInk: { value: new Color(PALETTE.ink) },
      uConcreteDark: { value: new Color(PALETTE.concreteDark) },
      uTravel: { value: 0 },
      uSpacing: { value: CORRIDOR.spacing },
      uLeadZ: { value: CORRIDOR.leadZ },
      uDepth: { value: CORRIDOR.frameDepth },
      uBend: { value: new Vector2() },
      uFogDensity: { value: this.fogDensity },
      uDark: { value: 0 },
      uLineWidth: { value: 1 },
    }

    this.portalGeometry = createPortalGeometry(this.count)
    this.portalMaterial = new ShaderMaterial({
      vertexShader: portalVert,
      fragmentShader: concrete + portalFrag,
      defines,
      side: DoubleSide,
      uniforms: {
        ...shared,
        uCount: { value: this.count },
        uOffset: { value: CORRIDOR.offset },
        uZFront: { value: CORRIDOR.zFront },
        uMorphBase: { value: 0 },
        uMorphStep: { value: CORRIDOR.morphStep },
        uTwist: { value: 0 },
        uAxisY: { value: CORRIDOR.axisY },
        uExtrude: { value: 1 },
        uSpread: { value: 1 },
        uDraw: { value: 1 },
        uFill: { value: 1 },
        uOuter: { value: new Vector2(CORRIDOR.outerHalfWidth, CORRIDOR.outerHeight) },
        uHighlightEvery: { value: CORRIDOR.highlightEvery },
        uHighlightPhase: { value: CORRIDOR.highlightPhase },
        uConcrete: { value: new Color(PALETTE.concrete) },
        uSignal: { value: new Color(PALETTE.signal) },
        uLightDir: { value: new Vector3(-0.45, 0.72, 0.55).normalize() },
        uFlatten: { value: 0 },
        uFlatZ: { value: -10 },
        uAlpha: { value: 1 },
      },
    })
    const portals = new Mesh(this.portalGeometry, this.portalMaterial)
    portals.frustumCulled = false
    this.scene.add(portals)

    this.floorGeometry = new PlaneGeometry(90, 90, 1, 72)
    this.floorGeometry.rotateX(-Math.PI / 2)
    this.floorGeometry.translate(0, 0, -40)
    this.floorMaterial = new ShaderMaterial({
      vertexShader: floorVert,
      fragmentShader: floorFrag,
      defines,
      uniforms: {
        ...shared,
        uOpacity: { value: 1 },
        uShadow: { value: 1 },
      },
    })
    const floor = new Mesh(this.floorGeometry, this.floorMaterial)
    floor.frustumCulled = false
    floor.renderOrder = -1
    this.scene.add(floor)
  }

  setPixelRatio(dpr: number): void {
    // Shared object between both materials.
    this.portalMaterial.uniforms.uLineWidth.value = dpr
  }

  resize(width: number, height: number): void {
    const aspect = width / height
    this.width = width
    this.height = height
    this.baseFov = aspect < 1 ? BASE_FOV_PORTRAIT : BASE_FOV_LANDSCAPE
    this.lensShift = aspect < 1 ? 0.06 : 0.12
    this.camera.aspect = aspect
    elevationFrame(aspect, this.frame)
    this.appliedShift = -1
    this.applyLens(this.lensShift)
  }

  /** Shift lens: vanishing point sits above centre while verticals stay vertical. */
  private applyLens(shift: number): void {
    if (Math.abs(shift - this.appliedShift) < 1e-4) return
    this.appliedShift = shift
    this.camera.setViewOffset(this.width, this.height, 0, this.height * shift, this.width, this.height)
    this.camera.updateProjectionMatrix()
  }

  /** Advance the simulation by dt and push everything into uniforms. */
  update(dt: number): boolean {
    const { intro, fly, scroll, pointer, bend } = state

    // Idle drift stops the instant the fly-through takes over, so its end stays aligned
    // with the orange portal computed while at rest.
    const atRest = fly.approach === 0 && fly.pass === 0
    if (atRest) state.idleTravel += dt * DRIFT_SPEED * intro.spread
    state.morphBase += dt * MORPH_SPEED * fly.morphRate * intro.spread

    // Pointer bend (fine pointers) or slow sway (touch).
    let tx = 0
    let ty = 0
    if (this.coarse) {
      tx = Math.sin(state.time * 0.23) * 0.4
      ty = Math.sin(state.time * 0.17 + 1.3) * 0.18
    } else if (pointer.active) {
      tx = pointer.x
      ty = pointer.y * 0.6
    }
    const k = dt > 0 ? 1 - Math.exp(-dt * 2.6) : 0
    bend.x += (tx - bend.x) * k
    bend.y += (ty - bend.y) * k

    if (atRest) scroll.distance = flyDistance(state.idleTravel)
    const travel =
      state.idleTravel + fly.approach * (scroll.distance - CORRIDOR.flyPass) + fly.pass * CORRIDOR.flyPass

    const pu = this.portalMaterial.uniforms
    pu.uTravel.value = travel
    pu.uMorphBase.value = state.morphBase
    ;(pu.uBend.value as Vector2).set(bend.x, bend.y)
    pu.uTwist.value = fly.twist
    pu.uDraw.value = intro.draw
    pu.uFill.value = intro.fill
    pu.uExtrude.value = intro.extrude
    pu.uSpread.value = intro.spread

    // Lights out, then the release: everything collapses onto the elevation plane while the
    // camera eases into the construction camera's pose, so the outlines land where the
    // drawings start. Fog clears as the corridor flattens.
    const { construct } = state
    const flat = construct.flatten
    const e = flat * flat * (3 - 2 * flat)
    pu.uDark.value = state.dark
    pu.uFlatten.value = flat
    pu.uAlpha.value = 1 - construct.handoff
    pu.uFogDensity.value = this.fogDensity * (1 - 0.35 * state.dark) * (1 - e)

    const fu = this.floorMaterial.uniforms
    fu.uTravel.value = travel
    fu.uOpacity.value = intro.fill * fly.floor
    // Contact shadows only once portals sit in their slots.
    fu.uShadow.value = intro.spread * intro.spread

    const cam = this.camera
    const f = this.frame
    cam.position.set(
      bend.x * 0.2 * (1 - e) + f.x * e,
      CORRIDOR.eyeY + bend.y * 0.12 + (f.y - CORRIDOR.eyeY - bend.y * 0.12) * e,
      intro.dolly,
    )
    pu.uFlatZ.value = cam.position.z - f.distance
    this.applyLens(this.lensShift * (1 - e))
    const fov = this.baseFov + fly.fovBoost + (ELEVATION_FOV - this.baseFov - fly.fovBoost) * e
    if (Math.abs(cam.fov - fov) > 1e-3) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }

    // HUD readouts
    const n = nearestPortalAhead(travel)
    const m = morphOf(state.morphBase + n * CORRIDOR.morphStep)
    const hud = state.hud
    hud.type = m.f < 0.5 ? m.t0 : m.t1
    hud.morph = m.t0 + m.f
    hud.depth = travel
    hud.portal = (((n % this.count) + this.count) % this.count) + 1
    hud.vfov = cam.fov
    hud.hfov = (2 * Math.atan(Math.tan((cam.fov * Math.PI) / 360) * cam.aspect) * 180) / Math.PI
    // Fully handed off to the construction drawings: stop drawing the corridor.
    return construct.handoff < 1
  }

  dispose(): void {
    this.portalGeometry.dispose()
    this.floorGeometry.dispose()
    this.portalMaterial.dispose()
    this.floorMaterial.dispose()
  }
}
