import { gsap } from 'gsap'
import { state } from '../state'

/**
 * data-theme="dark" on <html> while the ground behind the fixed header is dark, so the
 * header and cursor switch to bone (see the dark scope in tokens.css).
 * - live: follows the lights (state.dark, then the construction finale's invert);
 * - static: follows the dark section passing under the header.
 */
export function createTheme(mode: 'live' | 'static', darkSections: HTMLElement[]): () => void {
  const root = document.documentElement
  let dark = false
  const set = (next: boolean) => {
    if (next === dark) return
    dark = next
    if (dark) root.dataset.theme = 'dark'
    else delete root.dataset.theme
  }

  const underHeader = () =>
    darkSections.some((s) => {
      const r = s.getBoundingClientRect()
      const line = 32 // middle of the header
      return r.top <= line && r.bottom >= line && !s.classList.contains('is-lit')
    })

  if (mode === 'live') {
    // With WebGL gone the hero is a bone poster: fall back to the section's position.
    const tick = () =>
      set(
        root.classList.contains('gl-fallback')
          ? underHeader()
          : (state.dark > 0.5 && state.construct.invert < 0.5) || (state.about.active && state.about.dusk > 0.5),
      )
    gsap.ticker.add(tick)
    return () => {
      gsap.ticker.remove(tick)
      set(false)
    }
  }

  const check = () => set(underHeader())
  window.addEventListener('scroll', check, { passive: true })
  window.addEventListener('resize', check)
  check()
  return () => {
    window.removeEventListener('scroll', check)
    window.removeEventListener('resize', check)
    set(false)
  }
}
