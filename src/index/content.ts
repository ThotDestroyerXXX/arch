/**
 * Index: 24 arch types, four families of six, as printed on the page and in the arch
 * dialog. Drawn at a common span (1 module) in the catalogue; `span` sets the true
 * relative size for the same-scale view.
 *
 * Provenance (checked Dec 2026):
 * - Types, rules and periods: Designing Buildings Wiki, "Types of arch"
 *   (designingbuildings.co.uk/wiki/Types_of_arch); Catholic Encyclopedia, "Arch"
 *   (newadvent.org/cathen/01688a.htm); Wikipedia "Triangular arch"; Exploring Building
 *   History, "The shouldered corbelled arch or Caernarfon lintel".
 * - Pont du Gard river arch 24.5 m: UNESCO / Structurae (24.40–24.52 m).
 * - Anji Bridge clear span 37.0 m, rise 7.2 m, c. 605: ASCE landmark page, Wikipedia.
 * - Taq Kasra, catenary vault spanning c. 25 m (24.4–26 m), 37 m high, 6th c.: Wikipedia;
 *   Fernández-Ruiz et al. 2017. Drawn springing from the floor: rise ≈ 36 ÷ 25.
 * - Gateway Arch, weighted catenary, 192 m wide at the base and as tall, 1965: US National
 *   Park Service (the width is overall, between the legs' outer faces).
 * - London Bridge (Rennie, 1831), five semi-elliptical arches, centre span 46 m: Britannica.
 * - Garabit Viaduct, parabolic arch, 165 m span, 52 m rise (0.32), closed 1884: Structurae.
 * - Great Mosque of Córdoba, horseshoe arcades from 785, polylobed arches under al-Hakam II
 *   (961–976): Smarthistory, Wikipedia.
 * - Kimbell Art Museum cycloid vaults, 20 ft (6.1 m) wide, 1972: SAH Archipedia. A cycloid's
 *   rise ÷ span is 1/π whatever its size.
 * - ST-01/02/04 spans and rises: this site's Work section (index.html, #st-01…#st-04).
 * Spans marked `typical` are an order of size for the type, not a measured example;
 * `study` spans are this site's own speculative studies (Work).
 */

export type Family = 'round' | 'pointed' | 'curved' | 'flat'

export const FAMILIES: Array<{ id: Family; name: string }> = [
  { id: 'round', name: 'Round' },
  { id: 'pointed', name: 'Pointed' },
  { id: 'curved', name: 'Curved' },
  { id: 'flat', name: 'Flat' },
]

export interface ArchType {
  id: string
  code: string
  name: string
  family: Family
  /** How it is set out: '1 centre', '4 centres', 'focus', 'chain'… */
  setOut: string
  /** Compass centres needed (curves and flats without one: 0). Sort key. */
  centres: number
  /** Rise ÷ span as drawn. */
  rise: number
  era: string
  /** Approximate start year of the era (sort key; negative = BC). */
  year: number
  rule: string
  example: string
  /** Clear span, metres: of the example ('example'), of this site's study ('study'), or an
   *  order of size for the type when the example is a category ('typical'). */
  span: number
  spanKind: 'example' | 'typical' | 'study'
  /** The Work study built on this rule. */
  study?: string
}

const T = (a: Omit<ArchType, 'id' | 'code'>, n: number): ArchType => ({
  id: `a-${String(n).padStart(2, '0')}`,
  code: `A-${String(n).padStart(2, '0')}`,
  ...a,
})

