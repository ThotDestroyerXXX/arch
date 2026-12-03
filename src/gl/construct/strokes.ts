import { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Sphere, Vector3 } from 'three'

/** Samples along every stroke (arcs and warped lattice lines need the subdivisions). */
export const SAMPLES = 48

export const KIND = { line: 0, arc: 1, quad: 2, marker: 3, radius: 4 } as const
export const MODE = { line: 0, final: 1, aid: 2 } as const

export type V3 = readonly [number, number, number]
type Window = readonly [number, number]

export interface StrokeDef {
  kind: number
  p0: V3
  p1: V3
  p2: V3
  /** Draw window, global progress. */
  t0: number
  t1: number
  /** Fade window + resting alpha; null = never fades. */
  fade: readonly [number, number, number] | null
  width: number
  mode: number
  dash: number
  /** Marker / snap id, −1 otherwise. */
  id: number
  /** Grouped strokes (Index): owner group (−1 = none) and reveal channel 0–3. */
  group?: number
  channel?: number
}

export interface SnapPoint {
  id: number
  p: Vector3
  /** Global progress from which the point exists. */
  t: number
}

export interface StyleOpts {
  width?: number
  mode?: 'line' | 'final' | 'aid'
  dash?: number
  /** Fade to `alpha` over [t0, t1]. */
  fade?: readonly [number, number, number]
}

const ZERO: V3 = [0, 0, 0]

/** Shared id counter so every construction point in the section is unique. */
export const ids = { next: 0 }

/**
 * Drafting instructions → stroke definitions. Times are global progress; every
 * method returns `this` so a construction reads top to bottom like a recipe.
 */
export class Sketch {
  readonly strokes: StrokeDef[] = []
  readonly points: SnapPoint[] = []
  private group = -1
  private channel = 0

  /** Strokes pushed from now on belong to `group`, revealed by `channel` (GROUPED shader). */
  setGroup(group: number, channel = 0): this {
    this.group = group
    this.channel = channel
    return this
  }

  line(a: V3, b: V3, w: Window, o: StyleOpts = {}): this {
    return this.push(KIND.line, a, b, ZERO, w, o)
  }

  /** Arc about `c` from angle a0 to a1 (radians, either direction). */
  arc(c: V3, r: number, a0: number, a1: number, w: Window, o: StyleOpts = {}): this {
    return this.push(KIND.arc, c, [r, a0, a1], ZERO, w, o)
  }

  quad(p0: V3, p1: V3, p2: V3, w: Window, o: StyleOpts = {}): this {
    return this.push(KIND.quad, p0, p1, p2, w, o)
  }

  /** Compass arm: visible only while it sweeps a0 → a1 over the window. */
  radius(c: V3, r: number, a0: number, a1: number, w: Window, o: StyleOpts = {}): this {
    return this.push(KIND.radius, c, [r, a0, a1], ZERO, w, { mode: 'aid', ...o })
  }

  /** Construction point: a small ring that pops in at t, and a cursor snap target. */
  point(p: V3, t: number, size = 4): this {
    const id = ids.next++
    this.strokes.push({
      kind: KIND.marker,
      p0: p,
      p1: ZERO,
      p2: [size, 0, 0],
      t0: t,
      t1: t + 0.006,
      fade: null,
      width: 1,
      mode: MODE.line,
      dash: 0,
      id,
      group: this.group,
      channel: this.channel,
    })
    this.points.push({ id, p: new Vector3(p[0], p[1], p[2]), t })
    return this
  }

  /** The 12 edges of an axis-aligned box, drawn over the window. */
  box(min: V3, max: V3, w: Window, o: StyleOpts = {}): this {
    const [x0, y0, z0] = min
    const [x1, y1, z1] = max
    const c: V3[] = [
      [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
    ]
    const edges = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ]
    const span = w[1] - w[0]
    edges.forEach(([a, b], i) => {
      const t0 = w[0] + (span * 0.6 * i) / edges.length
      this.line(c[a], c[b], [t0, t0 + span * 0.4], o)
    })
    return this
  }

  private push(kind: number, p0: V3, p1: V3, p2: V3, w: Window, o: StyleOpts): this {
    const mode = o.mode === 'final' ? MODE.final : o.mode === 'aid' ? MODE.aid : MODE.line
    this.strokes.push({
      kind,
      p0,
      p1,
      p2,
      t0: w[0],
      t1: w[1],
      fade: o.fade ?? null,
      width: o.width ?? (mode === MODE.final ? 2 : 1),
      mode,
      dash: o.dash ?? 0,
      id: -1,
      group: this.group,
      channel: this.channel,
    })
    return this
  }
}

/** One instanced strip geometry holding every stroke of a drawing (`samples` per stroke:
 *  match the shader's SAMPLES define). */
export function createStrokeGeometry(strokes: StrokeDef[], samples = SAMPLES): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry()

  const n = samples + 1
  const pos = new Float32Array(n * 2 * 3)
  for (let i = 0; i < n; i++) {
    const s = i / samples
    pos.set([s, -1, 0], i * 6)
    pos.set([s, 1, 0], i * 6 + 3)
  }
  const index: number[] = []
  for (let i = 0; i < samples; i++) {
    const a = i * 2
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
  }
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setIndex(index)

  const count = Math.max(strokes.length, 1)
  const kind = new Float32Array(count * 4)
  const p0 = new Float32Array(count * 3)
  const p1 = new Float32Array(count * 3)
  const p2 = new Float32Array(count * 3)
  const time = new Float32Array(count * 4)
  const extra = new Float32Array(count * 2)
  const group = new Float32Array(count * 2)
  strokes.forEach((s, i) => {
    group.set([s.group ?? -1, s.channel ?? 0], i * 2)
    kind.set([s.kind, s.width, s.mode, s.dash], i * 4)
    p0.set(s.p0, i * 3)
    p1.set(s.p1, i * 3)
    p2.set(s.p2, i * 3)
    time.set([s.t0, s.t1, s.fade ? s.fade[0] : 0, s.fade ? s.fade[1] : 0], i * 4)
    extra.set([s.fade ? s.fade[2] : 1, s.id], i * 2)
  })
  g.setAttribute('aKind', new InstancedBufferAttribute(kind, 4))
  g.setAttribute('aP0', new InstancedBufferAttribute(p0, 3))
  g.setAttribute('aP1', new InstancedBufferAttribute(p1, 3))
  g.setAttribute('aP2', new InstancedBufferAttribute(p2, 3))
  g.setAttribute('aTime', new InstancedBufferAttribute(time, 4))
  g.setAttribute('aExtra', new InstancedBufferAttribute(extra, 2))
  g.setAttribute('aGroup', new InstancedBufferAttribute(group, 2))
  g.instanceCount = strokes.length
  // Positions are computed in the shader; never cull.
  g.boundingSphere = new Sphere(new Vector3(), 1e4)
  return g
}
