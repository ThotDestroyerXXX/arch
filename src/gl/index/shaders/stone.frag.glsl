// Index stones: matte board-formed concrete with an ink hairline on every stone edge
// (joints of monoliths hidden), the arch's signal element, and an outline mode: when
// another arch is active the fill becomes the paper, a hidden-line drawing. Faces seen
// through a cut (the sink, the dialog's section) are hatched poché.
// concrete.glsl is prepended (noise, hairline(), concreteAlbedo()).

uniform vec3 uGround;
uniform vec3 uBone;
uniform vec3 uConcrete;
uniform vec3 uConcreteDark;
uniform vec3 uInk;
uniform vec3 uSignal;
uniform vec3 uLightDir;
uniform vec4 uClip; // section plane: discard where dot(xyz, world) > w
uniform float uDpr;

varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vNormalW;
varying vec2 vUv;
varying vec4 vInfo;
varying float vFace;
varying float vBase;
varying float vHide;
varying float vScale;

void main() {
  if (vHide > 0.5) discard;
  if (vWorld.y < vBase - 1e-4 * vScale) discard;
  if (dot(uClip.xyz, vWorld) > uClip.w) discard;

  int flags = int(vInfo.w + 0.5);
  bool hideStart = (flags & 2) != 0;
  bool hideEnd = (flags & 4) != 0;
  int face = int(vFace + 0.5);

  float fu = max(fwidth(vUv.x), 1e-5);
  float fv = max(fwidth(vUv.y), 1e-5);
  float u0 = vUv.x / fu;
  float u1 = (1.0 - vUv.x) / fu;
  float v0 = vUv.y / fv;
  float v1 = (1.0 - vUv.y) / fv;
  // Monoliths drawn in pieces: no hairline on their joints.
  if (face <= 2) {
    if (hideStart) u0 = 1e4;
    if (hideEnd) u1 = 1e4;
  } else if (face == 4) {
    if (hideEnd) u0 = 1e4;
    if (hideStart) u1 = 1e4;
  } else if ((face == 3 && hideEnd) || (face == 5 && hideStart)) {
    u0 = u1 = v0 = v1 = 1e4;
  }
  float line = hairline(min(min(u0, u1), min(v0, v1)));

  float solid = vInfo.y;
  vec3 col;
  if (!gl_FrontFacing) {
    // Poché: light ground with 45° ink hatching (cut faces read as a section).
    float hp = 7.0 * uDpr;
    float h = abs(fract((gl_FragCoord.x + gl_FragCoord.y) / hp) - 0.5) * hp;
    float hatch = 1.0 - smoothstep(0.35 * uDpr, 0.35 * uDpr + 1.0, h);
    col = mix(mix(uBone, uConcrete, 0.3), uInk, hatch * 0.7);
    col = mix(uGround, col, max(solid, 0.35));
  } else {
    vec3 N = normalize(vNormalW);
    float key = max(dot(N, uLightDir), 0.0);
    float hemi = 0.5 + 0.5 * N.y;
    float shade = 0.36 + 0.6 * key + 0.16 * hemi;
    float grain = vnoise(vLocal * 9.0 + vInfo.z * 17.0);
    vec3 albedo = concreteAlbedo(vLocal * 1.6, vInfo.z, grain, uConcrete, uConcreteDark);
    // Contact darkening at the springing and on the plinth.
    float ao = mix(0.8, 1.0, smoothstep(0.0, 0.35, vLocal.y));
    col = albedo * shade * ao;
    col = mix(col, uSignal * (0.82 + 0.18 * key), vInfo.x);
    // Outline mode: the fill becomes the paper.
    col = mix(uGround, col, solid);
  }

  vec3 lineCol = mix(uInk, uSignal, vInfo.x * 0.6);
  col = mix(col, lineCol, line * mix(0.7, 0.9, solid));

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
