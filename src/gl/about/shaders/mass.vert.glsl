// Section A–A massing: one instanced unit block (box or voussoir, as in Work's kit), placed
// by its storey's offset (exploded view, drawers). aAnim: x order · y storey (0–4, 5 earth)
// · z seed · w kind (0 structure · 1 skin · 2 earth · 3 portal ring · 4 infill · 5 board
// · 6 portal glow). Every motion is a pure function of the uniforms.

attribute float aFace; // 0..5: −u +u −v +v −w +w
attribute vec4 aDim;   // box: sx, sy, sz, 0 · wedge: rIn, rOut, depth, 1
attribute vec2 aArc;
attribute vec3 aPos;
attribute vec4 aQuat;
attribute vec4 aAnim;  // x order (infill: drop delay) · y storey · z seed · w kind

uniform vec4 uStorey[6]; // xyz offset · w presence
uniform float uOpen;     // the portal's infill drops out, 0 → 1

varying vec3 vWorld;
varying vec3 vModel;
varying vec3 vNormalW;
varying vec2 vUv;
varying vec4 vInfo;      // x kind · y storey · z seed · w face
varying float vHide;

vec3 qrot(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

void shapeOf(vec4 dim, vec2 arc, out vec3 p, out vec3 n) {
  vec3 q = position;
  float f = aFace;
  if (dim.w < 0.5) {
    p = (q - 0.5) * dim.xyz;
    n = f < 0.5 ? vec3(-1, 0, 0) : f < 1.5 ? vec3(1, 0, 0) : f < 2.5 ? vec3(0, -1, 0) : f < 3.5 ? vec3(0, 1, 0) : f < 4.5 ? vec3(0, 0, -1) : vec3(0, 0, 1);
    return;
  }
  float th = mix(arc.x, arc.y, q.x);
  float r = mix(dim.y, dim.x, q.y);
  vec3 radial = vec3(cos(th), sin(th), 0.0);
  p = vec3(radial.xy * r, (q.z - 0.5) * dim.z);
  vec3 t0 = vec3(-sin(arc.x), cos(arc.x), 0.0);
  vec3 t1 = vec3(-sin(arc.y), cos(arc.y), 0.0);
  n = f < 0.5 ? -t0 : f < 1.5 ? t1 : f < 2.5 ? radial : f < 3.5 ? -radial : f < 4.5 ? vec3(0, 0, -1) : vec3(0, 0, 1);
}

vec2 faceUv() {
  vec3 q = position;
  if (aFace < 1.5) return q.yz;
  if (aFace < 3.5) return q.xz;
  return q.xy;
}

void main() {
  vec3 p;
  vec3 n;
  shapeOf(aDim, aArc, p, n);
  vec3 model = aPos + qrot(aQuat, p);
  n = qrot(aQuat, n);
  float kind = aAnim.w;
  vHide = 0.0;

  // Infill: course by course, in a scattered order, the stones tip out of the opening.
  if (kind > 3.5 && kind < 4.5) {
    float d = clamp((uOpen - aAnim.x * 0.55) / 0.45, 0.0, 1.0);
    float e = d * d;
    model.z += e * 2.6;
    model.y -= e * e * 5.0;
    if (d >= 0.999) vHide = 1.0;
  }

  int si = int(aAnim.y + 0.5);
  vec4 st = uStorey[si];
  vModel = model;
  vec3 world = model + st.xyz;
  vWorld = world;
  vNormalW = n;
  vUv = faceUv();
  vInfo = vec4(kind, aAnim.y, aAnim.z, aFace);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  if (vHide > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
