// Kit of parts: one instanced unit block, shaped here into a box or a voussoir (wedge),
// then moved by the study it belongs to. One material per study, selected by define:
// STUDY_IRIS · STUDY_AQUEDUCT · STUDY_RIBS · STUDY_FABRIC · STUDY_GATE · STUDY_FORMWORK.
// Every motion is a pure function of the scrubbed uniforms, so scrolling back rewinds it.

attribute float aFace; // 0..5: −u +u −v +v −w +w
attribute vec4 aDim;   // box: sx, sy, sz, 0 · wedge: rIn, rOut, depth, 1
attribute vec2 aArc;   // wedge θ0, θ1
attribute vec3 aPos;
attribute vec4 aQuat;
attribute vec4 aAnim;  // x: order, y: group, z: seed, w: signal flag
attribute vec3 aDir;
#ifdef STUDY_RIBS
attribute vec3 aAltPos;
attribute vec4 aAltQuat;
attribute vec4 aAltDim;
attribute vec2 aAltArc;
#endif

uniform float uBuild;   // study build driver, 0 → 1
uniform float uBuild2;  // second driver (crack, webs, strike…)
uniform float uBuild3;  // third driver (scatter, cut…)
uniform float uExplode; // hover-explode, 0 → 1
uniform vec3 uFall;     // ribs: how far the camera has fallen since the shatter began
uniform float uPour;    // gate: pour level (model y)

varying vec3 vWorld;
varying vec3 vModel;
varying vec3 vNormalW;
varying vec2 vUv;
varying vec4 vInfo;     // x: signal, y: group, z: seed, w: face
varying float vHide;

#define PI 3.141592653589793

vec3 qrot(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

vec4 qaxis(vec3 axis, float a) {
  return vec4(normalize(axis) * sin(a * 0.5), cos(a * 0.5));
}

vec4 qmul(vec4 a, vec4 b) {
  return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz));
}

vec4 qnlerp(vec4 a, vec4 b, float t) {
  if (dot(a, b) < 0.0) b = -b;
  return normalize(mix(a, b, t));
}

// Rotate p about an axis through `pivot`.
vec3 hinge(vec3 p, vec3 pivot, vec3 axis, float a) {
  return pivot + qrot(qaxis(axis, a), p - pivot);
}

// Shape-local position and normal of this vertex.
void shapeOf(vec4 dim, vec2 arc, out vec3 p, out vec3 n) {
  vec3 q = position;
  float f = aFace;
  if (dim.w < 0.5) {
    p = (q - 0.5) * dim.xyz;
    n = f < 0.5 ? vec3(-1, 0, 0) : f < 1.5 ? vec3(1, 0, 0) : f < 2.5 ? vec3(0, -1, 0) : f < 3.5 ? vec3(0, 1, 0) : f < 4.5 ? vec3(0, 0, -1) : vec3(0, 0, 1);
    return;
  }
  // Wedge: u → angle, v → radius (outer at v = 0, keeps the winding), w → depth.
  float th = mix(arc.x, arc.y, q.x);
  float r = mix(dim.y, dim.x, q.y);
  vec3 radial = vec3(cos(th), sin(th), 0.0);
  p = vec3(radial.xy * r, (q.z - 0.5) * dim.z);
  vec3 t0 = vec3(-sin(arc.x), cos(arc.x), 0.0);
  vec3 t1 = vec3(-sin(arc.y), cos(arc.y), 0.0);
  n = f < 0.5 ? -t0 : f < 1.5 ? t1 : f < 2.5 ? radial : f < 3.5 ? -radial : f < 4.5 ? vec3(0, 0, -1) : vec3(0, 0, 1);
}

// Shape-local centre (wedges sit about their arc centre).
vec3 centreOf(vec4 dim, vec2 arc) {
  if (dim.w < 0.5) return vec3(0.0);
  float th = 0.5 * (arc.x + arc.y);
  return vec3(cos(th), sin(th), 0.0) * 0.5 * (dim.x + dim.y);
}

vec2 faceUv() {
  vec3 q = position;
  if (aFace < 1.5) return q.yz;
  if (aFace < 3.5) return q.xz;
  return q.xy;
}

float hash1(float n) {
  return fract(sin(n * 127.1) * 43758.5453);
}

