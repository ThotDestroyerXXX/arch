/**
 * One plain mutable object that GSAP tweens and the render loop reads.
 * Nothing here allocates per frame.
 */
export const state = {
  time: 0,
  /** Corridor distance covered by the idle drift (world units). */
  idleTravel: 0,
  /** Continuous morph phase; one unit = one arch typology. */
  morphBase: 0,

  /** x, y: −1 → 1 (y up). px, py: CSS pixels from the top-left. */
  pointer: { x: 0, y: 0, px: -1e4, py: -1e4, active: false },
  bend: { x: 0, y: 0 },

  /** Intro uniforms, 0 → 1 unless noted. */
  intro: {
    draw: 1,
    fill: 1,
    extrude: 1,
    spread: 1,
    /** Camera z offset (world units). */
    dolly: 0,
  },

  /** Pinned fly-through, driven by ScrollTrigger scrub. */
  fly: {
    /** Eased approach until the orange portal frames the screen. */
    approach: 0,
    /** Final glide through the orange portal (fixed distance). */
    pass: 0,
    fovBoost: 0,
    twist: 0,
    morphRate: 1,
    floor: 1,
  },

  /** Lights out at the end of the fly-through: concrete dissolves, hairlines go bone on ink. */
  dark: 0,

  /** Section 2, "How to draw an arch". */
  construct: {
    /** The section is anywhere near the viewport (release has begun). */
    active: false,
    /** Release: corridor portals collapse onto one elevation plane, 0 → 1. */
    flatten: 0,
    /** Cross-fade corridor → construction layer, 0 → 1. */
    handoff: 0,
    /** Main pinned timeline progress, 0 → 1. */
    progress: 0,
    /** Lights back on at the end: ground → bone, lines → ink. */
    invert: 0,
    /** Current chapter's compass centre on screen (CSS px), for the cursor's R/θ. */
    compass: { active: false, x: 0, y: 0, pxPerUnit: 1 },
    /** Construction point the cursor is snapped to (CSS px). */
    snap: { active: false, id: -1, x: 0, y: 0 },
    /** Increments once per construction point drawn (sound ticks). */
    ticks: 0,
    /** CSS px the section has scrolled past the end of its pin (the drawing scrolls with it). */
    scrollOut: 0,
    /** Poster capture: draw only this chapter (index), calm field. −1 = normal. */
    solo: -1,
  },

  scroll: {
    /** Corridor distance the fly-through covers; recomputed while at rest. */
    distance: 24,
    velocity: 0,
  },

  /** Readouts written by the corridor, read by the HUD and sound. */
  hud: {
    type: 0,
    morph: 0,
    depth: 0,
    portal: 1,
    count: 24,
    hfov: 70,
    vfov: 50,
  },
}

export type State = typeof state
