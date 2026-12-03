// Shaft wall: board-formed concrete in 0.60 m lifts, a datum line every 3.00 m, board
// joints every 15°. Missing inside each hall (the descent opens into it) and above ground.
// concrete.glsl is prepended.

uniform vec3 uGround;
uniform vec3 uInk;
uniform vec3 uConcrete;
uniform vec3 uConcreteDark;
uniform vec3 uLightDir;
uniform float uFogDensity;
uniform float uGap;     // floor spacing
uniform float uHallH;   // open height of each hall
uniform float uBottom;  // lowest floor
uniform float uAlpha;

varying vec3 vWorld;
varying vec2 vWall;

float band(float coord, float period, float width) {
  float c = coord / period;
  float fw = max(fwidth(c), 1e-5);
  float d = abs(fract(c - 0.5) - 0.5) / fw;
  return 1.0 - smoothstep(width - 0.5, width + 0.5, d);
}

void main() {
  float y = vWall.y;
  if (y > 0.0 || y < uBottom) discard;
  // Height above the floor below this point.
  float above = mod(y, uGap);
  if (above < uHallH) discard;

  vec3 N = normalize(vec3(-vWorld.x, 0.0, -vWorld.z));
  float key = max(dot(N, uLightDir), 0.0);
  float grain = vnoise(vWorld * 5.0);
  vec3 col = concreteAlbedo(vWorld, 0.5, grain, uConcrete, uConcreteDark) * (0.5 + 0.38 * key);

  float lift = band(y, 0.6, uLineWidth * 0.7) * 0.25;
  float datum = band(y, 3.0, uLineWidth * 1.2) * 0.55;
  float joint = band(vWall.x * 24.0, 1.0, uLineWidth * 0.7) * 0.3;
  // The soffit edge where the hall opens up.
  float lip = 1.0 - smoothstep(0.0, 0.25, above - uHallH);
  col = mix(col, uInk, max(max(lift, datum), max(joint, lip * 0.8)));

  float fog = 1.0 - exp(-pow(uFogDensity * length(cameraPosition - vWorld), 2.0));
  col = mix(col, uGround, fog);
  col = mix(uGround, col, uAlpha);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
