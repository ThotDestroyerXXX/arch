// Arch Morph Tunnel — portal vertex shader.
// Profile space → morphing arch frame → corridor slot → twist / bend.
// Arch dimensions come from ARCH_DIMS (archProfiles.ts) as defines.

attribute vec2 aMeta;   // x: kind, y: across
attribute float aIndex; // instance id

uniform float uTravel;
uniform float uSpacing;
uniform float uCount;
uniform float uOffset;
uniform float uZFront;
uniform float uLeadZ;
uniform float uMorphBase;
uniform float uMorphStep;
uniform vec2 uBend;
uniform float uTwist;
uniform float uAxisY;
uniform float uExtrude;
uniform float uSpread;
uniform float uDepth;
uniform vec2 uOuter; // x: half width, y: height
uniform float uHighlightEvery;
uniform float uHighlightPhase;
uniform float uFlatten; // release: portals collapse onto one elevation plane, 0 → 1
uniform float uFlatZ;   // world z of that plane

varying vec2 vUv;        // x: s, y: across
varying vec3 vNormalW;
varying vec3 vLocal;
varying float vDist;
varying float vKind;
varying float vHighlight;
varying float vVisible;
varying float vLead;
varying float vSeed;
varying vec2 vCorner;    // x: brutalist weight (spring creases), y: gothic weight (apex crease)

#define PI 3.141592653589793

struct Morph {
  int t0;
  int t1;
  float f;
};

// (half width, spring height). Values injected from ARCH_DIMS in archProfiles.ts.
vec2 typeParams(int t) {
  if (t == 0) return vec2(ROMAN_A, ROMAN_SPRING);
  if (t == 1) return vec2(GOTHIC_A, GOTHIC_SPRING);
  if (t == 2) return vec2(PARABOLIC_A, 0.0);
  return vec2(BRUTALIST_A, BRUTALIST_HEAD);
}

vec2 archPoint(int t, float u, vec2 q) {
  float a = q.x;
  float h = q.y;
  if (t == 0) {
    float th = PI * (1.0 - u);
    return vec2(a * cos(th), h + a * sin(th));
  }
  if (t == 1) {
    // Equilateral pointed arch: two arcs of radius 2a centred on the opposite springing.
    float v = u < 0.5 ? u * 2.0 : (1.0 - u) * 2.0;
    float phi = PI - (PI / 3.0) * v;
    vec2 p = vec2(a + 2.0 * a * cos(phi), h + 2.0 * a * sin(phi));
    if (u > 0.5) p.x = -p.x;
    return p;
  }
  if (t == 2) {
    // True parabola springing from the floor: x = −a cos(πu), y = H (1 − x²/a²).
    float c = cos(PI * u);
    return vec2(-a * c, PARABOLIC_RISE * (1.0 - c * c));
  }
  // Brutalist flat lintel.
  return vec2(-a * cos(PI * u), h);
}

vec2 typeProfile(int t, float s) {
  vec2 q = typeParams(t);
  if (s < 0.25) return vec2(-q.x, q.y * (s / 0.25));
  if (s > 0.75) return vec2(q.x, q.y * ((1.0 - s) / 0.25));
  return archPoint(t, (s - 0.25) / 0.5, q);
}

Morph morphOf(float m) {
  float mm = mod(m, 4.0);
  float i0 = floor(mm);
  Morph r;
  r.t0 = int(i0);
  r.t1 = int(mod(i0 + 1.0, 4.0));
  r.f = smoothstep(0.18, 0.82, mm - i0);
  return r;
}

vec2 innerP(Morph M, float s) {
  return mix(typeProfile(M.t0, s), typeProfile(M.t1, s), M.f);
}

vec2 blendQ(Morph M) {
  return mix(typeParams(M.t0), typeParams(M.t1), M.f);
}

// Outer rectangle point paired with inner point s. Jambs project horizontally,
// the arch projects radially from a centre below the springing line so rails never cross.
vec2 outerP(Morph M, float s) {
  vec2 q = blendQ(M);
  float A = uOuter.x;
  float H = uOuter.y;
  vec2 c = vec2(0.0, q.y - 0.5 * q.x);
  if (s < 0.25 || s > 0.75) {
    float t = min(A / q.x, (H - c.y) / (0.5 * q.x));
    float ys = c.y + 0.5 * q.x * t;
    float k = s < 0.25 ? s / 0.25 : (1.0 - s) / 0.25;
    return vec2(s < 0.25 ? -A : A, ys * k);
  }
  vec2 d = innerP(M, s) - c;
  float tx = A / max(abs(d.x), 1e-4);
  float ty = (H - c.y) / max(d.y, 1e-4);
  return c + d * min(tx, ty);
}

