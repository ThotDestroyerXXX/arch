// Construction strokes — one instanced strip per stroke, shape computed here.
// position.x: s along the stroke (0 → 1), position.y: side (−1 / +1).
// Kinds: 0 LINE (p0 → p1) · 1 ARC (centre p0; p1 = radius, a0, a1) · 2 QUAD Bézier (p0, p1, p2)
//        3 MARKER (point p0; ring of p2.x px) · 4 RADIUS arm (centre p0; p1 = radius, a0, a1; sweeps with draw)

attribute vec4 aKind;  // x: kind, y: width (css px), z: mode, w: dash count (0 = solid)
attribute vec3 aP0;
attribute vec3 aP1;
attribute vec3 aP2;
attribute vec4 aTime;  // x, y: draw window · z, w: fade window (global progress; z ≥ w = no fade)
attribute vec2 aExtra; // x: alpha after the fade · y: marker id (−1 otherwise)

uniform float uProgress;
uniform vec2 uResolution; // drawing-buffer px
uniform float uDpr;
uniform vec3 uPointer;    // xy: drawing-buffer px (origin bottom-left) · z: lens strength 0 → 1
uniform float uLensRadius;
uniform float uLensPush;
uniform float uWarp;
uniform float uWarpPhase;
#ifdef GROUPED
// Index: every stroke belongs to one arch. Per arch: placement (xyz, scale) and four
// reveal channels (plan, centring, dimensions, construction) that replace uProgress.
attribute vec2 aGroup;
uniform vec4 uGroupXf[GROUPS];
uniform vec4 uGroupT[GROUPS];
#endif

varying float vS;
varying float vDraw;
varying float vEdge;
varying float vHalf;
varying float vMode;
varying float vDash;
varying float vFade;
varying float vMarker;
varying float vTip;

#define PI 3.141592653589793

// Progress this stroke is drawn against (uProgress, or its group's channel).
float gProgress;

float drawOf() {
  float d = clamp((gProgress - aTime.x) / max(aTime.y - aTime.x, 1e-5), 0.0, 1.0);
  return d * d * (3.0 - 2.0 * d);
}

vec3 curve(float s, float draw) {
  float k = aKind.x;
  if (k < 0.5) return mix(aP0, aP1, s);
  if (k < 1.5) {
    float a = mix(aP1.y, aP1.z, s);
    return aP0 + vec3(cos(a), sin(a), 0.0) * aP1.x;
  }
  if (k < 2.5) {
    float u = 1.0 - s;
    return u * u * aP0 + 2.0 * u * s * aP1 + s * s * aP2;
  }
  float a = mix(aP1.y, aP1.z, draw);
  return aP0 + vec3(cos(a), sin(a), 0.0) * aP1.x * s;
}

// Lattice warp (brutalist chapter): twist about the vertical axis, fold, shear, ripple.
vec3 warp(vec3 p) {
  if (uWarp <= 0.0) return p;
  float w = uWarp;
  float ang = w * (p.y - 2.4) * 0.32 * sin(uWarpPhase + 0.6);
  float c = cos(ang);
  float s = sin(ang);
  p.xz = vec2(c * p.x - s * (p.z + 1.2), s * p.x + c * (p.z + 1.2)) - vec2(0.0, 1.2);
  p.z += w * 0.22 * p.x * p.x * cos(uWarpPhase * 0.8);
  p.x += w * 0.28 * sin(p.y * 1.3 + uWarpPhase * 1.7);
  p.y += w * 0.14 * sin(p.x * 2.1 + p.z * 1.6 + uWarpPhase * 2.3);
  return p;
}

vec4 project(vec3 p) {
#ifdef GROUPED
  int gi = int(aGroup.x + 0.5);
  if (aGroup.x > -0.5) {
    vec4 xf = uGroupXf[gi];
    p = xf.xyz + p * xf.w;
  }
#endif
  return projectionMatrix * modelViewMatrix * vec4(warp(p), 1.0);
}

vec2 toPx(vec4 clip) {
  return (clip.xy / max(clip.w, 1e-4) * 0.5 + 0.5) * uResolution;
}

// Pointer lens: geometry near the cursor is pushed outward, then springs back.
vec2 lens(vec2 px) {
  vec2 d = px - uPointer.xy;
  float r2 = dot(d, d);
  float k = uPointer.z * exp(-r2 / (uLensRadius * uLensRadius));
  return px + d / sqrt(r2 + 1.0) * k * uLensPush;
}

void main() {
  gProgress = uProgress;
#ifdef GROUPED
  if (aGroup.x > -0.5) {
    vec4 gt = uGroupT[int(aGroup.x + 0.5)];
    float ch = aGroup.y;
    gProgress = ch < 0.5 ? gt.x : ch < 1.5 ? gt.y : ch < 2.5 ? gt.z : gt.w;
  }
#endif
  float s = position.x;
  float side = position.y;
  float draw = drawOf();
  float kind = aKind.x;
  bool marker = kind > 2.5 && kind < 3.5;
  bool arm = kind > 3.5;

  float halfW = max(aKind.y * 0.5 * uDpr, 0.5);
  float pad = 1.0;

  vec4 clip;
  vec2 px;
  vec2 nrm;
  if (marker) {
    clip = project(aP0);
    vec2 c = lens(toPx(clip));
    float a = s * 2.0 * PI;
    vec2 dir = vec2(cos(a), sin(a));
    float pop = draw > 0.0 ? 0.55 + 0.45 * draw : 0.0;
    px = c + dir * aP2.x * uDpr * pop;
    nrm = dir;
  } else {
    float ds = 1.0 / SAMPLES;
    bool last = s > 1.0 - ds * 0.5;
    float s1 = last ? s - ds : s + ds;
    clip = project(curve(s, draw));
    vec4 clip1 = project(curve(s1, draw));
    px = lens(toPx(clip));
    vec2 t = lens(toPx(clip1)) - px;
    if (last) t = -t;
    t = dot(t, t) > 1e-8 ? normalize(t) : vec2(1.0, 0.0);
    nrm = vec2(-t.y, t.x);
  }

  // Pen tip length as a fraction of the stroke's on-screen length (~70 css px).
  float tipFrac = 0.2;
  if (!marker && !arm) {
    vec2 a = toPx(project(curve(0.0, 1.0)));
    vec2 m = toPx(project(curve(0.5, 1.0)));
    vec2 b = toPx(project(curve(1.0, 1.0)));
    float len = length(m - a) + length(b - m);
    tipFrac = clamp(70.0 * uDpr / max(len, 1.0), 0.02, 0.35);
  }

  float off = side * (halfW + pad);
  px += nrm * off;
  gl_Position = vec4((px / uResolution * 2.0 - 1.0) * clip.w, clip.z, clip.w);
  if (clip.w < 0.05) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // behind the camera

  // Fade window: construction aids settle to a ghost once they've done their job.
  float fade = 1.0;
  if (aTime.w > aTime.z) {
    float f = clamp((gProgress - aTime.z) / (aTime.w - aTime.z), 0.0, 1.0);
    fade = mix(1.0, aExtra.x, f * f * (3.0 - 2.0 * f));
  }
  // The compass arm only exists while it sweeps.
  if (arm) fade *= smoothstep(0.0, 0.04, draw) * (1.0 - smoothstep(0.96, 1.0, draw));

  vS = s;
  vDraw = (marker || arm) ? step(1e-4, draw) : draw;
  vEdge = off;
  vHalf = halfW;
  vMode = aKind.z;
  vDash = aKind.w;
  vFade = fade;
  vMarker = aExtra.y;
  vTip = tipFrac;
}
