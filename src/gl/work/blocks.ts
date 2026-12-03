import { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Sphere, Vector3 } from 'three'

/**
 * The kit of parts. Every solid in the Work section is an instance of one unit block,
 * shaped in the vertex shader (block.vert.glsl):
 * - BOX:   size (x, y, z), centred on its position;
 * - WEDGE: an annular sector (a voussoir) about its position, radii rIn → rOut, angles
 *          θ0 → θ1 in the local xy plane, extruded along local z.
 * The local frame is rotated by a quaternion; meshes then apply their own transform.
 */

export type V3 = [number, number, number]
export type Quat = [number, number, number, number]

export const KIND = { box: 0, wedge: 1 } as const

/** Angular subdivisions along a wedge (boxes ignore the extra vertices). */
const U_SEGMENTS = 8

export interface Shape {
  kind: number
  /** box: sx, sy, sz · wedge: rIn, rOut, depth */
  dim: V3
  /** wedge only: θ0 < θ1 (radians) */
  arc: [number, number]
}

export interface Block extends Shape {
  pos: V3
  quat: Quat
  /** Build order / stagger, 0 → 1. */
  order: number
  /** Study-specific group id. */
  group: number
  seed: number
  /** 1 = signal (the floor's one orange element). */
  flag: number
  /** Explode / scatter direction (unit-ish). */
  dir: V3
  /** Alternative pose + shape (the shatter's paving fragment). */
  alt?: { pos: V3; quat: Quat; shape: Shape }
}

// ── Quaternions (x, y, z, w), the same convention as three.js ──

export const Q_ID: Quat = [0, 0, 0, 1]

export function qAxis(axis: V3, angle: number): Quat {
  const s = Math.sin(angle / 2)
  const l = Math.hypot(axis[0], axis[1], axis[2]) || 1
  return [(axis[0] / l) * s, (axis[1] / l) * s, (axis[2] / l) * s, Math.cos(angle / 2)]
}

/** Rotation about +y: local +x → world (cos a, 0, −sin a), like Object3D.rotation.y. */
export function qYaw(a: number): Quat {
  return qAxis([0, 1, 0], a)
}

export function qMul(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a
  const [bx, by, bz, bw] = b
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]
}

export function qRotate(q: Quat, v: V3): V3 {
  const [x, y, z, w] = q
  const [vx, vy, vz] = v
  const tx = 2 * (y * vz - z * vy)
  const ty = 2 * (z * vx - x * vz)
  const tz = 2 * (x * vy - y * vx)
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)]
}

export function add(a: V3, b: V3): V3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

export function norm(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}

/** Deterministic pseudo-random stream (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function box(size: V3): Shape {
  return { kind: KIND.box, dim: size, arc: [0, 0] }
}

export function wedge(rIn: number, rOut: number, depth: number, t0: number, t1: number): Shape {
  return { kind: KIND.wedge, dim: [rIn, rOut, depth], arc: t0 <= t1 ? [t0, t1] : [t1, t0] }
}

export function volumeOf(s: Shape): number {
  if (s.kind === KIND.box) return s.dim[0] * s.dim[1] * s.dim[2]
  const [rIn, rOut, depth] = s.dim
  return 0.5 * (rOut * rOut - rIn * rIn) * Math.abs(s.arc[1] - s.arc[0]) * depth
}

/** Centre of a shape in its own local frame (wedges sit about their arc centre). */
export function centreOf(s: Shape): V3 {
  if (s.kind === KIND.box) return [0, 0, 0]
  const r = (s.dim[0] + s.dim[1]) / 2
  const t = (s.arc[0] + s.arc[1]) / 2
  return [r * Math.cos(t), r * Math.sin(t), 0]
}

/** A block's centre in its parent frame. */
export function worldCentre(b: { pos: V3; quat: Quat } & Shape): V3 {
  return add(b.pos, qRotate(b.quat, centreOf(b)))
}

export function makeBlock(shape: Shape, pos: V3, quat: Quat = Q_ID, extra: Partial<Block> = {}): Block {
  return { ...shape, pos, quat, order: 0, group: 0, seed: 0, flag: 0, dir: [0, 1, 0], ...extra }
}

// ── Geometry ──

