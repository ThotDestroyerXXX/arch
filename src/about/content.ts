/**
 * The colophon, one card per storey of Section A–A. The static HTML in index.html must
 * match this file (scripts/validate-about.mjs checks it), and the counts must match the
 * builders they describe: the layer publishes those at runtime (state.about.counts) and
 * the validation compares them.
 *
 * Sources:
 * - Durand: J.-N.-L. Durand, Recueil et parallèle des édifices de tout genre, anciens et
 *   modernes, Paris, issued in parts 1799–1801 (title page An IX, 1801); every building
 *   drawn at one common scale. Royal Academy of Arts library record; CCA library record.
 * - Hooke: the arch principle was printed as a Latin anagram in A Description of
 *   Helioscopes (1676) and solved in his Posthumous Works (1705): "Ut pendet continuum
 *   flexile, sic stabit contiguum rigidum inversum".
 * - Counts: src/gl/archProfiles.ts (portals, signal every 10th), src/gl/construct/chapters.ts
 *   (strokes, construction points), src/gl/work/studies.ts (blocks, load at 24 kN/m³),
 *   src/gl/index/profiles.ts (18 stones per type).
 */
import { STOREYS, storeyLevel } from './layout'

export interface Card {
  id: string
  code: string
  name: string
  /** The section of the site this storey is. */
  section: string
  level: string
  href: string
  go: string
  rule: string
  data: Array<readonly [string, string]>
  ref?: string
}

export const CARDS: Card[] = [
  {
    id: 'about-l01',
    code: 'L01',
    name: STOREYS[0].name,
    section: 'Hero',
    level: storeyLevel(0),
    href: '#top',
    go: 'Back to the corridor',
    rule: 'One corridor of portals, morphing Roman → Gothic → Parabolic → Brutalist as you fly. Every profile is computed per vertex.',
    data: [
      ['Portals', '24 (16 on touch)'],
      ['Profiles', '4'],
      ['Signal', '1 portal in 10'],
    ],
  },
  {
    id: 'about-l02',
    code: 'L02',
    name: STOREYS[1].name,
    section: 'How to draw an arch',
    level: storeyLevel(1),
    href: '#construction',
    go: 'Go to the drawing office',
    rule: 'Every arch is drawn before it is built: compass, straightedge and set-out, stroke by stroke, bone on a dark board.',
    data: [
      ['Constructions', '4'],
      ['Strokes', '342'],
      ['Construction points', '34'],
    ],
  },
  {
    id: 'about-l03',
    code: 'L03',
    name: STOREYS[2].name,
    section: 'Work',
    level: storeyLevel(2),
    href: '#work',
    go: 'Go to the studies',
    rule: 'Four speculative studies, one per floor, each built from one kit of blocks and weighed at 24 kN/m³.',
    data: [
      ['Studies', '4'],
      ['Blocks', '1 273'],
      ['Load at the plan', '12 000 kN'],
    ],
    ref: 'Robert Hooke, 1676: “As hangs the flexible line, so but inverted will stand the rigid arch.” ST-03’s net is hung, then inverted.',
  },
  {
    id: 'about-l04',
    code: 'L04',
    name: STOREYS[3].name,
    section: 'Index',
    level: storeyLevel(3),
    href: '#index',
    go: 'Go to the index',
    rule: 'Twenty-four arch types drawn as one kit of 18 stones each, at one scale, on one sheet.',
    data: [
      ['Types', '24'],
      ['Stones', '432'],
      ['Draw calls', '1'],
    ],
    ref: 'J.-N.-L. Durand, Recueil et parallèle des édifices de tout genre, anciens et modernes, Paris, 1799–1801: every building at one scale.',
  },
  {
    id: 'about-l05',
    code: 'L05',
    name: STOREYS[4].name,
    section: 'About',
    level: storeyLevel(4),
    href: '#top',
    go: 'Enter again',
    rule: 'What everything above stands on.',
    data: [],
  },
]

/** The foundations: the rules ARCH was made by. */
export const APPROACH = [
  'Procedural only: no photographs; every image is computed.',
  'Real geometry: every arch is set out from its rule.',
  'One orange element in view.',
  'Scroll is the clock: every sequence scrubs back.',
  'Static first: every section reads without WebGL, motion or JavaScript.',
]

/** Validation: the count is checked against the validation run itself. */
export const CHECKS = 307

export const CREDIT = { role: 'Design & code', name: 'Ade Chandra', study: 'ARCH / Study 01 — 2026' }
