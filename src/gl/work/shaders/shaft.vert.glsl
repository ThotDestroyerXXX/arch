// Shaft wall: an open cylinder seen from inside.
varying vec3 vWorld;
varying vec2 vWall; // x: angle 0 → 1, y: world height

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vWall = vec2(uv.x, world.y);
  gl_Position = projectionMatrix * viewMatrix * world;
}
