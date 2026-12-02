import {
  BufferAttribute,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Sphere,
  Vector3,
} from 'three'

/**
 * A parametric portal frame. Vertices carry only their coordinates in "profile space":
 *   position = (s, side, face)
 *     s     perimeter parameter 0..1 (left foot → left jamb → arch → right jamb → right foot)
 *     side  0 = inner opening edge, 1 = outer rectangle edge
 *     face  0 = front plane, 1 = back plane
 *   aMeta = (kind, across)
 *     kind   0 front face, 1 back face, 2 soffit (intrados), 3 outer side
 *     across 0..1 between the strip's two rails, used for anti-aliased hairlines
 * The vertex shader turns these into a morphing arch, so the geometry never changes on the CPU.
 */
const JAMB_SEGMENTS = 4
const ARCH_SEGMENTS = 48

const SURFACES: ReadonlyArray<{ kind: number; a: [number, number]; b: [number, number] }> = [
  { kind: 0, a: [0, 0], b: [1, 0] }, // front face: inner → outer
  { kind: 1, a: [0, 1], b: [1, 1] }, // back face
  { kind: 2, a: [0, 0], b: [0, 1] }, // soffit: front → back along the opening
  { kind: 3, a: [1, 0], b: [1, 1] }, // outer side
]

function perimeterSamples(): number[] {
  const s: number[] = []
  for (let i = 0; i <= JAMB_SEGMENTS; i++) s.push((0.25 * i) / JAMB_SEGMENTS)
  for (let i = 1; i <= ARCH_SEGMENTS; i++) s.push(0.25 + (0.5 * i) / ARCH_SEGMENTS)
  for (let i = 1; i <= JAMB_SEGMENTS; i++) s.push(0.75 + (0.25 * i) / JAMB_SEGMENTS)
  return s
}

export function createPortalGeometry(instanceCount: number): InstancedBufferGeometry {
  const samples = perimeterSamples()
  const rows = samples.length
  const positions: number[] = []
  const meta: number[] = []
  const indices: number[] = []

  for (const surface of SURFACES) {
    const base = positions.length / 3
    for (const s of samples) {
      positions.push(s, surface.a[0], surface.a[1])
      meta.push(surface.kind, 0)
      positions.push(s, surface.b[0], surface.b[1])
      meta.push(surface.kind, 1)
    }
    for (let j = 0; j < rows - 1; j++) {
      const a0 = base + j * 2
      const b0 = a0 + 1
      const a1 = a0 + 2
      const b1 = a0 + 3
      indices.push(a0, b0, a1, b0, b1, a1)
    }
  }

  const geometry = new InstancedBufferGeometry()
  geometry.setIndex(new BufferAttribute(new Uint16Array(indices), 1))
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('aMeta', new Float32BufferAttribute(meta, 2))

  const ids = new Float32Array(instanceCount)
  for (let i = 0; i < instanceCount; i++) ids[i] = i
  geometry.setAttribute('aIndex', new InstancedBufferAttribute(ids, 1))
  geometry.instanceCount = instanceCount

  // Positions are computed in the shader; give three a bound that never culls.
  geometry.boundingSphere = new Sphere(new Vector3(), 1e4)
  return geometry
}
