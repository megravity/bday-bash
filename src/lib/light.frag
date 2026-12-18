#version 300 es
// Screen-blended monochrome paper surface with fluid ink waves.
precision highp float;

uniform vec2 resolution;
uniform float pixelRatio;
uniform float time;
uniform float bass, mid, high;
out vec4 color;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}

float paperSheet(vec2 p) {
  // Highs briefly tear horizontal slices of the paper out of register.
  float row = floor(p.y / 19.0);
  float tick = floor(time * 13.0);
  float gate = step(0.76, hash(vec2(row, tick)));
  p.x += (hash(vec2(row + 13.0, tick)) - 0.5) * 16.0 * high * gate;

  vec2 drift = vec2(time * 0.035, -time * 0.022) + vec2(bass * 0.018, -mid * 0.014);
  float low = noise(p * 0.0042 + drift + 11.0);
  float curl = noise(p * 0.008 + vec2(low * 2.4 + time * 0.03 + bass * 0.1, low * 1.6 - time * 0.02 - mid * 0.08) + 3.0);
  float waves = smoothstep(0.22, 0.82, mix(low, curl, 0.6 + 0.08 * mid));
  float sheet = 0.058 + 0.095 * waves * (0.9 + 0.15 * mid) + bass * 0.024 * (0.45 + 0.55 * waves);

  float grain = hash(floor(p * 1.15) + 7.0);
  float tooth = noise(p * 0.55 + 13.0);
  return sheet * (0.7 + 0.28 * grain + 0.05 * tooth + high * 0.035 * tooth);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x / pixelRatio, resolution.y - gl_FragCoord.y / pixelRatio);
  color = vec4(vec3(clamp(paperSheet(p), 0.0, 1.0)), 1.0);
}
