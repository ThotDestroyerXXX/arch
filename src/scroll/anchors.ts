import type { Scroller } from './lenis'

/** id → scroll position (px) for targets that live inside a pin, where the element's own offset is meaningless. */
export type AnchorResolver = (id: string) => number | null

/**
 * Smooth in-page anchors through Lenis, then move focus to the target's heading for
 * keyboard users. Without a scroller (reduced motion) the jump is instant.
 */
export function bindAnchors(scroller: Scroller | null, resolve: AnchorResolver = () => null): () => void {
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const link = (e.target as Element | null)?.closest<HTMLAnchorElement>('a[href^="#"]')
    if (!link || link.classList.contains('skip-link')) return
    const id = link.hash.slice(1)
    const target = id === 'top' ? document.body : document.getElementById(id)
    if (!target) return
    e.preventDefault()
    const focusTarget =
      id === 'top' ? null : target.matches('[tabindex="-1"]') ? target : target.querySelector<HTMLElement>('[tabindex="-1"]')
    const focus = () => focusTarget?.focus({ preventScroll: true })
    const position = scroller ? resolve(id) : null
    if (scroller) {
      scroller.lenis.scrollTo(id === 'top' ? 0 : (position ?? target), {
        duration: link.hasAttribute('data-cta') ? 2.8 : 1.8,
        onComplete: focus,
      })
    } else {
      target.scrollIntoView({ behavior: 'auto' })
      focus()
    }
  }
  document.addEventListener('click', onClick)
  return () => document.removeEventListener('click', onClick)
}
