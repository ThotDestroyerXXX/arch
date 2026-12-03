// Index: 24 arch types × 18 stones, one instanced quad prism per stone. Corners come from
// the stone texture (one row per type, src/gl/index/profiles.ts); placement, build,
// reshuffle, sink, morph and emphasis are per-type uniforms. Every motion is a pure
// function of them, so scrolling back rewinds it.

attribute vec4 aVert; // x: corner 0–3 · y: 1 front / 0 back · z: face (0 front, 1 back, 2–5 sides)
attribute vec2 aUv;
attribute vec2 aId;   // x: type · y: stone

uniform highp sampler2D uStones;
uniform vec4 uTo[24];    // placement: xyz (ground, centre of the span), w: scale
uniform vec4 uFrom[24];  // reshuffle: where the stones fly from
uniform vec4 uAnim[24];  // x: build · y: fly · z: sink · w: solid
uniform vec4 uMorph[24]; // x: target type · y: amount · z: signal · w: lift (plate rows)
uniform float uSolo;     // only this type (the arch dialog), −1 = all
uniform float uPlinthH;

varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vNormalW;
varying vec2 vUv;
varying vec4 vInfo; // x: signal · y: solid · z: seed · w: flags
varying float vFace;
varying float vBase; // world y of this arch's ground (sink clip)
varying float vHide;
varying float vScale;

vec4 fetchStone(int t, int k, int j) {
  return texelFetch(uStones, ivec2(k * 3 + j, t), 0);
}

vec2 cornerOf(vec4 a, vec4 b, int i) {
  return i == 0 ? a.xy : i == 1 ? a.zw : i == 2 ? b.xy : b.zw;
}

float hash1(float n) {
  return fract(sin(n * 12.9898) * 43758.5453);
}

vec3 rotAxis(vec3 v, vec3 axis, float a) {
  float c = cos(a);
  float s = sin(a);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}

void main() {
  int t = int(aId.x + 0.5);
  int k = int(aId.y + 0.5);
  vHide = 0.0;
  if (uSolo > -0.5 && abs(float(t) - uSolo) > 0.5) {
    vHide = 1.0;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  vec4 a = fetchStone(t, k, 0);
  vec4 b = fetchStone(t, k, 1);
  vec4 m = fetchStone(t, k, 2);
  vec4 mo = uMorph[t];
  // Neighbour morph: the same stone of another type.
  if (mo.y > 0.0005) {
    int u = int(mo.x + 0.5);
    a = mix(a, fetchStone(u, k, 0), mo.y);
    b = mix(b, fetchStone(u, k, 1), mo.y);
    m.z = mix(m.z, fetchStone(u, k, 2).z, mo.y);
  }
  int flags = int(m.y + 0.5);
  float order = m.x;
  float depth = m.z;
  int ci = int(aVert.x + 0.5);
  int face = int(aVert.z + 0.5);

  vec2 c = cornerOf(a, b, ci);
  vec3 n = vec3(0.0, 0.0, 1.0);
  if (face == 1) n = vec3(0.0, 0.0, -1.0);
  else if (face >= 2) {
    int e = face - 2;
    vec2 d = cornerOf(a, b, (e + 1) % 4) - cornerOf(a, b, e);
    float l = length(d);
    n = l > 1e-6 ? vec3(d.y, -d.x, 0.0) / l : vec3(0.0, 1.0, 0.0);
  }
  vec3 p = vec3(c, (aVert.y - 0.5) * depth);
  vec3 cen = vec3((a.xy + a.zw + b.xy + b.zw) * 0.25, 0.0);
  float seed = hash1(float(t * 18 + k) + 0.37);

  // ── Build: plinth, piers rise, ring stones drop in order, the key last ──
  float build = uAnim[t].x;
  bool plinth = (flags & 16) != 0;
  bool pier = (flags & 8) != 0;
  float shown = 1.0;
  if (plinth) {
    float e = smoothstep(0.0, 0.12, build);
    p.y *= e;
    shown = step(1e-4, e);
  } else if (pier) {
    float e = smoothstep(0.06, 0.32, build);
    p.y = uPlinthH + (p.y - uPlinthH) * e;
    shown = step(1e-4, e);
  } else {
    float land = 0.3 + order * 0.4;
    float e = clamp((build - land) / 0.14, 0.0, 1.0);
    shown = step(1e-4, e);
    float fall = (1.0 - e) * (1.0 - e);
    // A small tumble while it falls, settled on landing.
    float ang = fall * (seed - 0.5) * 1.4;
    p = cen + rotAxis(p - cen, vec3(0.0, 0.0, 1.0), ang);
    n = rotAxis(n, vec3(0.0, 0.0, 1.0), ang);
    p.y += fall * 1.4;
  }
  if (shown < 0.5) {
    vHide = 1.0;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  // ── Reshuffle: each stone flies its own arc to the new cell, staggered ──
  vec4 to = uTo[t];
  vec4 from = uFrom[t];
  float fly = uAnim[t].y;
  float q = clamp((fly - float(k) / 17.0 * 0.45) / 0.55, 0.0, 1.0);
  float qe = q * q * (3.0 - 2.0 * q);
  vec3 base = mix(from.xyz, to.xyz, qe);
  float scale = from.w * pow(to.w / max(from.w, 1e-6), qe);
  float arc = sin(3.14159265 * q);
  if (arc > 0.0) {
    vec3 axis = normalize(vec3(seed - 0.5, hash1(seed * 7.1) - 0.5, hash1(seed * 3.3) - 0.5) + 1e-4);
    float tumble = arc * (seed - 0.5) * 5.0;
    p = cen + rotAxis(p - cen, axis, tumble);
    n = rotAxis(n, axis, tumble);
  }

  vec3 world = base + p * scale;
  world.y += arc * (1.0 + 0.25 * length(to.xz - from.xz)) * scale;
  // Sink: down through the ground (clipped there), for filters and the fold.
  float sink = uAnim[t].z;
  world.y -= sink * (1.9 * scale);

  vWorld = world;
  vLocal = p;
  vNormalW = n;
  vUv = aUv;
  vFace = float(face);
  vBase = base.y;
  vScale = scale;
  float signal = (flags & 1) != 0 ? mo.z : 0.0;
  vInfo = vec4(signal, uAnim[t].w, seed, float(flags));
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
