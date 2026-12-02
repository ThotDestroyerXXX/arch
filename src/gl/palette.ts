import { Color } from 'three'

/** sRGB hex; three converts to linear when these become uniforms. */
export const PALETTE = {
  bone: '#e8e4dc',
  concrete: '#c9c4ba',
  concreteDark: '#a39e95',
  ink: '#111111',
  /** Ground of the dark construction section — a touch deeper than ink. */
  night: '#0e0e0d',
  signal: '#ff4d00',
} as const

/**
 * The colour behind everything (clear colour, fog target). Owned by Stage, shared by
 * reference into every layer's uniforms so it updates once per frame for all of them.
 */
export const groundUniform = { value: new Color(PALETTE.bone) }
