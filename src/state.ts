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

  /** Section 3, "Work": the descent down the shaft, four studies, one per floor. */
  work: {
    /** The section is anywhere near the viewport. */
    active: false,
    /** Main pinned timeline progress, 0 → 1 (src/work/schedule.ts). */
    progress: 0,
    /** CSS px the section has scrolled past the end of its pin (the plan scrolls with it). */
    scrollOut: 0,
    /** Poster capture: 0–3 = that floor's finished study, 4 = the plan. −1 = normal. */
    solo: -1,
    /** Camera height above the ground plane (m); negative underground. Written by the layer. */
    level: 0,
    /** Fall-speed intensity 0 → 1 (streaks, sound). Written by the layer. */
    speed: 0,
    /** Current study's screen rect (CSS px), projected by the layer each frame. */
    hit: { x: 0, y: 0, w: 0, h: 0, valid: false },
    /** Plan-sheet panel corners (CSS px) for the ST-0N labels at the end. */
    plan: [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ],
    /** Per-floor pointer mechanics (smoothed in src/work/pointer.ts). */
    pointer: {
      /** X-ray lens strength 0 → 1 (floors 01, 04); centred on state.pointer. */
      lens: 0,
      /** Lens radius, CSS px. */
      radius: 130,
      /** Hover-explode 0 → 1 (floor 02). */
      explode: 0,
      /** Drag-spin angle, radians (floors 03, 04). */
      spin: 0,
    },
    /** Fullscreen study overlay. */
    overlay: {
      open: false,
      /** Study index 0–3, −1 when closed. */
      study: -1,
      /** Blend floor camera → orbit camera, 0 → 1. */
      t: 0,
      /** 0 orbit · 1 plan · 2 section · 3 elevation. */
      view: 0,
      yaw: 0,
      pitch: 0.32,
      zoom: 1,
      /** Pointer over the model (the cursor reads "Drag" there, not over the panel). */
      hover: false,
    },
    /** Cursor label override ('' = default readout). */
    cursor: '',
  },

  /** Section 4, "Index": 24 arch types on one sheet (src/index). */
  index: {
    /** The WebGL layer exists (Work's plan then stays put and hands off to it). */
    live: false,
    /** The section is anywhere near the viewport. */
    active: false,
    /** Release: Work's plan sheet cross-fades into the Index sheet, 0 → 1. */
    handoff: 0,
    /** Main pinned timeline progress, 0 → 1 (src/index/schedule.ts). */
    progress: 0,
    /** CSS px the section has scrolled past the end of its pin (the sheet scrolls with it). */
    scrollOut: 0,
    /** Poster capture: 0 plan · 1 axo · 2 elevation · 3 sprite (contact sheet). −1 = normal. */
    solo: -1,
    /** The catalogue hold: controls enabled, the user drives the sheet. */
    hold: false,
    /** Catalogue state (src/index/catalogue.ts); tweened values are read by the layer. */
    cat: {
      /** Requested view: 0 plan · 1 axo · 2 elevation. */
      view: 1,
      /** View blends (tweened): plan and elevation weights; axo is the rest. */
      plan: 0,
      elev: 0,
      /** Same scale: 0 fit (one module each) → 1 true relative size. */
      scale: 0,
      /** Slot of each type in the current order (−1 = filtered out). */
      slot: Array.from({ length: 24 }, (_, i) => i),
      /** Slot each type is flying from during a reshuffle. */
      from: Array.from({ length: 24 }, (_, i) => i),
      /** Reshuffle progress per type, 0 → 1 (1 = settled at its slot). */
      fly: Array.from({ length: 24 }, () => 1),
      /** Sink per type, 0 → 1 (filtered out: below the ground). */
      sink: Array.from({ length: 24 }, () => 0),
      /** Number of visible types. */
      count: 24,
      sort: 'family' as string,
    },
    /** Hovered / focused / selected type (−1 none) and the smoothed emphasis per type. */
    hover: -1,
    select: -1,
    /** Solid 0 → 1 per type (hairline outline when another arch is active). */
    solid: Array.from({ length: 24 }, () => 1),
    /** Construction overlay draw per type, 0 → 1. */
    construct: Array.from({ length: 24 }, () => 0),
    /** Neighbour morph: type a leans toward type b by t (0 → 0.5). */
    morph: { a: -1, b: -1, t: 0 },
    /** Cell screen rects (CSS px), projected by the layer each frame. */
    cells: Array.from({ length: 24 }, () => ({ x: 0, y: 0, w: 0, h: 0, lx: 0, ly: 0, valid: false })),
    /** HUD readouts written by the layer. */
    read: { view: 'Plan', scale: 0, tilt: 90 },
    /** Active arch's compass centre on screen (CSS px) for the cursor's R/θ. */
    compass: { active: false, x: 0, y: 0, pxPerUnit: 1, unit: 1 },
    /** Cursor label override ('' = default readout). */
    cursor: '',
    /** Arch sheet dialog (shared study dialog). */
    overlay: {
      open: false,
      /** Type index, −1 when closed. */
      arch: -1,
      t: 0,
      /** 0 orbit · 1 plan · 2 section · 3 elevation · 4 construction. */
      view: 0,
      yaw: 0,
      pitch: 0.32,
      zoom: 1,
      hover: false,
    },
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
