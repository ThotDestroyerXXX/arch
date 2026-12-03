// Section A–A massing. The front face (z = uFront) is the cut: structure reads as poché
// (ink hatch), the earth as soil hatch; faces opened by the plan cut read the same way.
// The skin closes each storey until the section plane passes (open where x < uCut).
// Night (uNight): the earth goes dark, the cut storeys glow bone, hairlines turn bone on
// dark faces. concrete.glsl is prepended (noise, hairline(), concreteAlbedo()).

uniform vec3 uGround;
uniform vec3 uBone;
uniform vec3 uConcrete;
uniform vec3 uConcreteDark;
uniform vec3 uInk;
uniform vec3 uNightCol;
uniform vec3 uSignal;
uniform vec3 uLightDir;
uniform vec4 uStorey[6];
uniform float uPlanCut;
uniform float uCut;
uniform float uFront;
uniform float uNight;
uniform float uGlow;
uniform float uDpr;

varying vec3 vWorld;
varying vec3 vModel;
varying vec3 vNormalW;
varying vec2 vUv;
varying vec4 vInfo;
varying float vHide;

float hatch(float period, float dir) {
  float hp = period * uDpr;
  float h = abs(fract((gl_FragCoord.x + dir * gl_FragCoord.y) / hp) - 0.5) * hp;
  return 1.0 - smoothstep(0.35 * uDpr, 0.35 * uDpr + 1.0, h);
}

void main() {
  if (vHide > 0.5) discard;
  float kind = vInfo.x;
  if (vModel.y > uPlanCut) discard;
  bool skin = kind > 0.5 && kind < 1.5;
  bool earth = kind > 1.5 && kind < 2.5;
  bool glow = kind > 5.5;
  if (skin && vModel.x < uCut) discard;

  // The earth falls away in the exploded view: a dissolve by clods.
  if (earth) {
    float pres = uStorey[5].w;
    if (pres < 0.999) {
      float clod = vnoise(vModel * 0.55) * 0.65 + vnoise(vModel * 2.3) * 0.35;
      if (clod > pres * 1.1 - 0.05) discard;
    }
  }

  float fu = max(fwidth(vUv.x), 1e-5);
  float fv = max(fwidth(vUv.y), 1e-5);
  float edge = min(min(vUv.x, 1.0 - vUv.x) / fu, min(vUv.y, 1.0 - vUv.y) / fv);
  float line = hairline(edge);

  bool cutFace = !skin && (!gl_FrontFacing || (vInfo.w > 4.5 && vModel.z > uFront - 0.02));
  float night = uNight;
  vec3 col;
  bool dark = false;

  if (glow) {
    // The way through: signal, brighter toward the centre of the opening.
    float g = 0.82 + 0.18 * vnoise(vWorld * 3.0);
    col = mix(mix(uConcreteDark, uInk, 0.6), uSignal * g, uGlow);
    line = 0.0;
  } else if (earth) {
    // Soil: sparse broken hatching (cut face), darker on the sides.
    vec3 base = mix(mix(uBone, uConcrete, 0.55), mix(uNightCol, uConcreteDark, 0.1), night);
    float h = hatch(9.0, -1.0) * step(0.42, vnoise(vec3(gl_FragCoord.xy / (14.0 * uDpr), 0.0)));
    vec3 hc = mix(uInk, uBone, night);
    col = mix(base, hc, h * mix(0.38, 0.16, night));
    if (!cutFace) col *= 0.86;
    line *= 0.35;
    dark = night > 0.5;
  } else if (cutFace) {
    // Poché: the section through the structure. Glows bone at night.
    vec3 base = mix(mix(uBone, uConcrete, 0.3), mix(uBone, uConcrete, 0.12), night);
    col = mix(base, uInk, hatch(7.0, 1.0) * mix(0.7, 0.55, night));
    line = hairline(edge * 0.5);
  } else {
    vec3 N = normalize(vNormalW);
    float key = max(dot(N, uLightDir), 0.0);
    float hemi = 0.5 + 0.5 * N.y;
    float shade = 0.34 + 0.62 * key + 0.18 * hemi;
    float grain = vnoise(vWorld * 6.5 + vInfo.z * 17.0);
    vec3 albedo = concreteAlbedo(vModel, vInfo.z, grain, uConcrete, uConcreteDark);
    col = albedo * shade;
    if (skin) {
      // The closed building: unlit at night.
      col = mix(col, mix(uNightCol, uConcreteDark, 0.22) * (0.7 + 0.3 * shade), night);
      dark = night > 0.5;
    } else if (kind > 4.5) {
      // The drawing office's board.
      col = mix(uInk, uConcreteDark, 0.06 + 0.04 * grain);
      line *= 0.2;
    } else {
      // Interiors stay lit as the ground goes dark.
      col *= mix(1.0, 1.06, night);
    }
  }

  vec3 lineCol = dark ? uBone : uInk;
  col = mix(col, lineCol, line * (dark ? 0.5 : 0.9));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
