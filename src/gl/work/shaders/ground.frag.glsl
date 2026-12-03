// Work floors: bone drafting floor on a 0.60 m grid (3.00 m majors), the opening the
// descent passes through, impact rings where something lands. From below, the same
// plane is the board-marked concrete soffit of the level above.
// concrete.glsl is prepended.

uniform vec3 uGround;
uniform vec3 uInk;
uniform vec3 uConcrete;
uniform vec3 uConcreteDark;
uniform vec3 uSignal;
uniform float uFogDensity;
uniform float uGrid;   // grid strength (0 = the plain page)
uniform vec4 uHole;    // x: 0 none · 1 circle · 2 square, y: radius / half side, zw: centre xz
uniform vec4 uRings[4]; // xy: centre xz, z: radius, w: strength
uniform float uAlpha;

varying vec3 vWorld;

float gridLine(float coord, float period, float width) {
  float c = coord / period;
  float fw = max(fwidth(c), 1e-5);
  float d = abs(fract(c - 0.5) - 0.5) / fw;
  float density = smoothstep(0.12, 0.4, fw);
  return (1.0 - smoothstep(width - 0.5, width + 0.5, d)) * (1.0 - density);
}

void main() {
  vec2 p = vWorld.xz;
  vec2 h = p - uHole.zw;
  if (uHole.x > 0.5 && uHole.x < 1.5 && length(h) < uHole.y) discard;
  if (uHole.x > 1.5 && max(abs(h.x), abs(h.y)) < uHole.y) discard;

  float dist = length(cameraPosition - vWorld);
  float fog = 1.0 - exp(-pow(uFogDensity * dist, 2.0));
  vec3 col;

  if (gl_FrontFacing) {
    float minor = max(gridLine(p.x, 0.6, uLineWidth * 0.75), gridLine(p.y, 0.6, uLineWidth * 0.75));
    float major = max(gridLine(p.x, 3.0, uLineWidth * 1.1), gridLine(p.y, 3.0, uLineWidth * 1.1));
    float ink = max(minor * 0.2, major * 0.38) * uGrid;

    // Rim of the opening.
    if (uHole.x > 0.5) {
      float e = uHole.x < 1.5 ? length(h) - uHole.y : max(abs(h.x), abs(h.y)) - uHole.y;
      float fe = max(fwidth(e), 1e-5);
      ink = max(ink, hairline(abs(e) / fe) * 0.9);
    }

    // Impact rings: a hairline wave and a soft dust pool behind it.
    float dust = 0.0;
    for (int i = 0; i < 4; i++) {
      vec4 r = uRings[i];
      if (r.w <= 0.0) continue;
      float d = length(p - r.xy) - r.z;
      float fr = max(fwidth(d), 1e-5);
      ink = max(ink, hairline(abs(d) / fr) * r.w);
      dust = max(dust, (1.0 - smoothstep(-r.z, 0.0, d)) * smoothstep(-r.z * 1.2, -r.z * 0.2, d) * r.w * 0.22);
    }
    col = mix(uGround, uConcreteDark, dust);
    col = mix(col, uInk, ink);
  } else {
    // Soffit of the level above: board-marked concrete, darker for being overhead.
    float grain = vnoise(vWorld * 4.0);
    col = concreteAlbedo(vec3(p.x, p.y * 0.5, 0.0), 0.2, grain, uConcrete, uConcreteDark) * 0.82;
    float boards = gridLine(p.y, 1.2, uLineWidth * 0.8) * 0.3;
    col = mix(col, uInk, boards);
  }

  col = mix(col, uGround, fog);
  col = mix(uGround, col, uAlpha);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