float typeWeight(Morph M, int t) {
  return (M.t0 == t ? 1.0 - M.f : 0.0) + (M.t1 == t ? M.f : 0.0);
}

void main() {
  float s = position.x;
  float side = position.y;
  float face = position.z;
  float kind = aMeta.x;

  // ── Corridor slot (recycling) ──
  float total = uCount * uSpacing;
  float raw = aIndex * uSpacing - uTravel + uOffset;
  float wrapN = floor(raw / total);
  float rel = raw - wrapN * total;
  float n = aIndex - uCount * wrapN; // absolute portal number
  float z = uZFront - rel;

  // ── Intro: portals stream out of the lead portal ──
  float lead = 1.0 - step(0.5, aIndex);
  float delay = clamp(abs(z - uLeadZ) / total, 0.0, 1.0) * 0.55;
  float sp = clamp((uSpread - delay) / 0.45, 0.0, 1.0);
  sp = 1.0 - pow(1.0 - sp, 3.0);
  z = mix(uLeadZ, z, lead > 0.5 ? 1.0 : sp);
  vVisible = lead > 0.5 ? 1.0 : step(0.0001, sp);

  float depth = max(-z, 0.0);

  // ── Morphing profile ──
  Morph M = morphOf(uMorphBase + n * uMorphStep);
  vec2 pxy = side > 0.5 ? outerP(M, s) : innerP(M, s);
  vec3 local = vec3(pxy, -face * uDepth * uExtrude);
  vLocal = local;

  // ── Release: near portals land first, far ones rush in after; depth collapses ──
  float fl = clamp(uFlatten * 1.6 - (rel / total) * 0.6, 0.0, 1.0);
  fl = fl * fl * (3.0 - 2.0 * fl);
  local.z *= 1.0 - fl;

  vec3 nrm = vec3(0.0, 0.0, 1.0);
  if (kind > 0.5 && kind < 1.5) {
    nrm = vec3(0.0, 0.0, -1.0);
  } else if (kind > 1.5) {
    float s0 = clamp(s - 0.004, 0.0, 1.0);
    float s1 = clamp(s + 0.004, 0.0, 1.0);
    if (kind < 2.5) {
      vec2 tg = innerP(M, s1) - innerP(M, s0);
      nrm = vec3(normalize(vec2(tg.y, -tg.x) + 1e-6), 0.0); // into the opening
    } else {
      vec2 tg = outerP(M, s1) - outerP(M, s0);
      nrm = vec3(normalize(vec2(-tg.y, tg.x) + 1e-6), 0.0); // away from the frame
    }
  }

  // ── Twist: the corridor spirals around its axis as you fly ──
  float ang = uTwist * (depth * 0.07 + sin(n * 1.7) * 0.12);
  float ca = cos(ang);
  float sa = sin(ang);
  vec2 rp = vec2(local.x, local.y - uAxisY);
  rp = vec2(ca * rp.x - sa * rp.y, sa * rp.x + ca * rp.y);
  vec3 pos = vec3(rp.x, rp.y + uAxisY, local.z);
  nrm.xy = vec2(ca * nrm.x - sa * nrm.y, sa * nrm.x + ca * nrm.y);

  // ── Bend: portals yaw to follow the curve ──
  float slope = 2.0 * BEND_K * depth * uBend.x;
  float phi = -atan(slope);
  float cp = cos(phi);
  float spn = sin(phi);
  pos.xz = vec2(cp * pos.x + spn * pos.z, -spn * pos.x + cp * pos.z);
  nrm.xz = vec2(cp * nrm.x + spn * nrm.z, -spn * nrm.x + cp * nrm.z);

  vec3 world = pos + vec3(uBend.x * BEND_K * depth * depth, uBend.y * BEND_KY * depth * depth, z);
  // Twist and bend unwind as each portal lands on the elevation plane.
  world = mix(world, vec3(local.xy, uFlatZ), fl);

  vec4 mv = modelViewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mv;

  vDist = length(mv.xyz);
  vNormalW = nrm;
  vUv = vec2(s, aMeta.y);
  vKind = kind;
  vHighlight = 1.0 - step(0.5, abs(mod(n - uHighlightPhase, uHighlightEvery)));
  vLead = lead;
  vSeed = n;
  vCorner = vec2(typeWeight(M, 3), typeWeight(M, 1));
}