export const ARCHES: ArchType[] = [
  // ── Round ──
  T({ name: 'Semicircular', family: 'round', setOut: '1 centre', centres: 1, rise: 0.5, era: 'Roman', year: -200, rule: 'One centre on the springing line; the radius is half the span.', example: 'Pont du Gard, river arch', span: 24.5, spanKind: 'example', study: 'ST-01' }, 1),
  T({ name: 'Segmental', family: 'round', setOut: '1 centre', centres: 1, rise: 0.2, era: 'Roman', year: -150, rule: 'One centre below the springing line; less than a half circle.', example: 'Anji Bridge, Zhaozhou, c. 605', span: 37, spanKind: 'example' }, 2),
  T({ name: 'Stilted', family: 'round', setOut: '1 centre', centres: 1, rise: 0.75, era: 'Byzantine', year: 500, rule: 'A half circle lifted on vertical legs above the imposts.', example: 'Byzantine arcades', span: 3, spanKind: 'typical' }, 3),
  T({ name: 'Horseshoe', family: 'round', setOut: '1 centre', centres: 1, rise: 0.74, era: 'Visigothic, 7th c.', year: 650, rule: 'One centre above the springing line; the arc runs past the half circle.', example: 'Great Mosque of Córdoba, from 785', span: 3, spanKind: 'typical' }, 4),
  T({ name: 'Three-centred', family: 'round', setOut: '3 centres', centres: 3, rise: 0.33, era: 'Late Gothic', year: 1400, rule: 'Two tight arcs at the springings, one wide arc across the crown.', example: 'Late Gothic doorways', span: 4, spanKind: 'typical' }, 5),
  T({ name: 'Multifoil', family: 'round', setOut: '6 centres', centres: 6, rise: 0.55, era: 'Córdoba, 10th c.', year: 961, rule: 'Five lobes struck inside a round arch; they meet at cusps.', example: 'Great Mosque of Córdoba, 961–976', span: 2.5, spanKind: 'typical' }, 6),
  // ── Pointed ──
  T({ name: 'Equilateral', family: 'pointed', setOut: '2 centres', centres: 2, rise: 0.87, era: 'Gothic, 12th c.', year: 1140, rule: 'Two centres on the springing points; the radius equals the span.', example: 'ST-02 Nave, this site', span: 6, spanKind: 'study', study: 'ST-02' }, 7),
  T({ name: 'Lancet', family: 'pointed', setOut: '2 centres', centres: 2, rise: 1.12, era: 'Early English, c. 1180', year: 1180, rule: 'Two centres outside the span; the radius is longer than the span.', example: 'Lancet windows', span: 1, spanKind: 'typical' }, 8),
  T({ name: 'Drop', family: 'pointed', setOut: '2 centres', centres: 2, rise: 0.67, era: 'Gothic, 14th c.', year: 1300, rule: 'Two centres inside the span; the radius is shorter than the span.', example: 'Gothic arcades', span: 3, spanKind: 'typical' }, 9),
  T({ name: 'Tudor', family: 'pointed', setOut: '4 centres', centres: 4, rise: 0.3, era: 'Tudor, 1485–1603', year: 1485, rule: 'Two tight arcs at the springings, two flat arcs meeting at a point.', example: 'Tudor doorways', span: 1.5, spanKind: 'typical' }, 10),
  T({ name: 'Ogee', family: 'pointed', setOut: '4 centres', centres: 4, rise: 0.8, era: 'Decorated, c. 1300', year: 1290, rule: 'Convex at the springings, reversed to concave, meeting at a point.', example: 'Decorated windows and tombs', span: 1.2, spanKind: 'typical' }, 11),
  T({ name: 'Trefoil', family: 'pointed', setOut: '4 centres', centres: 4, rise: 0.87, era: 'Gothic, 13th c.', year: 1220, rule: 'Two cusps inside a pointed arch: two side lobes and a pointed head.', example: 'Gothic tracery', span: 1, spanKind: 'typical' }, 12),
  // ── Curved ──
  T({ name: 'Parabolic', family: 'curved', setOut: 'focus', centres: 0, rise: 0.32, era: 'Industrial, 1884', year: 1884, rule: 'A parabola: the line of thrust for a load spread evenly across the span.', example: 'Garabit Viaduct, Eiffel, 1884', span: 165, spanKind: 'example', study: 'ST-03' }, 13),
  T({ name: 'Catenary', family: 'curved', setOut: 'chain', centres: 0, rise: 1.4, era: 'Sasanian, 6th c.', year: 540, rule: 'A hanging chain, inverted: the line of thrust for its own weight.', example: 'Taq Kasra, Ctesiphon', span: 25, spanKind: 'example' }, 14),
  T({ name: 'Weighted catenary', family: 'curved', setOut: 'weighted chain', centres: 0, rise: 1, era: 'Modern, 1965', year: 1963, rule: 'A catenary corrected for a section that thins toward the crown.', example: 'Gateway Arch, St. Louis, 1965', span: 192, spanKind: 'example' }, 15),
  T({ name: 'Elliptical', family: 'curved', setOut: '2 foci', centres: 0, rise: 0.24, era: 'Georgian, 1831', year: 1825, rule: 'Half an ellipse with its major axis on the springing line.', example: 'London Bridge, Rennie, 1831', span: 46, spanKind: 'example' }, 16),
  T({ name: 'Cycloid', family: 'curved', setOut: 'rolling circle', centres: 0, rise: 0.32, era: 'Modern, 1972', year: 1972, rule: 'Traced by a point on a circle rolling along the springing line.', example: 'Kimbell Art Museum, Kahn, 1972', span: 6.1, spanKind: 'example' }, 17),
  T({ name: 'Rampant', family: 'curved', setOut: '2 centres', centres: 2, rise: 0.68, era: 'Gothic', year: 1200, rule: 'Springings at different heights; two arcs of different radii.', example: 'Stairs and flying buttresses', span: 3, spanKind: 'typical' }, 18),
  // ── Flat ──
  T({ name: 'Lintel', family: 'flat', setOut: 'no centre', centres: 0, rise: 0, era: 'Neolithic to Brutalism', year: -3000, rule: 'One beam across two posts: no thrust, only bending.', example: 'ST-04 Gate, this site', span: 2.7, spanKind: 'study', study: 'ST-04' }, 19),
  T({ name: 'Flat', family: 'flat', setOut: '1 centre', centres: 1, rise: 0, era: 'Georgian, 18th c.', year: 1714, rule: 'Voussoirs cut radial to a centre below; the soffit stays straight.', example: 'Georgian brick openings', span: 1.2, spanKind: 'typical' }, 20),
  T({ name: 'Corbel', family: 'flat', setOut: 'no centre', centres: 0, rise: 0.9, era: 'Mycenaean and Maya', year: -1300, rule: 'Each course oversails the one below until they meet: no voussoirs.', example: 'Labná, Yucatán', span: 3, spanKind: 'typical' }, 21),
  T({ name: 'Shouldered', family: 'flat', setOut: 'no centre', centres: 0, rise: 0.22, era: '13th c.', year: 1250, rule: 'A lintel raised on two corbels that project into the opening.', example: 'Caernarfon Castle, from 1283', span: 1, spanKind: 'typical' }, 22),
  T({ name: 'Triangular', family: 'flat', setOut: 'no centre', centres: 0, rise: 0.5, era: 'Anglo-Saxon', year: 900, rule: 'Two straight slabs leaning together, mitred at the apex.', example: 'Anglo-Saxon churches', span: 1, spanKind: 'typical' }, 23),
  T({ name: 'Relieving', family: 'flat', setOut: '1 centre', centres: 1, rise: 0, era: 'Roman', year: 0, rule: 'An arch built over a lintel to carry the wall around it.', example: 'Roman walls and doorways', span: 2, spanKind: 'typical' }, 24),
]

