#version 300 es
// Solid grainy title, drawn as opaque premultiplied RGBA in its own layer.
precision highp float;

uniform sampler2D sdf;
uniform vec2 resolution;
uniform float pixelRatio;
uniform vec4 region; // title map bounds: x, y, width, height in CSS pixels
uniform float edgePad; // padding between content and texture edge, in CSS pixels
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

// R is the distance to any title ink; G is the distance to the smaller body blocks.
vec2 distancesAt(vec2 p) {
  vec2 uv = (p - region.xy) / region.zw;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec2(100.0);
  return (texture(sdf, uv).rg - 0.5) * 64.0;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x / pixelRatio, resolution.y - gl_FragCoord.y / pixelRatio);

  if (p.x < region.x || p.x > region.x + region.z || p.y < region.y || p.y > region.y + region.w) {
    color = vec4(0.0);
    return;
  }
  float edge = min(
    min(p.x - region.x, region.x + region.z - p.x),
    min(p.y - region.y, region.y + region.w - p.y)
  );
  float edgeFade = smoothstep(0.0, edgePad, edge);

  vec2 drift = vec2(
    noise(p * 0.075 + vec2(time * 0.18, 3.0)),
    noise(p * 0.082 - vec2(7.0, time * 0.16))
  ) - 0.5;
  vec2 sd = distancesAt(p + drift * 1.4);
  float d = sd.x;
  float detailD = sd.y;
  float detailMode = 1.0 - smoothstep(-0.75, 0.75, detailD);

  // Monochrome fluid waves and grain stay inside the glyphs.
  float wave = 0.5 + 0.5 * noise(p * 0.045 + vec2(time * 0.28, -time * 0.2) + 5.0);
  float ripple = 0.5 + 0.5 * noise(p * 0.1 + vec2(-time * 0.22, time * 0.16) + 31.0);
  float flow = smoothstep(0.2, 0.8, mix(wave, ripple, 0.45));
  float bands = 0.5 + 0.5 * sin(p.x * 0.075 + p.y * 0.045 + flow * 5.0 + time * 0.55);
  float interior = mix(flow, bands, 0.45);
  float fibre = noise(p * 0.62 + vec2(-time * 0.11, time * 0.09) + 17.0);
  float grain = hash(floor(p * 1.18) + floor(time * 3.0) * 13.0);
  float rough = (noise(p * 0.72 + 4.0) - 0.5) * 1.5 + (noise(p * 1.55 + 9.0) - 0.5) * 0.9;
  d += rough * mix(1.0, 0.62, detailMode);

  // Feathered boundary, fully opaque inside.
  float fill = 1.0 - smoothstep(-1.05, 1.15, d);
  float erode = smoothstep(0.22, 0.64, fibre * 0.55 + grain * 0.4 + wave * 0.25);
  float shadeHeading = (0.6 + 0.4 * interior) * (0.7 + 0.3 * erode);
  // Details get a cleaner, brighter fill so the smaller grain stays readable.
  float shadeDetail = (0.82 + 0.18 * interior) * (0.84 + 0.16 * erode);
  float shade = mix(shadeHeading, shadeDetail, detailMode);

  // The moving coloured ink wave tints the white only where it crosses.
  float sweep = noise(p * 0.0042 + vec2(time * 0.115, -time * 0.075) + 27.0) * 0.65
              + noise(p * 0.009 - vec2(time * 0.08, time * 0.05) + 44.0) * 0.35;
  // Keep the details outside the headline permanently white.
  float overlap = (1.0 - detailMode) * smoothstep(0.455, 0.7, sweep);
  vec3 ink = mix(dye, highlight, 0.58 + 0.35 * interior);
  vec3 paper = mix(vec3(1.0), ink, overlap * (0.55 + 0.3 * interior));

  float alpha = clamp(fill * edgeFade, 0.0, 1.0);
  vec3 rgb = paper * shade;

  // Intermittent, subtle shade behind the details only. A drifting noise field
  // turns it on every so often; it can stay weak when the moment is busy.
  float presenceNoise = noise(p * 0.015 + vec2(time * 0.07, -time * 0.05) + 17.0) * 0.7
                      + noise(p * 0.04 - vec2(time * 0.055, time * 0.04) + 4.0) * 0.3;
  float presence = smoothstep(0.3, 0.58, presenceNoise);
  float shadowMask = 1.0 - smoothstep(0.0, 36.0, max(detailD, 0.0));
  float shadow = shadowMask * presence * 0.24 * edgeFade;
  // The shade is a dim sample of the same dye/highlight ramp that colours the
  // background 30s, soft enough to sit behind the text instead of haloing it.
  vec3 shadeTint = mix(dye, highlight, clamp(presenceNoise, 0.0, 1.0)) * 0.2;
  float outAlpha = alpha + (1.0 - alpha) * shadow;
  vec3 premul = rgb * alpha + shadeTint * ((1.0 - alpha) * shadow);
  color = vec4(premul, outAlpha);
}
