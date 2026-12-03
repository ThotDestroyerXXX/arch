import { state } from '../state'
import type { DialogFill, DialogSubject } from '../ui/studyDialog'
import { STUDIES } from './content'

/** Rows of a <dl> from [term, value] pairs. */
export function dataRows(rows: Array<readonly [string, string]>): HTMLElement[] {
  return rows.map(([k, v]) => {
    const row = document.createElement('div')
    const dt = document.createElement('dt')
    const dd = document.createElement('dd')
    dt.textContent = k
    dd.textContent = v
    row.append(dt, dd)
    return row
  })
}

export function specLines(lines: string[]): HTMLElement[] {
  return lines.map((line) => {
    const li = document.createElement('li')
    li.textContent = line
    return li
  })
}

/**
 * Work's studies in the shared study dialog (src/ui/studyDialog.ts): #work/st-0N. The
 * WorkLayer orbits the study (state.work.overlay); without WebGL its poster stands in.
 */
export function workSubject(section: HTMLElement, scrollFor: ((id: string) => number | null) | null): DialogSubject {
  const ov = state.work.overlay
  return {
    key: 'work',
    ids: STUDIES.map((s) => s.id),
    section,
    overlay: ov,
    openAttr: 'data-open-study',
    views: 4,
    viewerLabel: 'Study model',
    select: (i) => {
      ov.study = i
    },
    scrollFor,
    render: (i: number, f: DialogFill, live: boolean) => {
      const s = STUDIES[i]
      f.code.textContent = `${s.code} · Floor 0${i + 1} · Speculative`
      f.name.textContent = s.name
      f.rule.textContent = s.rule
      f.spec.replaceChildren(...specLines(s.spec))
      f.data.replaceChildren(...dataRows(s.data))
      f.tag.textContent = 'Speculative · unbuilt. Load at 24 kN/m³.'
      if (!live) {
        const mobile = window.matchMedia('(max-width: 699px)').matches
        f.poster.hidden = false
        f.poster.src = `${s.poster}-${mobile ? 'mobile' : 'desktop'}.jpg`
        f.poster.alt = section.ownerDocument.querySelector(`#${s.id} img`)?.getAttribute('alt') ?? ''
      }
    },
  }
}
