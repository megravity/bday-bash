#version 300 es
// Screen-blended monochrome paper surface with fluid ink waves.
precision highp float;

uniform vec2 resolution;
uniform float pixelRatio;
uniform float time;
uniform float bass, mid, high;
uniform vec4 avoid[4]; // text boxes to keep clear of fog: x0, y0, x1, y1 in CSS pixels
uniform int avoidCount;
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
  float row = floor(p.y / 19.0);
  float tick = floor(time * (15.0 + 5.0 * highDrive));
  float gate = step(0.86 - highDrive * 0.16, hash(vec2(row, tick)));
  p.x += (hash(vec2(row + 13.0, tick)) - 0.5) * 18.0 * highDrive * gate;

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

// Organic gooey clearings around the title, details and notes. A tight core
// keeps each block clear while a noisy, slowly wandering envelope pulls the fog
// back like a liquid.
float avoidMask(vec2 p) {
  vec2 warp = (vec2(
    noise(p * 0.009 + vec2(time * 0.1, 2.0)),
    noise(p * 0.011 - vec2(time * 0.08, 7.0))
  ) - 0.5) * 46.0;
  warp += (vec2(
    noise(p * 0.03 + vec2(time * 0.2, 11.0)),
    noise(p * 0.027 - vec2(time * 0.16, 23.0))
  ) - 0.5) * 14.0;

  float mask = 0.0;
  for (int i = 0; i < 4; i++) {
    if (i >= avoidCount) break;
    vec4 r = avoid[i];
    float idx = float(i);
    vec2 center = 0.5 * (r.xy + r.zw);
    vec2 halfSize = 0.5 * (r.zw - r.xy);
    vec2 wander = vec2(sin(time * 0.22 + idx * 2.1), cos(time * 0.18 + idx * 1.4)) * 8.0;

    // Tight core keeps text legible no matter where the outer blob flows.
    float coreRadius = min(30.0, min(halfSize.x, halfSize.y));
    vec2 qc = abs(p - center) - (halfSize + 9.0) + coreRadius;
    float dc = length(max(qc, 0.0)) + min(max(qc.x, qc.y), 0.0) - coreRadius;
    float core = 1.0 - smoothstep(-8.0, 20.0, dc);

    // Larger gooey envelope whose boundary is warped and drifted by noise.
    vec2 qp = p + warp;
    vec2 gooHalf = halfSize + 20.0;
    float gooRadius = min(44.0, min(gooHalf.x, gooHalf.y) * 0.55);
    vec2 qg = abs(qp - center - wander) - gooHalf + gooRadius;
    float dg = length(max(qg, 0.0)) + min(max(qg.x, qg.y), 0.0) - gooRadius;
    float goo = 1.0 - smoothstep(-18.0, 40.0, dg);

    mask = max(mask, max(core, goo));
  }
  return mask;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x / pixelRatio, resolution.y - gl_FragCoord.y / pixelRatio);
  float paper = paperSheet(p) * (1.0 - 0.96 * avoidMask(p));
  color = vec4(vec3(clamp(paper, 0.0, 1.0)), 1.0);
}
