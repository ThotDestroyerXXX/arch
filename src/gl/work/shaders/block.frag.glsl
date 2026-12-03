// Kit of parts: matte board-formed concrete with ink hairlines on every block edge, the
// floor's one signal element, fog to the ground. Back faces (seen through a cut: the
// x-ray lens or the section plane) are drawn as hatched poché, like a section drawing.
// STUDY_FORMWORK is a translucent "drawn" material: pale boards, ink joints.
// concrete.glsl is prepended (noise, hairline(), concreteAlbedo()).

uniform vec3 uGround;
uniform vec3 uBone;
uniform vec3 uConcrete;
uniform vec3 uConcreteDark;
uniform vec3 uInk;
uniform vec3 uSignal;
uniform vec3 uLightDir;
uniform float uFogDensity;
uniform float uFloorY;   // world y of this study's floor (contact darkening)
uniform float uSignalOn; // 0 → 1: signal blocks turn orange
uniform float uAlpha;
uniform float uSeams;    // hairline strength
uniform vec4 uLens;      // xy: drawing-buffer px · z: radius px · w: strength
uniform vec4 uClip;      // section plane: discard where dot(xyz, world) > w
uniform float uDpr;

varying vec3 vWorld;
varying vec3 vModel;
varying vec3 vNormalW;
varying vec2 vUv;
varying vec4 vInfo;
varying float vHide;

void main() {
  if (vHide > 0.5) discard;
  if (dot(uClip.xyz, vWorld) > uClip.w) discard;

  // X-ray lens: cut a window through the mass.
  float lensR = uLens.z * uLens.w;
  float lensD = length(gl_FragCoord.xy - uLens.xy);
  if (uLens.w > 0.001 && lensD < lensR) discard;

  float fu = max(fwidth(vUv.x), 1e-5);
  float fv = max(fwidth(vUv.y), 1e-5);
  float edge = min(min(vUv.x, 1.0 - vUv.x) / fu, min(vUv.y, 1.0 - vUv.y) / fv);
  float line = hairline(edge) * uSeams;

  float dist = length(cameraPosition - vWorld);
  float fog = 1.0 - exp(-pow(uFogDensity * dist, 2.0));

#ifdef STUDY_FORMWORK
  // Boards: four per lift, drawn as faint joints.
  float boards = hairline(abs(fract(vUv.y * 4.0 + 0.5) - 0.5) / fv * 0.25) * 0.5;
  float boardA = max(max(line, boards), 0.16) * uAlpha;
  vec3 board = mix(mix(uBone, uConcrete, 0.35), uInk, max(line, boards));
  board = mix(board, uGround, fog);
  gl_FragColor = vec4(board, boardA * (1.0 - fog * 0.5));
  #include <colorspace_fragment>
  return;
#endif

  vec3 col;
  if (!gl_FrontFacing) {
    // Poché: light ground with 45° ink hatching (cut faces read as a section).
    float hp = 7.0 * uDpr;
    float h = abs(fract((gl_FragCoord.x + gl_FragCoord.y) / hp) - 0.5) * hp;
    float hatch = 1.0 - smoothstep(0.35 * uDpr, 0.35 * uDpr + 1.0, h);
    col = mix(mix(uBone, uConcrete, 0.3), uInk, hatch * 0.7);
  } else {
    vec3 N = normalize(vNormalW);
    float key = max(dot(N, uLightDir), 0.0);
    float hemi = 0.5 + 0.5 * N.y;
    float shade = 0.34 + 0.62 * key + 0.18 * hemi;
    // Contact darkening near the floor.
    float ao = mix(0.74, 1.0, smoothstep(0.0, 1.6, vWorld.y - uFloorY));
    float grain = vnoise(vWorld * 6.5 + vInfo.z * 17.0);
    vec3 albedo = concreteAlbedo(vWorld, vInfo.z, grain, uConcrete, uConcreteDark);
    col = albedo * shade * ao;
    if (vInfo.x > 0.5) col = mix(col, uSignal * (0.8 + 0.2 * key), uSignalOn);

#ifdef STUDY_IRIS
    // The top of each slab is the page itself until it starts to fold.
    if (vInfo.w > 4.5) col = uGround;
#endif
#ifdef STUDY_GATE
    // Wet concrete at the pour surface.
    if (vInfo.y > 3.5) col = mix(uConcreteDark, uInk, 0.35) * (0.7 + 0.3 * key) + 0.08 * vnoise(vWorld * 20.0);
#endif
  }

  vec3 lineCol = uInk;
  if (vInfo.x > 0.5) lineCol = mix(uInk, uSignal, min(1.0, uSignalOn * 3.0) * 0.7);
  col = mix(col, lineCol, line * 0.9);

  // Lens rim.
  if (uLens.w > 0.001) {
    float rim = 1.0 - smoothstep(0.5, 1.6, abs(lensD - lensR) / uDpr);
    col = mix(col, uSignal, rim * uLens.w);
  }

  col = mix(col, uGround, fog);
  col = mix(uGround, col, uAlpha);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
