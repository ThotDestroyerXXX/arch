// Arch Morph Tunnel — portal fragment shader.
// Matte concrete, anti-aliased hairlines from face-local coordinates, fog to the ground colour.
// Lights out (uDark): the concrete crumbles away and the frames survive as bone wireframe.

uniform vec3 uBone;
uniform vec3 uGround; // clear colour: bone, or night when the lights are out
uniform vec3 uConcrete;
uniform vec3 uConcreteDark;
uniform vec3 uInk;
uniform vec3 uSignal;
uniform vec3 uLightDir;
uniform float uLineWidth;
uniform float uDraw;
uniform float uFill;
uniform float uExtrude;
uniform float uFogDensity;
uniform float uDark;
uniform float uFlatten;
uniform float uAlpha;
uniform vec2 uOuter;

varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vLocal;
varying float vDist;
varying float vKind;
varying float vHighlight;
varying float vVisible;
varying float vLead;
varying float vSeed;
varying vec2 vCorner;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z
  );
}

// Coverage of a hairline at pixel distance d from an edge.
float hairline(float d) {
  return 1.0 - smoothstep(uLineWidth - 0.75, uLineWidth + 0.75, d);
}

void main() {
  if (vVisible < 0.5) discard;

  bool isFlat = uExtrude < 0.02;
  if (isFlat && vKind > 0.5) discard; // only the front face exists before extrusion

  // ── Hairlines ──
  float eAcross = min(vUv.y, 1.0 - vUv.y) / max(fwidth(vUv.y), 1e-5);
  float eFoot = vLocal.y / max(fwidth(vLocal.y), 1e-5);
  float line = hairline(min(eAcross, eFoot));

  // Creases along the soffit: brutalist lintel corners, gothic apex.
  if (vKind > 1.5 && vKind < 2.5) {
    float fs = max(fwidth(vUv.x), 1e-5);
    float spring = min(abs(vUv.x - 0.25), abs(vUv.x - 0.75)) / fs;
    float apex = abs(vUv.x - 0.5) / fs;
    line = max(line, hairline(spring) * step(0.5, vCorner.x));
    line = max(line, hairline(apex) * step(0.5, vCorner.y));
  }

  // ── Concrete "pour" (intro) ──
  float grain = vnoise(vLocal * 6.5 + vSeed * 17.0);
  float pour = step(vLocal.y / uOuter.y + (grain - 0.5) * 0.08, uFill * 1.12 - 0.04);

  if (uFill < 0.999) {
    // Edges appear with the concrete, except the lead's draw-in outline,
    // which grows from both feet to the crown before the pour.
    line *= pour;
    if (vLead > 0.5) {
      float sym = min(vUv.x, 1.0 - vUv.x) * 2.0;
      float drawn = step(sym, uDraw) * (1.0 - step(0.5, vUv.y)) * hairline(eAcross);
      line = max(drawn, line);
    }
  }

  // ── Lights out: the concrete crumbles away, leaving the wireframe ──
  float crumble = vnoise(vLocal * 7.0 + vSeed * 3.7) * 0.7 + vnoise(vLocal * 38.0 + vSeed) * 0.3;
  float solid = pour * step(uDark * 1.15 - 0.08, crumble);

  if (solid < 0.5 && line < 0.01) discard;

  // Portals crumble into concrete grit as they pass the camera, keeping the frame edges clear.
  // The signal portal holds until the last moment so the fly-through ends framed in orange.
  // Off during the release, when every portal rushes onto the elevation plane.
  vec2 fadeBand = vHighlight > 0.5 ? vec2(0.02, 0.32) : vec2(0.4, 2.2);
  float nearFade = mix(smoothstep(fadeBand.x, fadeBand.y, vDist), 1.0, step(0.001, uFlatten));
  float grit = vnoise(vLocal * 64.0 + vSeed * 5.0) * 0.65 + vnoise(vLocal * 14.0 + vSeed) * 0.35;
  if (grit > nearFade) discard;

  // ── Light ──
  vec3 N = normalize(vNormalW);
  float key = max(dot(N, uLightDir), 0.0);
  float hemi = 0.5 + 0.5 * N.y;
  float shade = 0.34 + 0.62 * key + 0.18 * hemi;

  float ao = 1.0;
  if (vKind > 1.5 && vKind < 2.5) ao = mix(0.72, 1.0, smoothstep(0.0, 1.8, vLocal.y));

  // Board-formed concrete: faint horizontal lift lines + soft mottling + sparse pores.
  float lift = smoothstep(0.92, 1.0, abs(fract(vLocal.y * 1.6 + 0.5) - 0.5) * 2.0);
  float mottle = vnoise(vLocal * 2.2 + vSeed * 7.0);
  vec3 albedo = mix(uConcreteDark, uConcrete, 0.62 + 0.24 * mottle + 0.14 * grain);
  float pores = smoothstep(0.86, 0.95, vnoise(vLocal * 48.0 + vSeed * 3.1));
  albedo *= (1.0 - pores * 0.07) * (1.0 - lift * 0.035);

  // What's left of the concrete dims as the lights go out.
  float lit = 1.0 - 0.82 * uDark;
  vec3 col = albedo * shade * ao * lit;
  if (vHighlight > 0.5) col = uSignal * (0.78 + 0.22 * key + 0.06 * grain) * mix(0.85, 1.0, ao) * mix(1.0, lit, 0.7);
  if (solid < 0.5) col = uGround; // outline-only pixels sit on the ground

  // Ink hairlines on concrete; bone wireframe in the dark; the signal portal keeps its orange.
  vec3 lineCol = mix(uInk, uBone, uDark);
  if (vHighlight > 0.5) lineCol = mix(lineCol, uSignal, uDark);
  col = mix(col, lineCol, line * 0.9);

  // The signal portal holds its colour deeper into the fog.
  float fogDist = vDist * (vHighlight > 0.5 ? 0.6 : 1.0);
  float fog = 1.0 - exp(-pow(uFogDensity * fogDist, 2.0));
  col = mix(col, uGround, fog);
  col = mix(uGround, col, uAlpha);

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
