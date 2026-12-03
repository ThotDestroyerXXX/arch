/**
 * The four studies, as printed on the page and in the study overlay. Speculative,
 * unbuilt: every number is measured off the procedural model in src/gl/work/studies.ts
 * (volumes by integration, load at 24 kN/m³); the dev build warns if they drift.
 */
export interface Study {
  id: string
  code: string
  name: string
  rule: string
  spec: string[]
  /** Label + value pairs for the overlay's data table. */
  data: Array<[string, string]>
  /** Final values of the live counters on the floor: [count, load kN]. */
  count: number
  load: number
  poster: string
}

export const STUDIES: Study[] = [
  {
    id: 'st-01',
    code: 'ST-01',
    name: 'Aqueduct',
    rule: 'Roman · one centre on the springing line',
    spec: ['Two-tier arcade, 14 bays at 3.00 m centres.', 'Rings of 11 voussoirs below, 7 above.', 'Module 1:1.'],
    data: [
      ['Span', '2.20 m'],
      ['Rise', '1.10 m'],
      ['Bays', '14'],
      ['Voussoirs', '350'],
      ['Height', '6.85 m'],
      ['Volume', '241.7 m³'],
      ['Load', '5 800 kN'],
    ],
    count: 14,
    load: 5800,
    poster: '/poster/work-1',
  },
  {
    id: 'st-02',
    code: 'ST-02',
    name: 'Nave',
    rule: 'Gothic · two centres, radius equals span',
    spec: ['Quadripartite rib vault, 5 square bays.', 'Transverse, diagonal and wall ribs.', 'Module ×3.'],
    data: [
      ['Span', '6.00 m'],
      ['Rise', '5.20 m'],
      ['Rib stones', '312'],
      ['Bays', '5'],
      ['Apex', '10.45 m'],
      ['Volume', '142.8 m³'],
      ['Load', '3 430 kN'],
    ],
    count: 312,
    load: 3430,
    poster: '/poster/work-2',
  },
  {
    id: 'st-03',
    code: 'ST-03',
    name: 'Shell',
    rule: 'Parabolic · hung as a net, then inverted',
    spec: ['Four-point shell on a 9.00 m square.', 'Every section parallel to a side is a parabola.', '100 mm thick.'],
    data: [
      ['Span', '9.00 m'],
      ['Rise', '4.80 m'],
      ['Strings', '48'],
      ['Edge rise', '2.20 m'],
      ['Area', '107.9 m²'],
      ['Volume', '10.8 m³'],
      ['Load', '260 kN'],
    ],
    count: 48,
    load: 260,
    poster: '/poster/work-3',
  },
  {
    id: 'st-04',
    code: 'ST-04',
    name: 'Gate',
    rule: 'Brutalist · post and lintel on a 0.60 m grid',
    spec: ['Monolith cast in 9 lifts of 0.55 m.', 'Opening cut out after the pour.', 'Module 1:1.'],
    data: [
      ['Span', '2.70 m'],
      ['Head', '2.55 m'],
      ['Lifts', '9'],
      ['Height', '5.55 m'],
      ['Grid', '0.60 m'],
      ['Volume', '104.5 m³'],
      ['Load', '2 510 kN'],
    ],
    count: 9,
    load: 2510,
    poster: '/poster/work-4',
  },
]

/** "5 800" — thin-space thousands, as printed. */
export function formatKn(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}
