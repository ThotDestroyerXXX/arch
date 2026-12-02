# Credits & asset provenance

## Imagery
- **Hero corridor** — procedural, rendered live with Three.js (`src/gl/`). No photographs or third-party imagery.
- **Hero posters** (`public/poster/hero-desktop.jpg`, `hero-mobile.jpg`) — frames captured from that same scene with `node scripts/capture-poster.mjs`. Used as the no-WebGL / reduced-motion fallback.
- **Construction drawings** ("How to draw an arch") — procedural strokes and moiré fields, rendered live with Three.js (`src/gl/construct/`). The geometry is computed from the same arch dimensions as the hero corridor (`ARCH_DIMS` in `src/gl/archProfiles.ts`).
- **Construction posters** (`public/poster/construct-{1..4}-{desktop,mobile}.jpg`) — each chapter's finished construction, captured from that scene with `node scripts/capture-poster.mjs construct`. Used by the static (no-JS / reduced-motion / no-WebGL) version of the section and when the WebGL context is lost.
- **Favicon** (`public/favicon.svg`) — original ARCH monogram.

## Typography
- **Clash Grotesk** (500, 600) by Indian Type Foundry, via [Fontshare](https://www.fontshare.com/fonts/clash-grotesk). ITF Free Font License. Self-hosted in `public/fonts/`.
- **JetBrains Mono** (variable) by JetBrains, via `@fontsource-variable/jetbrains-mono`. SIL Open Font License 1.1.

## Icons
- **Solar** icon set by 480 Design, via [Iconify](https://icon-sets.iconify.design/solar/). CC BY 4.0. Inlined SVG:
  `solar:arrow-down-linear`, `solar:volume-loud-linear`, `solar:muted-linear`.

## Sound
- Ambient drone and construction "pencil ticks" synthesised at runtime with the Web Audio API (`src/hero/sound.ts`). No audio files.

## Libraries
- GSAP + ScrollTrigger, Three.js, Lenis.
