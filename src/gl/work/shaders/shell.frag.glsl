// ST-03 surface: a concrete membrane with its strings (iso-parameter lines) drawn in ink.
// As a net only the strings remain, dashed like chain links. The wave crest that runs
// along the strings is the floor's signal element. concrete.glsl is prepended.

uniform vec3 uGround;
uniform vec3 uBone;
uniform vec3 uConcrete;
uniform vec3 uConcreteDark;
uniform vec3 uInk;
uniform vec3 uSignal;
uniform vec3 uLightDir;
uniform float uFogDensity;
uniform float uFill;    // 1 concrete, 0 strings only
uniform float uChain;   // strings dashed as chain links
uniform float uStrings; // strings per side
uniform float uCrest;   // signal on the wave crest, 0 → 1
uniform float uAlpha;
uniform vec4 uClip;

varying vec3 vWorld;
varying vec3 vNormalW;
varying vec2 vGrid;
varying float vWave;

float lineAt(float c, float widthScale) {
  float fw = max(fwidth(c), 1e-5);
  float d = abs(fract(c + 0.5) - 0.5) / fw;
  return hairline(d / widthScale);
}

void main() {
  if (dot(uClip.xyz, vWorld) > uClip.w) discard;

  vec2 g = vGrid * uStrings;
  float su = lineAt(g.x, 1.0);
  float sv = lineAt(g.y, 1.0);
  // Chain links: dash each string along its length.
  if (uChain > 0.001) {
    su *= mix(1.0, step(0.35, fract(g.y * 6.0)), uChain);
    sv *= mix(1.0, step(0.35, fract(g.x * 6.0)), uChain);
  }
  float strings = max(su, sv);
  float rim = hairline(min(min(vGrid.x, 1.0 - vGrid.x) / max(fwidth(vGrid.x), 1e-5), min(vGrid.y, 1.0 - vGrid.y) / max(fwidth(vGrid.y), 1e-5)) / 1.8);
  float ink = max(strings * 0.75, rim);

  if (uFill < 0.01 && ink < 0.02) discard;

  vec3 N = normalize(vNormalW);
  if (!gl_FrontFacing) N = -N;
  float key = max(dot(N, uLightDir), 0.0);
  float hemi = 0.5 + 0.5 * N.y;
  float grain = vnoise(vWorld * 6.5);
  vec3 albedo = concreteAlbedo(vWorld * 0.7, 0.3, grain, uConcrete, uConcreteDark);
  vec3 col = albedo * (0.36 + 0.6 * key + 0.16 * hemi);
  if (!gl_FrontFacing) col *= 0.86;

  float crest = smoothstep(0.82, 0.98, vWave) * uCrest;
  vec3 lineCol = mix(uInk, uSignal, crest);
  // Net: strings only, blended by their coverage. Shell: strings drawn on the concrete.
  float a = mix(ink, 1.0, uFill);
  col = mix(lineCol, mix(col, lineCol, ink * (0.6 + 0.4 * crest)), uFill);

  float fog = 1.0 - exp(-pow(uFogDensity * length(cameraPosition - vWorld), 2.0));
  col = mix(col, uGround, fog);
  col = mix(uGround, col, uAlpha);
  if (a < 0.999) {
    gl_FragColor = vec4(col, a * uAlpha);
  } else {
    gl_FragColor = vec4(col, 1.0);
  }
  #include <colorspace_fragment>
}
