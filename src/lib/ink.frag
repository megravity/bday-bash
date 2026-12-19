#version 300 es
// GLSL adaptation of Propagande's VoronoiLines and InkStroke (MIT).
// https://github.com/propagande-studio/Codrops-Ink-Shader — /licenses/codrops-ink-shader.txt
precision highp float;

uniform vec2 size;
uniform vec4 titleBox; // center and half-size in CSS pixels
uniform float time;
uniform float seed;
uniform vec2 hatch;
uniform vec2 travel;
uniform vec3 dye, highlight;
uniform vec3 axes; // shape, expansion, weight (normalized)
uniform float bass, mid, high;
in vec2 uv;
out vec4 color;

// Fixed to the drawing buffer so the paper doesn't flicker as the ink moves.
float hash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(0.1031, 0.103, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = smoothstep(0.0, 1.0, fract(p));
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}

float inkField(vec2 p) {
  // Shape bends the flow; expansion and weight push the cells across the type.
  vec2 flow = vec2(axes.x - 0.92, axes.y) + time * vec2(0.13, -0.11) + vec2(bass * 0.08, mid * 0.05);
  vec2 warp = vec2(noise(p * 2.4 + flow + seed), noise(p * 2.0 - flow + seed + 21.0));
  p += (warp - 0.5) * (0.32 + 0.18 * axes.z + bass * 0.07 + high * 0.03);
  p += vec2(0.24, -0.14) * axes.z + vec2(-0.13, 0.16) * axes.y;
  vec2 seeds[5] = vec2[5](
    vec2(0.08, 0.1), vec2(0.9, 0.14), vec2(0.18, 0.9), vec2(0.93, 0.87), vec2(0.5)
  );

  // F2 - F1 vanishes where neighbouring cells meet. Soften that band in place.
  float first = 2.0, second = 2.0;
  vec2 phaseTime = time * vec2(0.38, 0.29);
  for (int i = 0; i < 5; i++) {
    vec2 phase = seed + float(i) * vec2(2.4, 3.9) + phaseTime;
    vec2 center = seeds[i] + (i == 4 ? 0.21 : 0.12) * sin(phase + axes.xz);
    // Use the nearest copy of each seed so a sustained current never runs out of ink.
    vec2 delta = p - center;
    float d = length(delta - 1.6 * round(delta * 0.625));
    second = min(second, max(first, d));
    first = min(first, d);
  }
  return smoothstep(0.01, 0.26 + 0.16 * axes.z, second - first);
}

float stroke(float coordinate, float invPitch) {
  float wave = sin(3.141593 * fract(coordinate * invPitch));
  return smoothstep(0.25, 0.75, wave);
}

vec3 gradientMap(float value) {
  vec3 ink = mix(dye, highlight, smoothstep(0.13, 0.48, value));
  return mix(ink, vec3(1.0), smoothstep(0.47, 0.68, value));
}

void main() {
  vec2 p = uv * size;
  // Bend the ink around the title without cutting a hole in the grid.
  vec2 local = (p - titleBox.xy) / titleBox.zw;
  vec2 pull = vec2(local.x * 0.95, local.y * 0.68);
  float bend = exp(-dot(pull, pull) * 1.55);
  vec2 flowUV = uv - travel - pull * bend * titleBox.zw / size;
  float paper = hash(floor(gl_FragCoord.xy) + seed);
  float level = inkField(flowUV);
  float inkMask = noise(flowUV * 1.8 + vec2(0.06, -0.04) * time + seed);
  float grainMask = noise(flowUV * 0.8 - time * 0.1 + seed + 43.0);

  // Two engraved screens, one slanted and one curved. Pitch is in CSS pixels.
  float pitch = clamp(size.x / 165.0, 4.0, 9.0) * hatch.x;
  float invPitch = 1.0 / pitch;
  float a = stroke(p.x + p.y * hatch.y, invPitch);
  float b = stroke((uv.y - 0.9) * length(size) * 0.5 * (uv.x + 1.2), invPitch);
  float threshold = a * b * (0.25 + 0.35 * paper);
  float depth = min(0.85, level + 0.55 * inkMask) - 0.5 * paper;
  float ink = (smoothstep(threshold, threshold + 0.38, depth) + 0.32 * paper) / 1.32;

  float lifted = clamp(level + 0.32 * (1.0 - grainMask), 0.0, 1.0);
  float textureLevel = mix(0.1, 1.0, lifted) * (0.8 + paper);
  float grain = (smoothstep(0.12, 1.0, textureLevel) + 0.2 * paper) / 1.2;
  float value = mix(ink, grain, min(textureLevel, 1.0));
  float lift = 0.96 + 0.07 * bass + 0.07 * mid + 0.05 * high;
  color = vec4(gradientMap(value) * lift, 1.0);
}
