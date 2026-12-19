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
  // Softly flatten the band values so loud hits shade the paper instead of pulsing it.
  float bassDrive = clamp((bass - 0.04) * 0.9, 0.0, 1.0);
  float midDrive = clamp((mid - 0.04) * 1.1, 0.0, 1.0);
  float highDrive = clamp((high - 0.04) * 0.8, 0.0, 1.0);

  // Highs occasionally crease horizontal slices of the paper out of register.
  // Most rows stay put, so only pay for the second hash when the gate opens.
  if (highDrive > 0.0) {
    float row = floor(p.y / 19.0);
    float tick = floor(time * (15.0 + 5.0 * highDrive));
    float gate = step(0.86 - highDrive * 0.16, hash(vec2(row, tick)));
    if (gate > 0.0) {
      p.x += (hash(vec2(row + 13.0, tick)) - 0.5) * 18.0 * highDrive;
    }
  }

  // Most of the grey sheet is constant; the music only gently swells and curls it.
  vec2 drift = vec2(time * 0.035, -time * 0.022) + vec2(bassDrive * 0.08, -midDrive * 0.06);
  float low = noise(p * 0.0042 + drift + 11.0);
  float curl = noise(p * 0.008 + vec2(low * 2.4 + time * 0.03 + bassDrive * 0.18, low * 1.6 - time * 0.02 - midDrive * 0.15) + 3.0);
  float waves = smoothstep(0.36 - 0.03 * bassDrive, 0.88 - 0.04 * bassDrive, mix(low, curl, 0.55 + 0.15 * midDrive));
  float sheet = 0.05 + waves * (0.075 + 0.04 * bassDrive + 0.025 * midDrive)
              + bassDrive * 0.006 + midDrive * 0.003;

  // Fine grain keeps the surface textured rather than foggy; highs add a little sparkle.
  float grain = hash(floor(p * 1.15) + 7.0);
  float tooth = noise(p * 0.55 + 13.0);
  return sheet * (0.72 + 0.26 * grain + (0.04 + 0.12 * highDrive) * tooth);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x / pixelRatio, resolution.y - gl_FragCoord.y / pixelRatio);
  float paper = paperSheet(p);
  color = vec4(vec3(clamp(paper, 0.0, 1.0)), 1.0);
}