/** One unit block: six faces over (u, v, w) ∈ [0, 1]³, face id in aFace (−x +x −y +y −z +z). */
function unitBlock(): { position: Float32Array; face: Float32Array; index: number[] } {
  const pos: number[] = []
  const face: number[] = []
  const index: number[] = []
  // For each face: fixed axis, value, the two varying axes (b1 × b2 = +axis), segments.
  const faces: Array<[number, number, number, number, number, number]> = [
    [0, 0, 1, 2, 1, 1],
    [0, 1, 1, 2, 1, 1],
    [1, 0, 2, 0, 1, U_SEGMENTS],
    [1, 1, 2, 0, 1, U_SEGMENTS],
    [2, 0, 0, 1, U_SEGMENTS, 1],
    [2, 1, 0, 1, U_SEGMENTS, 1],
  ]
  faces.forEach(([axis, value, b1, b2, s1, s2], id) => {
    const base = pos.length / 3
    for (let j = 0; j <= s2; j++) {
      for (let i = 0; i <= s1; i++) {
        const p = [0, 0, 0]
        p[axis] = value
        p[b1] = i / s1
        p[b2] = j / s2
        pos.push(p[0], p[1], p[2])
        face.push(id)
      }
    }
    const row = s1 + 1
    for (let j = 0; j < s2; j++) {
      for (let i = 0; i < s1; i++) {
        const a = base + j * row + i
        const b = a + 1
        const c = a + row + 1
        const d = a + row
        // CCW seen from +axis when value = 1; flipped for the −axis face.
        if (value === 1) index.push(a, b, c, a, c, d)
        else index.push(a, c, b, a, d, c)
      }
    }
  })
  return { position: new Float32Array(pos), face: new Float32Array(face), index }
}

let shared: ReturnType<typeof unitBlock> | null = null

export interface BlockGeometryOptions {
  /** Include the alternative pose attributes (aAlt*). */
  alt?: boolean
}

/** Instanced geometry for a list of blocks. */
export function createBlockGeometry(blocks: Block[], opts: BlockGeometryOptions = {}): InstancedBufferGeometry {
  shared ??= unitBlock()
  const g = new InstancedBufferGeometry()
  g.setAttribute('position', new BufferAttribute(shared.position, 3))
  g.setAttribute('aFace', new BufferAttribute(shared.face, 1))
  g.setIndex(shared.index)

  const n = Math.max(blocks.length, 1)
  const dim = new Float32Array(n * 4)
  const arc = new Float32Array(n * 2)
  const pos = new Float32Array(n * 3)
  const quat = new Float32Array(n * 4)
  const anim = new Float32Array(n * 4)
  const dir = new Float32Array(n * 3)
  blocks.forEach((b, i) => {
    dim.set([b.dim[0], b.dim[1], b.dim[2], b.kind], i * 4)
    arc.set(b.arc, i * 2)
    pos.set(b.pos, i * 3)
    quat.set(b.quat, i * 4)
    anim.set([b.order, b.group, b.seed, b.flag], i * 4)
    dir.set(b.dir, i * 3)
  })
  g.setAttribute('aDim', new InstancedBufferAttribute(dim, 4))
  g.setAttribute('aArc', new InstancedBufferAttribute(arc, 2))
  g.setAttribute('aPos', new InstancedBufferAttribute(pos, 3))
  g.setAttribute('aQuat', new InstancedBufferAttribute(quat, 4))
  g.setAttribute('aAnim', new InstancedBufferAttribute(anim, 4))
  g.setAttribute('aDir', new InstancedBufferAttribute(dir, 3))

  if (opts.alt) {
    const aPos = new Float32Array(n * 3)
    const aQuat = new Float32Array(n * 4)
    const aDim = new Float32Array(n * 4)
    const aArc = new Float32Array(n * 2)
    blocks.forEach((b, i) => {
      const alt = b.alt ?? { pos: b.pos, quat: b.quat, shape: b }
      aPos.set(alt.pos, i * 3)
      aQuat.set(alt.quat, i * 4)
      aDim.set([alt.shape.dim[0], alt.shape.dim[1], alt.shape.dim[2], alt.shape.kind], i * 4)
      aArc.set(alt.shape.arc, i * 2)
    })
    g.setAttribute('aAltPos', new InstancedBufferAttribute(aPos, 3))
    g.setAttribute('aAltQuat', new InstancedBufferAttribute(aQuat, 4))
    g.setAttribute('aAltDim', new InstancedBufferAttribute(aDim, 4))
    g.setAttribute('aAltArc', new InstancedBufferAttribute(aArc, 2))
  }

  g.instanceCount = blocks.length
  // Shapes and motion are computed in the shader: never cull.
  g.boundingSphere = new Sphere(new Vector3(), 1e4)
  return g
}
