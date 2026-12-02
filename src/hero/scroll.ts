import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { state } from '../state'

export interface FlyThroughOptions {
  hero: HTMLElement
  masks: HTMLElement[]
  fadeOut: HTMLElement[]
}

export interface FlyThrough {
  trigger: ScrollTrigger
  kill: () => void
}

/** Per-letter fracture vectors (A, R, C, H): letters blow outward from the vanishing point. */
const FRACTURE = [
  { x: -135, y: -35, r: -18 },
  { x: -45, y: -150, r: 12 },
  { x: 45, y: -165, r: -9 },
  { x: 140, y: -45, r: 21 },
]

/**
 * Pins the hero for ~2.2 viewports. Scroll drives the camera through the corridor,
 * fractures the wordmark, and ends inside the orange portal as the lights go out
 * — the hand-off to the construction section.
 */
export function createFlyThrough({ hero, masks, fadeOut }: FlyThroughOptions): FlyThrough {
  const fly = state.fly
  const pick = (i: number) => FRACTURE[i % FRACTURE.length]

  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: {
      trigger: hero,
      start: 'top top',
      end: '+=220%',
      pin: true,
      scrub: 0.8,
      anticipatePin: 1,
      invalidateOnRefresh: true,
      onUpdate: (self) => {
        state.scroll.velocity = self.getVelocity()
      },
    },
  })

  tl.to(fly, { approach: 1, duration: 0.85, ease: 'power2.in' }, 0)
    .to(fly, { pass: 1, duration: 0.15, ease: 'power1.in' }, 0.85)
    .to(fly, { fovBoost: 24, twist: 1.25, morphRate: 3.2, duration: 0.85, ease: 'power1.in' }, 0)
    .to(fly, { floor: 0, duration: 0.3, ease: 'power1.in' }, 0.1)
    .to(fadeOut, { autoAlpha: 0, y: -24, duration: 0.2, ease: 'power1.in' }, 0)
    .to(
      masks,
      {
        xPercent: (i: number) => pick(i).x,
        yPercent: (i: number) => pick(i).y,
        rotation: (i: number) => pick(i).r,
        scale: 1.35,
        duration: 0.5,
        ease: 'power2.in',
      },
      0,
    )
    .to(masks, { autoAlpha: 0, duration: 0.18, ease: 'power1.in' }, 0.32)
    // Lights out as the camera passes through the orange portal.
    .to(state, { dark: 1, duration: 0.16, ease: 'power1.inOut' }, 0.84)

  const trigger = tl.scrollTrigger as ScrollTrigger

  return {
    trigger,
    kill: () => {
      trigger.kill(true)
      tl.kill()
      Object.assign(fly, { approach: 0, pass: 0, fovBoost: 0, twist: 0, morphRate: 1, floor: 1 })
      state.dark = 0
      gsap.set([...masks, ...fadeOut], { clearProps: 'transform,opacity,visibility' })
    },
  }
}
