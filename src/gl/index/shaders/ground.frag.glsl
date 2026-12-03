// Index sheet: the same bone drafting floor as Work's (0.60 m grid, 3.00 m majors), drawn
// in Work's metres so the hand-off from its plan has no seam. Dense grids fade out as the
// camera pulls back. concrete.glsl is prepended (hairline()).

uniform vec3 uGround;
uniform vec3 uInk;
uniform vec3 uGridXf; // x: Work metres per module · yz: Work position of the origin
uniform float uGrid;

varying vec3 vWorld;

float gridLine(float coord, float period, float width, vec2 fade) {
  float c = coord / period;
  float fw = max(fwidth(c), 1e-5);
  float d = abs(fract(c - 0.5) - 0.5) / fw;
  float density = smoothstep(fade.x, fade.y, fw);
  return (1.0 - smoothstep(width - 0.5, width + 0.5, d)) * (1.0 - density);
}

void main() {
  vec2 p = vWorld.xz * uGridXf.x + uGridXf.yz;
  // Minor lines go once they are closer than ~14 px; majors only when very dense.
  vec2 fm = vec2(0.07, 0.11);
  vec2 fM = vec2(0.12, 0.4);
  float minor = max(gridLine(p.x, 0.6, uLineWidth * 0.75, fm), gridLine(p.y, 0.6, uLineWidth * 0.75, fm));
  float major = max(gridLine(p.x, 3.0, uLineWidth * 1.1, fM), gridLine(p.y, 3.0, uLineWidth * 1.1, fM));
  float ink = max(minor * 0.14, major * 0.28) * uGrid;
  vec3 col = mix(uGround, uInk, ink);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
