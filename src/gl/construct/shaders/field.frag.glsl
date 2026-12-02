// Moiré field behind the drawings. Interference comes from geometry, not textures:
// two families of concentric rings (one per compass centre) and two families of
// parallel lines at slightly different angles. Everything is a 1 px hairline,
// anti-aliased with fwidth and faded out where it gets denser than the pixel grid.

uniform vec2 uResolution;
uniform float uDpr;
uniform vec3 uPointer;      // xy: drawing-buffer px · z: lens strength
uniform float uLensRadius;
uniform float uLensPush;
uniform vec4 uRings;        // x: amount A · y: amount B · z: spacing (px) · w: phase
uniform vec4 uRingCentres;  // xy: centre A (px) · zw: centre B (px)
uniform vec4 uLines;        // x: amount · y: angle 0 · z: angle 1 · w: spacing (px)
uniform float uLinesPhase;
uniform vec4 uGrid;         // x: amount · y: cell (px) · zw: origin (px)
uniform float uAlpha;
uniform float uInvert;
uniform vec3 uBone;
uniform vec3 uInk;

float hair(float x) {
  float fw = max(fwidth(x), 1e-5);
  float d = abs(fract(x - 0.5) - 0.5) / fw;
  float w = 0.5 * uDpr;
  return (1.0 - smoothstep(w - 0.5, w + 0.5, d)) * (1.0 - smoothstep(0.18, 0.42, fw));
}

void main() {
  vec2 p = gl_FragCoord.xy;
  // Sample from closer to the pointer, so the field bulges away from it.
  vec2 d = p - uPointer.xy;
  float r2 = dot(d, d);
  p -= d / sqrt(r2 + 1.0) * uPointer.z * exp(-r2 / (uLensRadius * uLensRadius)) * uLensPush;

  float v = 0.0;
  if (uRings.x > 0.001) v += uRings.x * hair(length(p - uRingCentres.xy) / uRings.z - uRings.w);
  if (uRings.y > 0.001) v += uRings.y * hair(length(p - uRingCentres.zw) / uRings.z - uRings.w);
  if (uLines.x > 0.001) {
    vec2 d0 = vec2(cos(uLines.y), sin(uLines.y));
    vec2 d1 = vec2(cos(uLines.z), sin(uLines.z));
    v += uLines.x * hair(dot(p, d0) / uLines.w + uLinesPhase);
    v += uLines.x * hair(dot(p, d1) / uLines.w - uLinesPhase);
  }
  if (uGrid.x > 0.001) {
    vec2 g = (p - uGrid.zw) / uGrid.y;
    v += uGrid.x * max(hair(g.x), hair(g.y));
  }

  float a = min(v, 1.0) * uAlpha;
  if (a < 0.002) discard;
  gl_FragColor = vec4(mix(uBone, uInk, uInvert), a);
  #include <colorspace_fragment>
}
