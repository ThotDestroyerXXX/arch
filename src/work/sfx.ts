import type { Sfx } from './schedule'

/**
 * One-shot construction sounds. The WebGL layer emits a sound as the scroll crosses its
 * marker; the sound module listens only while sound is on, so nothing queues up.
 */
type Listener = (kind: Sfx) => void

let listener: Listener | null = null

export function onSfx(fn: Listener | null): void {
  listener = fn
}

export function emitSfx(kind: Sfx): void {
  listener?.(kind)
}
