// Fall-speed streaks: vertical hairlines around the camera, fixed in the world but
// wrapped to stay near it, stretched with the speed of the fall.
// position.x: end (0 / 1), position.y: side (−1 / +1).

attribute vec4 aStreak; // x: angle, y: radius, z: height seed (0 → 1), w: length factor

uniform float uLength;  // world units at full speed
uniform vec2 uResolution;
uniform float uDpr;

varying float vSide;
varying float vEnd;

void main() {
  vec3 cam = cameraPosition;
  float span = 60.0;
  float y = cam.y + mod(aStreak.z * span - cam.y, span) - span * 0.5;
  vec3 base = vec3(cam.x + cos(aStreak.x) * aStreak.y, y, cam.z + sin(aStreak.x) * aStreak.y);
  vec3 tip = base + vec3(0.0, uLength * aStreak.w, 0.0);

  vec4 c0 = projectionMatrix * viewMatrix * vec4(base, 1.0);
  vec4 c1 = projectionMatrix * viewMatrix * vec4(tip, 1.0);
  vec4 clip = position.x < 0.5 ? c0 : c1;
  vec2 s0 = c0.xy / max(c0.w, 1e-3) * uResolution * 0.5;
  vec2 s1 = c1.xy / max(c1.w, 1e-3) * uResolution * 0.5;
  vec2 t = s1 - s0;
  t = dot(t, t) > 1e-6 ? normalize(t) : vec2(0.0, 1.0);
  vec2 nrm = vec2(-t.y, t.x);
  float w = 0.75 * uDpr + 0.5;
  clip.xy += nrm * position.y * w / (uResolution * 0.5) * clip.w;
  gl_Position = clip;
  if (c0.w < 0.1 || c1.w < 0.1) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vSide = position.y * w;
  vEnd = position.x;
}