export const COUNT = ARCHES.length

export type SortKey = 'family' | 'era' | 'proportion' | 'centres'

export const SORTS: Array<{ id: SortKey; name: string }> = [
  { id: 'family', name: 'Family' },
  { id: 'era', name: 'Era' },
  { id: 'proportion', name: 'Proportion' },
  { id: 'centres', name: 'Centres' },
]

/** Type indices in display order for a sort key (stable: ties keep code order). */
export function orderBy(key: SortKey): number[] {
  const idx = ARCHES.map((_, i) => i)
  const fam = (a: ArchType) => FAMILIES.findIndex((f) => f.id === a.family)
  const val = (a: ArchType): number =>
    key === 'era' ? a.year : key === 'proportion' ? a.rise : key === 'centres' ? a.centres : fam(a)
  return idx.sort((i, j) => val(ARCHES[i]) - val(ARCHES[j]) || i - j)
}

export const ratio = (x: number): string => x.toFixed(2)

export function formatSpan(a: ArchType): string {
  // Typical sizes and long spans to the metre (or half); measured short spans to the cm.
  const whole = a.spanKind === 'typical' || a.span >= 10
  const m = a.span.toFixed(whole ? (a.span % 1 ? 1 : 0) : 2)
  return `${a.spanKind === 'typical' ? 'c. ' : ''}${m} m`
}

/** The data-list label for the span: a measured example or a typical size. */
export function spanLabel(a: ArchType): string {
  return a.spanKind === 'typical' ? 'Typical span' : 'Span'
}

/** The terse line printed for each arch: code · name · set-out · rise · era. */
export function codeLine(a: ArchType): string {
  return `${a.code} · ${a.name} · ${a.setOut} · rise ${ratio(a.rise)} · ${a.era}`
}
