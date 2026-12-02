import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'

export interface Scroller {
  lenis: Lenis
  destroy: () => void
}

/**
 * Lenis is the site's only smooth-scroll engine. GSAP's ticker drives it so
 * ScrollTrigger, Lenis and the WebGL loop share a single requestAnimationFrame.
 */
export function createScroller(): Scroller {
  const lenis = new Lenis({
    autoRaf: false,
    lerp: 0.085,
    wheelMultiplier: 0.9,
    smoothWheel: true,
  })

  lenis.on('scroll', ScrollTrigger.update)
  const raf = (time: number) => lenis.raf(time * 1000)
  gsap.ticker.add(raf)
  gsap.ticker.lagSmoothing(0)

  return {
    lenis,
    destroy: () => {
      gsap.ticker.remove(raf)
      lenis.destroy()
    },
  }
}
