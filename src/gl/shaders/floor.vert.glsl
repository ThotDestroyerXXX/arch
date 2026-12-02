// Drafting floor: bends with the corridor so portals stay grounded.
uniform vec2 uBend;

varying vec3 vPlan; // unbent floor coordinates
varying vec3 vView; // per-fragment distance: the floor has huge triangles

void main() {
  vec3 p = position;
  float depth = max(-p.z, 0.0);
  p.x += uBend.x * BEND_K * depth * depth;
  p.y += uBend.y * BEND_KY * depth * depth;
  vPlan = position;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
