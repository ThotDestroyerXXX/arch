// Drafting floor: hairline grid aligned to the portal rhythm, dashed axis, contact shadows.
uniform vec3 uBone;
uniform vec3 uGround; // clear colour: bone, or night when the lights are out
uniform vec3 uInk;
uniform vec3 uConcreteDark;
uniform float uTravel;
uniform float uSpacing;
uniform float uLeadZ;
uniform float uDepth;
uniform float uOpacity;
uniform float uShadow;
uniform float uFogDensity;
uniform float uDark;
uniform float uLineWidth;

varying vec3 vPlan;
varying vec3 vView;

float gridLine(float coord, float period, float width) {
  float c = coord / period;
  float fw = max(fwidth(c), 1e-5);
  float d = abs(fract(c - 0.5) - 0.5) / fw;
  // Fade where the grid gets denser than a few pixels to avoid moiré.
  float density = smoothstep(0.12, 0.4, fw);
  return (1.0 - smoothstep(width - 0.5, width + 0.5, d)) * (1.0 - density);
}

void main() {
  // Floor coordinate where every portal front face lands on a multiple of uSpacing.
  float zc = vPlan.z - uLeadZ - uTravel;

  float minor = max(gridLine(vPlan.x, 0.6, uLineWidth * 0.75), gridLine(zc, 0.6, uLineWidth * 0.75));
  float major = max(gridLine(vPlan.x, 2.4, uLineWidth * 1.1), gridLine(zc, uSpacing, uLineWidth * 1.1));

  float fx = max(fwidth(vPlan.x), 1e-5);
  float axis = (1.0 - smoothstep(uLineWidth * 0.6 - 0.5, uLineWidth * 0.6 + 0.5, abs(vPlan.x) / fx));
  axis *= step(0.45, fract(zc / 0.5));

  // Soft contact shadow under each frame footprint.
  float c = zc - uSpacing * floor(zc / uSpacing + 0.5);
  float dz = max(max(c, 0.0), max(-uDepth - c, 0.0));
  float ax = abs(vPlan.x);
  float dx = max(max(1.05 - ax, 0.0), max(ax - 2.05, 0.0));
  float shadow = exp(-(dx * dx + dz * dz) * 9.0) * 0.35 * uShadow * (1.0 - uDark);

  vec3 col = mix(uGround, uConcreteDark, shadow);
  float ink = max(max(minor * 0.22, major * 0.42), axis * 0.55);
  col = mix(col, mix(uInk, uBone, uDark), ink);

  float fog = 1.0 - exp(-pow(uFogDensity * length(vView), 2.0));
  col = mix(col, uGround, fog);
  col = mix(uGround, col, uOpacity);

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
