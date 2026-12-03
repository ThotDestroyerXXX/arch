import { state } from '../state'
import type { DialogFill, DialogSubject } from '../ui/studyDialog'
import { dataRows, specLines } from '../work/overlay'
import { ARCHES, FAMILIES, formatSpan, ratio, spanLabel } from './content'

/**
 * The Index's arches in the shared study dialog: #index/a-NN. The IndexLayer orbits the
 * arch where it stands on the sheet (state.index.overlay); a fifth view draws its set-out.
 * Without WebGL the arch's cell of the elevation plate stands in.
 */
export function indexSubject(section: HTMLElement, scrollFor: ((id: string) => number | null) | null): DialogSubject {
  const ov = state.index.overlay
  return {
    key: 'index',
    ids: ARCHES.map((a) => a.id),
    section,
    overlay: ov,
    openAttr: 'data-arch-open',
    views: 5,
    viewerLabel: 'Arch model',
    select: (i) => {
      ov.arch = i
    },
    scrollFor,
    render: (i: number, f: DialogFill, live: boolean) => {
      const a = ARCHES[i]
      const family = FAMILIES.find((x) => x.id === a.family)!.name
      f.code.textContent = `${a.code} · ${family} · ${a.setOut}`
      f.name.textContent = a.name
      f.rule.textContent = a.rule
      const lines = [`Rise ÷ span ${ratio(a.rise)}, drawn at one module of span.`]
      if (a.study) lines.push(`Built as ${a.study} in Work.`)
      f.spec.replaceChildren(...specLines(lines))
      f.data.replaceChildren(
        ...dataRows([
          ['Family', family],
          ['Set-out', a.setOut],
          ['Era', a.era],
          ['Example', a.example],
          [spanLabel(a), formatSpan(a)],
        ]),
      )
      f.tag.textContent =
        a.spanKind === 'typical' ? 'Typical span: an order of size for the type.' : 'Span as built.'
      if (!live) {
        f.sprite.hidden = false
        f.sprite.style.setProperty('--col', String(i % 6))
        f.sprite.style.setProperty('--row', String(Math.floor(i / 6)))
        f.sprite.setAttribute('aria-label', section.querySelector(`#${a.id} .arch__fig`)?.getAttribute('aria-label') ?? '')
      }
    },
  }
}
