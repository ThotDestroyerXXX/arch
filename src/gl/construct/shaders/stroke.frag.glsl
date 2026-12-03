// Construction strokes: anti-aliased pixel-width lines, draw-trim, signal pen tip.
// Modes: 0 line (bone) · 1 final arch (signal) · 2 construction aid (faint bone).

uniform vec3 uBone;
uniform vec3 uInk;
uniform vec3 uSignal;
uniform float uAlpha;
uniform float uInvert;
uniform float uSnapId;
#ifdef LENS_MASK
// Work x-ray: drawn only inside the cursor lens.
uniform vec3 uPointer;
uniform float uLensRadius;
#endif

varying float vS;
varying float vDraw;
varying float vEdge;
varying float vHalf;
varying float vMode;
varying float vDash;
varying float vFade;
varying float vMarker;
varying float vTip;

void main() {
  if (vS > vDraw + 1e-4) discard;
  if (vDash > 0.5 && fract(vS * vDash) > 0.55) discard;

  float cover = 1.0 - smoothstep(vHalf - 0.5, vHalf + 0.5, abs(vEdge));

  // Bone on night; ink once the lights come back on.
  vec3 col = mix(uBone, uInk, uInvert);
  float a = 0.9;
  if (vMode > 0.5 && vMode < 1.5) col = uSignal;
  else if (vMode > 1.5) a = 0.4;

  // Pen: the stretch just behind a moving tip glows signal.
  float drawing = step(1e-4, vDraw) * (1.0 - step(0.9999, vDraw));
  float tip = drawing * smoothstep(vDraw - vTip, vDraw, vS);
  col = mix(col, uSignal, tip);
  a = max(a, tip);

  // Construction point under the cursor.
  if (vMarker >= 0.0 && abs(vMarker - uSnapId) < 0.5) {
    col = uSignal;
    a = 1.0;
  }

#ifdef LENS_MASK
  float lensD = length(gl_FragCoord.xy - uPointer.xy);
  float lensR = uLensRadius * uPointer.z;
  float inLens = 1.0 - smoothstep(lensR - 1.0, lensR + 1.0, lensD);
  if (inLens <= 0.001) discard;
  a *= inLens;
#endif

  gl_FragColor = vec4(col, a * cover * vFade * uAlpha);
  #include <colorspace_fragment>
}
