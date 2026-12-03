import { gsap } from 'gsap'
import { state } from '../state'
import { emitSfx } from '../work/sfx'
import { ARCHES, COUNT, FAMILIES, SORTS, orderBy } from './content'
import type { Family, SortKey } from './content'

export interface CatalogueOptions {
  section: HTMLElement
  /** Live: the WebGL sheet animates every change. Static: the cards reorder and hide. */
  live: boolean
}

const VIEWS = ['Plan', 'Axonometric', 'Elevation']

/**
 * The catalogue controls: view (plan / axo / elevation), sort (a reshuffle: every arch
 * collapses into its stones and re-stacks in its new cell), filter by family (the rest
 * sink through the sheet) and scale (fit / true relative size). The list in the DOM is
 * reordered to match, and a polite live region says what changed.
 */
export function createCatalogue(o: CatalogueOptions): () => void {
  const cat = state.index.cat
  const s = o.section
  const controls = s.querySelector<HTMLElement>('[data-index-controls]')!
  const list = s.querySelector<HTMLElement>('[data-index-list]')!
  const live = s.querySelector<HTMLElement>('[data-index-live]')!
  const items = ARCHES.map((a) => s.querySelector<HTMLElement>(`#${a.id}`)!)
  const btn = (attr: string) => Array.from(controls.querySelectorAll<HTMLButtonElement>(`[${attr}]`))
  const viewBtns = btn('data-i-view-btn')
  const sortBtns = btn('data-i-sort-btn')
  const filterBtns = btn('data-i-filter')
  const scaleBtns = btn('data-i-scale-btn')
  const liveOnly = [viewBtns[0], scaleBtns[0]].map((b) => b.closest<HTMLElement>('[role="group"]')!)

  controls.hidden = false
  if (!o.live) liveOnly.forEach((g) => (g.hidden = true))

  const shown = new Set<Family>(FAMILIES.map((f) => f.id))
  let sort: SortKey = 'family'
  const tweens: gsap.core.Tween[] = []
  const track = (t: gsap.core.Tween) => {
    tweens.push(t)
    if (tweens.length > 64) tweens.splice(0, tweens.length - 64)
    return t
  }

  const press = (group: HTMLButtonElement[], on: (b: HTMLButtonElement) => boolean) =>
    group.forEach((b) => b.setAttribute('aria-pressed', String(on(b))))

  const announce = (text: string) => {
    // Re-set so a repeated message is read again.
    live.textContent = ''
    window.setTimeout(() => (live.textContent = text), 30)
  }

  const countText = () => `${cat.count} ${cat.count === 1 ? 'arch' : 'arches'}`

  /** New slots from the sort and filter; the GL flies, sinks and raises the difference. */
  const relayout = (stagger: boolean) => {
    const order = orderBy(sort)
    const next = new Array<number>(COUNT).fill(-1)
    let n = 0
    for (const i of order) if (shown.has(ARCHES[i].family)) next[i] = n++
    cat.count = n

    // DOM: the reading order follows the sheet; filtered cards leave it.
    const frag = document.createDocumentFragment()
    order.forEach((i) => frag.append(items[i]))
    list.append(frag)
    items.forEach((el, i) => {
      const out = next[i] < 0
      el.classList.toggle('is-out', out)
      el.toggleAttribute('inert', out)
    })

    if (!o.live) {
      cat.slot.splice(0, COUNT, ...next)
      return
    }
    let sank = 0
    let flew = 0
    let rose = 0
    for (let i = 0; i < COUNT; i++) {
      const was = cat.slot[i]
      const now = next[i]
      if (was === now) continue
      gsap.killTweensOf(cat.fly, String(i))
      gsap.killTweensOf(cat.sink, String(i))
      if (now < 0) {
        // Leaves: sinks where it stands.
        cat.from[i] = was
        cat.fly[i] = 1
        track(gsap.to(cat.sink, { [i]: 1, duration: 0.9, ease: 'power2.in', delay: sank++ * 0.025 }))
      } else if (was < 0) {
        // Returns: rises from under the sheet at its new cell.
        cat.from[i] = now
        cat.fly[i] = 1
        track(gsap.to(cat.sink, { [i]: 0, duration: 1.1, ease: 'power3.out', delay: 0.35 + rose++ * 0.03 }))
      } else {
        // Moves: collapses into its stones, flies, re-stacks.
        cat.from[i] = cat.fly[i] < 1 ? cat.from[i] : was
        cat.fly[i] = 0
        const delay = stagger ? 0.15 + now * 0.035 : 0.2
        track(gsap.to(cat.fly, { [i]: 1, duration: 1.25, ease: 'power2.inOut', delay }))
        flew++
      }
      cat.slot[i] = now
    }
    if (sank) emitSfx('thud')
    if (flew || rose) emitSfx('clack')
  }

  const setView = (v: number) => {
    cat.view = v
    press(viewBtns, (b) => Number(b.dataset.iViewBtn) === v)
    gsap.killTweensOf(cat, 'plan,elev')
    track(gsap.to(cat, { plan: v === 0 ? 1 : 0, elev: v === 2 ? 1 : 0, duration: 1.1, ease: 'power3.inOut' }))
    emitSfx('step')
    announce(`${VIEWS[v]} view.`)
  }

  const setScale = (t: boolean) => {
    press(scaleBtns, (b) => (b.dataset.iScaleBtn === 'true') === t)
    gsap.killTweensOf(cat, 'scale')
    track(gsap.to(cat, { scale: t ? 1 : 0, duration: 1.6, ease: 'power2.inOut' }))
    emitSfx('step')
    announce(t ? 'Same scale: every arch at its real span.' : 'Fit: one module of span each.')
  }

  const setSort = (key: SortKey) => {
    if (key === sort) return
    sort = key
    cat.sort = key
    press(sortBtns, (b) => b.dataset.iSortBtn === key)
    relayout(true)
    announce(`Sorted by ${SORTS.find((x) => x.id === key)!.name.toLowerCase()}. ${countText()}.`)
  }

  const toggleFamily = (f: Family) => {
    if (shown.has(f)) {
      // Keep at least one family on the sheet.
      if (shown.size === 1) return
      shown.delete(f)
    } else shown.add(f)
    press(filterBtns, (b) => shown.has(b.dataset.iFilter as Family))
    relayout(false)
    const name = FAMILIES.find((x) => x.id === f)!.name
    announce(`${name} ${shown.has(f) ? 'shown' : 'hidden'}. ${countText()}.`)
  }

  const onClick = (e: MouseEvent) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button')
    if (!b || !controls.contains(b)) return
    if (b.dataset.iViewBtn !== undefined) setView(Number(b.dataset.iViewBtn))
    else if (b.dataset.iSortBtn !== undefined) setSort(b.dataset.iSortBtn as SortKey)
    else if (b.dataset.iFilter !== undefined) toggleFamily(b.dataset.iFilter as Family)
    else if (b.dataset.iScaleBtn !== undefined) setScale(b.dataset.iScaleBtn === 'true')
  }
  controls.addEventListener('click', onClick)

  return () => {
    controls.removeEventListener('click', onClick)
    tweens.forEach((t) => t.kill())
    gsap.killTweensOf([cat, cat.fly, cat.sink])
    controls.hidden = true
    liveOnly.forEach((g) => (g.hidden = false))
    // Back to the authored order, everything shown.
    const frag = document.createDocumentFragment()
    items.forEach((el) => {
      el.classList.remove('is-out')
      el.removeAttribute('inert')
      frag.append(el)
    })
    list.append(frag)
    press(viewBtns, (b) => b.dataset.iViewBtn === '1')
    press(sortBtns, (b) => b.dataset.iSortBtn === 'family')
    press(filterBtns, () => true)
    press(scaleBtns, (b) => b.dataset.iScaleBtn === 'fit')
    Object.assign(cat, { view: 1, plan: 0, elev: 0, scale: 0, count: COUNT, sort: 'family' })
    for (let i = 0; i < COUNT; i++) {
      cat.slot[i] = i
      cat.from[i] = i
      cat.fly[i] = 1
      cat.sink[i] = 0
    }
    live.textContent = ''
  }
}
