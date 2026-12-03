import { Vector3 } from 'three'
import type { OrthographicCamera } from 'three'

/** Usable part of the screen for a drawing, as fractions of the viewport. */
export interface Margins {
  l: number
  r: number
  t: number
  b: number
}

export interface Box {
  x0: number
  x1: number
  y0: number
  y1: number
  z0: number
  z1: number
}

export interface Fit {
  target: Vector3
  halfH: number
}

/**
 * Orthographic drawing camera (plan → axonometric → elevation), shared by the Index and
 * About layers: a basis from yaw and pitch, a fit of a world box into the screen margins,
 * and the placement of the camera itself.
 */
export class OrthoRig {
  readonly right = new Vector3()
  readonly up = new Vector3()
  readonly fwd = new Vector3()
  width = 1
  height = 1
  private readonly corner = new Vector3()
  private readonly look = new Vector3()

  basis(yaw: number, pitch: number): void {
    const cp = Math.cos(pitch)
    const sp = Math.sin(pitch)
    const cy = Math.cos(yaw)
    const sy = Math.sin(yaw)
    this.right.set(cy, 0, -sy)
    this.up.set(-sp * sy, cp, -sp * cy)
    this.fwd.set(-cp * sy, -sp, -cp * cy)
  }

  /**
   * Fit a world box at the current basis inside the usable part of the screen. Writes the
   * target (on the box's mid depth) and the half height.
   */
  fit(box: Box, m: Margins, out: Fit, pad = 1.04): Fit {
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

  place(cam: OrthographicCamera, target: Vector3, halfH: number, depth: number, shiftY: number): void {
    const aspect = this.width / this.height
    const dist = depth + 20
    cam.position.copy(target).addScaledVector(this.fwd, -dist)
    cam.up.copy(this.up)
    cam.lookAt(this.look.copy(target))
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
}
