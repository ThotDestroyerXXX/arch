import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    // three.js lives in its own lazy chunk (src/gl/Corridor.ts), loaded only when WebGL
    // and full motion are available. Its ~540 kB (≈137 kB gzip) is the renderer itself.
    chunkSizeWarningLimit: 600,
  },
})
