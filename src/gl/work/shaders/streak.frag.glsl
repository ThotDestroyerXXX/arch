uniform vec3 uInk;
uniform float uAlpha;
uniform float uDpr;

varying float vSide;
varying float vEnd;

void main() {
  float half_ = 0.75 * uDpr;
  float cover = 1.0 - smoothstep(half_ - 0.5, half_ + 0.5, abs(vSide));
  // Bright head, fading tail.
  float a = uAlpha * cover * mix(0.15, 1.0, vEnd);
  gl_FragColor = vec4(uInk, a);
  #include <colorspace_fragment>
}