void main() {
  float order = aAnim.x;
  float seed = aAnim.z;
  float group = aAnim.y;
  vHide = 0.0;

  vec3 p;
  vec3 n;
  shapeOf(aDim, aArc, p, n);
  vec4 q = aQuat;
  vec3 origin = aPos;

#ifdef STUDY_RIBS
  // Paving stone on floor 1 → scattered debris falling with the camera → rib voussoir.
  float g = smoothstep(order * 0.55, order * 0.55 + 0.45, uBuild);
  vec4 dim = mix(aAltDim, aDim, g);
  vec2 arc = mix(aAltArc, aArc, g);
  shapeOf(dim, arc, p, n);
  vec3 c = centreOf(dim, arc);
  vec3 dirS = normalize(vec3(hash1(seed * 13.1) - 0.5, hash1(seed * 7.7) * 0.8 - 0.2, hash1(seed * 3.3) - 0.5));
  float drift = uBuild3;
  vec4 tumble = qaxis(vec3(hash1(seed * 5.1) - 0.5, 0.3, hash1(seed * 9.2) - 0.5), drift * (2.0 + 5.0 * seed) + uBuild2 * (seed - 0.5) * 0.12);
  vec4 qAlt = qmul(tumble, aAltQuat);
  vec3 altCentre = aAltPos + qrot(aAltQuat, centreOf(aAltDim, aAltArc));
  altCentre += vec3(0.0, -uBuild2 * 0.1 * seed, 0.0) + dirS * drift * (1.5 + 4.0 * seed) + uFall;
  vec3 homeCentre = aPos + qrot(aQuat, centreOf(aDim, aArc)) + aDir * uExplode * (1.1 + 1.4 * seed);
  q = qnlerp(qAlt, aQuat, g);
  vec3 centre = mix(altCentre, homeCentre, g);
  vec3 local = qrot(q, p - c);
  vec3 model = centre + local;
  n = qrot(q, n);
#else
  vec3 model = origin + qrot(q, p);
  n = qrot(q, n);
#endif

#ifdef STUDY_IRIS
  // Sector slabs hinge down at the shaft rim, the ones on the springing line first.
  float k = smoothstep(order * 0.45, order * 0.45 + 0.55, uBuild);
  float mid = 0.5 * (aArc.x + aArc.y);
  vec3 out_ = vec3(cos(mid), 0.0, -sin(mid));
  vec3 axis = vec3(sin(mid), 0.0, cos(mid));
  float a = k * k * 1.95;
  vec3 pivot = out_ * aDim.y;
  model = hinge(model, pivot, axis, a);
  n = qrot(qaxis(axis, a), n);
#endif

#ifdef STUDY_AQUEDUCT
  // Stamp: each bay drops under gravity, hits, and rings once.
  float k = clamp((uBuild - order) / 0.12, 0.0, 1.0);
  float fall = k < 0.68 ? 1.0 - (k / 0.68) * (k / 0.68) : 0.0;
  float ring = k < 0.68 ? 0.0 : sin((k - 0.68) / 0.32 * PI) * (1.0 - (k - 0.68) / 0.32);
  vec3 lifted = model + vec3(0.0, fall * 9.0 + ring * 0.22, 0.0);
  vec3 wob = lifted - vec3(model.x, 0.0, 0.0);
  float tilt = fall * (seed - 0.5) * 0.5;
  model = vec3(model.x, 0.0, 0.0) + qrot(qaxis(vec3(0, 0, 1), tilt), wob);
  n = qrot(qaxis(vec3(0, 0, 1), tilt), n);
  if (uBuild <= order) vHide = 1.0;
#endif

#ifdef STUDY_FABRIC
  if (group < 0.5) {
    // Piers rise up through the floor.
    float e = smoothstep(order * 0.6, order * 0.6 + 0.4, uBuild);
    model.y -= (1.0 - e) * 7.0;
    if (e <= 0.0) vHide = 1.0;
  } else {
    // Webs settle course by course from above, closing the vault.
    float w = smoothstep(order * 0.75, order * 0.75 + 0.25, uBuild2);
    vec3 c = origin + qrot(q, centreOf(aDim, aArc));
    model = c + (model - c) * mix(0.35, 1.0, w) + vec3(0.0, (1.0 - w) * 4.5, 0.0);
    if (w <= 0.0) vHide = 1.0;
  }
  model += aDir * uExplode * (0.9 + 1.6 * seed);
#endif

#ifdef STUDY_GATE
  if (group < 0.5) {
    // Podium: dropped from the dark, hard stop.
    float d = clamp(uBuild, 0.0, 1.0);
    model.y += (1.0 - d * d) * 34.0;
    if (d <= 0.0) vHide = 1.0;
  } else if (group < 1.5) {
    // The monolith rises with the pour (its top is the wet surface), until the cut.
    model.y = min(model.y, uPour);
    if (uBuild3 > 0.0 || uPour <= 0.61) vHide = 1.0;
  } else if (group < 2.5) {
    if (uBuild3 <= 0.0) vHide = 1.0;         // posts + lintel after it
  } else if (group < 3.5) {
    // The plug: punched out through the back, then it topples onto the podium behind
    // the gate, where it reads through the new opening.
    if (uBuild3 <= 0.0) vHide = 1.0;
    float push = smoothstep(0.2, 0.55, uBuild3);
    float tip = smoothstep(0.5, 1.0, uBuild3);
    tip = tip * tip;
    model.z -= push * 0.6;
    n = qrot(qaxis(vec3(1, 0, 0), -tip * PI * 0.5), n);
    model = hinge(model, vec3(0.0, 0.6, -0.9 - 0.6), vec3(1, 0, 0), -tip * PI * 0.5);
  } else {
    // The wet surface of the pour.
    model.y = uPour;
    if (uPour <= 0.61 || uPour >= 5.54 || uBuild3 > 0.0) vHide = 1.0;
  }
#endif

#ifdef STUDY_FORMWORK
  // Lifts snap up one hard step at a time; struck panels fly off and fade.
  float k = clamp((uBuild - order) * 45.0, 0.0, 1.0);
  model.y -= (1.0 - k) * 0.55;
  float s = uBuild2;
  model += (aDir * (1.2 + 3.0 * seed) + vec3(0.0, 1.5 * seed, 0.0)) * s * s;
  if (uBuild <= order || s >= 0.999) vHide = 1.0;
#endif

  vModel = model;
  vec4 world = modelMatrix * vec4(model, 1.0);
  vWorld = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * n);
  vUv = faceUv();
  vInfo = vec4(aAnim.w, group, seed, aFace);
  gl_Position = projectionMatrix * viewMatrix * world;
  if (vHide > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
