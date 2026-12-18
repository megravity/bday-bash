#version 300 es
// Monochrome grained paper with fluid ink waves, plus a solid grainy title.
// Everything is rendered in one screen-blended WebGL layer.
precision highp float;

uniform sampler2D sdf;
uniform vec2 resolution;
uniform float pixelRatio;
uniform vec4 region; // title map bounds: x, y, width, height in CSS pixels
uniform float time;
uniform vec3 dye, highlight;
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

float distanceAt(vec2 p) {
  vec2 uv = (p - region.xy) / region.zw;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 100.0;
  // The title texture stores signed distance (-32..32 CSS px) in red.
  return (texture(sdf, uv).r - 0.5) * 64.0;
}

// A dark, monochrome paper surface with slow fluid waves darkening it.
float paperSheet(vec2 p) {
  vec2 drift = vec2(time * 0.035, -time * 0.022);
  float low = noise(p * 0.0042 + drift + 11.0);
  float curl = noise(p * 0.008 + vec2(low * 2.4 + time * 0.03, low * 1.6 - time * 0.02) + 3.0);
  float waves = smoothstep(0.22, 0.82, mix(low, curl, 0.6));
  float sheet = 0.062 + 0.1 * waves;

  // Fine paper grain and a little fibrous tooth.
  float grain = hash(floor(p * 1.15) + 7.0);
  float tooth = noise(p * 0.55 + 13.0);
  return sheet * (0.7 + 0.28 * grain + 0.05 * tooth);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x / pixelRatio, resolution.y - gl_FragCoord.y / pixelRatio);
  vec3 light = vec3(paperSheet(p));

  if (p.x >= region.x && p.x <= region.x + region.z && p.y >= region.y && p.y <= region.y + region.w) {
    vec2 local = (p - region.xy) / region.zw;
    float edgeFade = smoothstep(0.0, 0.14, min(min(local.x, 1.0 - local.x), min(local.y, 1.0 - local.y)));

    // Only a tiny wobble in the sampling coordinate keeps the silhouette defined.
    vec2 drift = vec2(
      noise(p * 0.075 + vec2(time * 0.18, 3.0)),
      noise(p * 0.082 - vec2(7.0, time * 0.16))
    ) - 0.5;
    float d = distanceAt(p + drift * 1.4);

    // Monochrome fluid waves and grain live inside the glyphs only.
    float wave = 0.5 + 0.5 * noise(p * 0.045 + vec2(time * 0.28, -time * 0.2) + 5.0);
    float ripple = 0.5 + 0.5 * noise(p * 0.1 + vec2(-time * 0.22, time * 0.16) + 31.0);
    float flow = smoothstep(0.2, 0.8, mix(wave, ripple, 0.45));
    float bands = 0.5 + 0.5 * sin(p.x * 0.075 + p.y * 0.045 + flow * 5.0 + time * 0.55);
    float interior = mix(flow, bands, 0.45);
    float fibre = noise(p * 0.62 + vec2(-time * 0.11, time * 0.09) + 17.0);
    float grain = hash(floor(p * 1.18) + floor(time * 3.0) * 13.0);
    float rough = (noise(p * 0.72 + 4.0) - 0.5) * 1.5 + (noise(p * 1.55 + 9.0) - 0.5) * 0.9;
    d += rough;

    // Feathered edge, not liquid: a narrow soft band around the glyph boundary.
    float fill = 1.0 - smoothstep(-1.05, 1.15, d);
    float erode = smoothstep(0.22, 0.64, fibre * 0.55 + grain * 0.4 + wave * 0.25);
    float shade = (0.6 + 0.4 * interior) * (0.7 + 0.3 * erode);

    // A slow, coloured ink wave sweeps across the sheet. Only its overlap with
    // the letterforms tints the otherwise white paper.
    float sweep = noise(p * 0.0042 + vec2(time * 0.115, -time * 0.075) + 27.0) * 0.65
                + noise(p * 0.009 - vec2(time * 0.08, time * 0.05) + 44.0) * 0.35;
    float overlap = smoothstep(0.455, 0.7, sweep);
    vec3 ink = mix(dye, highlight, 0.58 + 0.35 * interior);
    vec3 paper = mix(vec3(1.0), ink, overlap * (0.55 + 0.3 * interior));

    light += paper * fill * shade * edgeFade;
  }

  color = vec4(clamp(light, 0.0, 1.0), 1.0);
}
