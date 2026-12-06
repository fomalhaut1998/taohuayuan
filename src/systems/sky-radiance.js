// Low-frequency sky terms shared by the dome and the water's reflected ray.
// The dome can layer detail on top; water deliberately does not re-render it.
export const SKY_RADIANCE_GLSL = /* glsl */`
float skyGradientWeight(float elevation) {
  return pow(clamp(elevation, 0.0, 1.0), 0.62);
}
float chash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float cnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = chash(i);
  float b = chash(i + vec2(1.0, 0.0));
  float c = chash(i + vec2(0.0, 1.0));
  float d = chash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float cfbm3(vec2 p) {
  float v = 0.0;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  v += 0.55 * cnoise(p);
  p = rot * p * 2.03 + vec2(1.7, 3.1);
  v += 0.29 * cnoise(p);
  p = rot * p * 2.03 + vec2(1.7, 3.1);
  v += 0.16 * cnoise(p);
  return v;
}
vec2 skyCloudDeck(vec3 d, float clock, out vec2 warpLo) {
  float ceilScale = 1.0 / (max(d.y, 0.06) + 0.14);
  vec2 uv = d.xz * ceilScale + vec2(clock * 0.36, clock * 0.15);
  warpLo = vec2(cnoise(uv * 0.16 + 3.1), cnoise(uv * 0.16 + 8.7)) - 0.5;
  return (uv + warpLo * 2.15) * 0.46;
}
float skyCloudMacro(vec2 cp) {
  return cfbm3(cp * 0.62 + vec2(1.4, -0.8));
}
float skyCloudThreshold(float cover) {
  return mix(0.68, 0.28, clamp(cover, 0.0, 1.0));
}
float skyCloudVisibility(float elevation, float low, float opacity) {
  return opacity * smoothstep(0.02, mix(0.28, 0.13, low), elevation);
}
`;
