// Shared by the hero portals and the Work section: value noise, pixel hairlines and
// board-formed concrete. Prepended to fragment shaders (string concatenation).

uniform float uLineWidth; // css px × device pixel ratio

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

// Board-formed concrete: soft mottling, faint horizontal lift lines, sparse pores.
vec3 concreteAlbedo(vec3 p, float seed, float grain, vec3 light, vec3 dark) {
  float lift = smoothstep(0.92, 1.0, abs(fract(p.y * 1.6 + 0.5) - 0.5) * 2.0);
  float mottle = vnoise(p * 2.2 + seed * 7.0);
  vec3 albedo = mix(dark, light, 0.62 + 0.24 * mottle + 0.14 * grain);
  float pores = smoothstep(0.86, 0.95, vnoise(p * 48.0 + seed * 3.1));
  return albedo * (1.0 - pores * 0.07) * (1.0 - lift * 0.035);
}
