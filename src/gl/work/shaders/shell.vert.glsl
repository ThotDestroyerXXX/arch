// ST-03: one grid surface that is, in turn, the floor-2 slab, a chain net sagging under
// the camera, and — hung upside down and inverted — the four-point parabolic shell.
// position.xy = (u, v) ∈ [0, 1]².

uniform vec3 uNetCentre;
uniform vec3 uShellCentre;
uniform float uHalf;
uniform float uEdgeRise;
uniform float uRise;
uniform float uSag;     // net depth factor (× shell height)
uniform float uFlip;    // net → shell, 0 → 1
uniform float uBreathe; // breathing amplitude
uniform float uRipple;  // travelling wave amplitude
uniform float uPhase;   // wave phase
uniform float uTime;
uniform float uSpin;    // drag-spin about the crown (radians)

varying vec3 vWorld;
varying vec3 vNormalW;
varying vec2 vGrid;
varying float vWave;

float heightOf(vec2 xz) {
  float X = 1.0 - (xz.x / uHalf) * (xz.x / uHalf);
  float Z = 1.0 - (xz.y / uHalf) * (xz.y / uHalf);
  float c = 2.0 - uRise / uEdgeRise;
  return uEdgeRise * X + uEdgeRise * Z - c * uEdgeRise * X * Z;
}

// Travelling wave along the strings, from one support corner to the opposite one.
float waveOf(vec2 xz) {
  float d = (xz.x + xz.y) / (uHalf * 2.0) + 1.0;
  return sin(d * 9.0 - uPhase);
}

vec3 surface(vec2 uv) {
  vec2 xz = (uv - 0.5) * 2.0 * uHalf;
  float h = heightOf(xz);
  vec3 net = uNetCentre + vec3(xz.x, -h * uSag, xz.y);
  float c = cos(uSpin);
  float s = sin(uSpin);
  vec2 r = vec2(c * xz.x - s * xz.y, s * xz.x + c * xz.y);
  // Breathing: the crown rises and settles; supports stay put.
  float breathe = 1.0 + uBreathe * sin(uTime * 0.9) * (h / uRise);
  vec3 shell = uShellCentre + vec3(r.x, h * breathe, r.y);
  // Ripples lift the surface along the strings (zero at the supports).
  shell.y += uRipple * 0.16 * waveOf(xz) * smoothstep(0.0, 1.2, h);
  float f = uFlip * uFlip * (3.0 - 2.0 * uFlip);
  return mix(net, shell, f);
}

void main() {
  vec2 uv = position.xy;
  vec3 p = surface(uv);
  float e = 0.004;
  vec3 du = surface(uv + vec2(e, 0.0)) - surface(uv - vec2(e, 0.0));
  vec3 dv = surface(uv + vec2(0.0, e)) - surface(uv - vec2(0.0, e));
  vec3 n = normalize(cross(dv, du));
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vNormalW = n;
  vGrid = uv;
  vWave = waveOf((uv - 0.5) * 2.0 * uHalf);
  gl_Position = projectionMatrix * viewMatrix * world;
}
