/// <reference types="vite/client" />
import fragment from './title.frag?raw';

// One full-screen triangle; all the work happens in the title's texel region.
const vertex = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const MAX_DISTANCE = 32;
const DIAGONAL = Math.SQRT2;

function createProgram(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  if (!program) return;
  function attach(type: number, source: string) {
    const shader = gl.createShader(type);
    if (!shader) return;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  attach(gl.VERTEX_SHADER, vertex);
  attach(gl.FRAGMENT_SHADER, fragment);
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  console.warn('Title light unavailable:', gl.getProgramInfoLog(program));
  gl.deleteProgram(program);
}

// Distance to the nearest zero in a binary grid, two-pass chamfer transform.
function chamfer(dist: Float32Array, width: number, height: number) {
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const i = row + x;
      let v = dist[i];
      if (v === 0) continue;
      if (x > 0) v = Math.min(v, dist[i - 1] + 1);
      if (y > 0) {
        const up = i - width;
        v = Math.min(v, dist[up] + 1);
        if (x > 0) v = Math.min(v, dist[up - 1] + DIAGONAL);
        if (x + 1 < width) v = Math.min(v, dist[up + 1] + DIAGONAL);
      }
      dist[i] = v;
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    const row = y * width;
    for (let x = width - 1; x >= 0; x--) {
      const i = row + x;
      let v = dist[i];
      if (v === 0) continue;
      if (x + 1 < width) v = Math.min(v, dist[i + 1] + 1);
      if (y + 1 < height) {
        const down = i + width;
        v = Math.min(v, dist[down] + 1);
        if (x > 0) v = Math.min(v, dist[down - 1] + DIAGONAL);
        if (x + 1 < width) v = Math.min(v, dist[down + 1] + DIAGONAL);
      }
      dist[i] = v;
    }
  }
}

type LinePosition = { left: number; top: number };
type Block = {
  lines: string[];
  rect: DOMRect;
  style: CSSStyleDeclaration;
  positions?: LinePosition[];
  detail: boolean;
};
type TitleMap = { texture: WebGLTexture; region: [number, number, number, number]; edgePad: number };

function createTitleMap(gl: WebGL2RenderingContext, title: HTMLHeadingElement, extras: HTMLElement[]): TitleMap | undefined {
  const titleRect = title.getBoundingClientRect();
  const titleStyle = getComputedStyle(title);
  const titleSize = parseFloat(titleStyle.fontSize);
  if (!(titleRect.width > 0 && titleRect.height > 0 && titleSize > 0)) return;

  const blocks: Block[] = [
    {
      lines: (title.textContent ?? '').replace(/^\n+|\n+$/g, '').split('\n'),
      rect: titleRect,
      style: titleStyle,
      detail: false
    }
  ];

  for (const extra of extras) {
    const rect = extra.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) continue;
    const spans = Array.from(extra.querySelectorAll('span'));
    const positions = spans.map((span) => {
      const box = span.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(span);
      const text = range.getBoundingClientRect();
      return { left: text.width > 0 ? text.left : box.left, top: box.top };
    });
    blocks.push({
      lines: spans.length ? spans.map((span) => span.textContent ?? '') : [extra.textContent ?? ''],
      rect,
      style: getComputedStyle(extra),
      positions: positions.length ? positions : undefined,
      detail: true
    });
  }

  let left = titleRect.left, top = titleRect.top, right = titleRect.right, bottom = titleRect.bottom;
  for (const block of blocks) {
    left = Math.min(left, block.rect.left);
    top = Math.min(top, block.rect.top);
    right = Math.max(right, block.rect.right);
    bottom = Math.max(bottom, block.rect.bottom);
  }

  // Extend the map far enough for the distorted halo. One texel ≈ half a CSS px.
  const pad = titleSize * 1.2;
  const x = left - pad;
  const y = top - pad;
  const cssWidth = right - left + pad * 2;
  const cssHeight = bottom - top + pad * 2;
  const scale = Math.min(2, 900 / Math.max(cssWidth, cssHeight));
  const width = Math.max(8, Math.ceil(cssWidth * scale));
  const height = Math.max(8, Math.ceil(cssHeight * scale));

  function maskContext() {
    const mask = document.createElement('canvas');
    mask.width = width;
    mask.height = height;
    const ctx = mask.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'alphabetic';
    return ctx;
  }
  const ctx = maskContext();
  const detailCtx = maskContext();
  if (!ctx || !detailCtx) return;

  function drawBlock(target: CanvasRenderingContext2D, block: Block) {
    const fontSize = parseFloat(block.style.fontSize);
    const lineHeight = parseFloat(block.style.lineHeight);
    target.font = `${block.style.fontStyle} ${block.style.fontWeight} ${fontSize * scale}px ${block.style.fontFamily}`;
    const tracking = parseFloat(block.style.letterSpacing);
    target.letterSpacing = Number.isFinite(tracking) ? `${tracking * scale}px` : '0px';

    const probe = target.measureText('Mg');
    const ascent = probe.fontBoundingBoxAscent ?? fontSize * scale * 0.8;
    const descent = probe.fontBoundingBoxDescent ?? fontSize * scale * 0.2;
    const lineBox = lineHeight * scale;
    const halfLeading = (lineBox - (ascent + descent)) / 2;
    block.lines.forEach((line, index) => {
      const pos = block.positions?.[index];
      const lineLeft = pos?.left ?? block.rect.left;
      const baseline = pos
        ? (pos.top - y) * scale + halfLeading + ascent
        : (block.rect.top - y) * scale + index * lineBox + halfLeading + ascent;
      target.fillText(line, (lineLeft - x) * scale, baseline);
    });
  }

  for (const block of blocks) {
    drawBlock(ctx, block);
    if (block.detail) drawBlock(detailCtx, block);
  }

  const count = width * height;

  function sdfFrom(target: CanvasRenderingContext2D): Uint8Array {
    const alpha = target.getImageData(0, 0, width, height).data;
    const outside = new Float32Array(count);
    const inside = new Float32Array(count);
    const infinity = 1e6;
    for (let i = 0; i < count; i++) {
      const solid = alpha[i * 4 + 3] > 127;
      outside[i] = solid ? 0 : infinity;
      inside[i] = solid ? infinity : 0;
    }
    chamfer(outside, width, height);
    chamfer(inside, width, height);

    const data = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      const solid = alpha[i * 4 + 3] > 127;
      const distance = (solid ? -(inside[i] - 0.5) : outside[i] - 0.5) / scale;
      const normalized = Math.max(0, Math.min(1, distance / (MAX_DISTANCE * 2) + 0.5));
      data[i] = Math.round(normalized * 255);
    }
    return data;
  }

  const red = sdfFrom(ctx);
  const green = sdfFrom(detailCtx);
  const data = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    data[i * 4] = red[i];
    data[i * 4 + 1] = green[i];
    data[i * 4 + 2] = 0;
    data[i * 4 + 3] = 255;
  }

  const texture = gl.createTexture();
  if (!texture) return;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  return { texture, region: [x, y, cssWidth, cssHeight], edgePad: pad };
}

function render(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, title: HTMLHeadingElement, extras: HTMLElement[], palette: number[]) {
  const program = createProgram(gl);
  if (!program) return;
  gl.useProgram(program);

  const uSdf = gl.getUniformLocation(program, 'sdf');
  const uResolution = gl.getUniformLocation(program, 'resolution');
  const uPixelRatio = gl.getUniformLocation(program, 'pixelRatio');
  const uRegion = gl.getUniformLocation(program, 'region');
  const uEdgePad = gl.getUniformLocation(program, 'edgePad');
  const uTime = gl.getUniformLocation(program, 'time');
  gl.uniform3fv(gl.getUniformLocation(program, 'dye'), palette.slice(0, 3));
  gl.uniform3fv(gl.getUniformLocation(program, 'highlight'), palette.slice(3));
  gl.uniform1i(uSdf, 0);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let map: TitleMap | undefined;
  let disposed = false;
  let version = 0;
  let frame = 0;
  let buildFrame = 0;
  let lastDraw = 0;
  let cleared = true;
  const start = performance.now();

  const draw = (now: number) => {
    if (!title.classList.contains('visible')) {
      if (!cleared) {
        gl.clear(gl.COLOR_BUFFER_BIT);
        cleared = true;
      }
      return;
    }
    cleared = false;
    if (!map) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, map.texture);
    gl.uniform4f(uRegion, ...map.region);
    gl.uniform1f(uEdgePad, map.edgePad);
    gl.uniform1f(uTime, reduced.matches ? 0 : (now - start) / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  async function buildMap() {
    const id = ++version;
    const style = getComputedStyle(title);
    try {
      await document.fonts.load(`${style.fontStyle} ${style.fontWeight} 16px ${style.fontFamily}`);
    } catch {
      // Fall back to the current face if the font loader rejects a shorthand.
    }
    await document.fonts.ready;
    if (disposed || id !== version) return;
    const next = createTitleMap(gl, title, extras);
    if (disposed || id !== version) {
      if (next) gl.deleteTexture(next.texture);
      return;
    }
    if (map) gl.deleteTexture(map.texture);
    map = next;
    if (!map) gl.clear(gl.COLOR_BUFFER_BIT);
  }

  function scheduleMap() {
    cancelAnimationFrame(buildFrame);
    buildFrame = requestAnimationFrame(() => { void buildMap(); });
  }

  function animate(now: number) {
    // The light moves slowly; thinning the redraw rate keeps mobile GPU load low.
    if (now - lastDraw >= 1000 / 30 - 1) {
      draw(now);
      lastDraw = now;
    }
    frame = requestAnimationFrame(animate);
  }

  function resizeCanvas() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const scale = Math.min(1.5, Math.sqrt(900_000 / (width * height)));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uResolution, width, height);
    gl.uniform1f(uPixelRatio, canvas.width / width);
    cleared = false;
    draw(performance.now());
  }

  const canvasObserver = new ResizeObserver(resizeCanvas);
  const titleObserver = new ResizeObserver(scheduleMap);
  canvasObserver.observe(canvas);
  titleObserver.observe(title);
  for (const extra of extras) titleObserver.observe(extra);
  window.addEventListener('resize', scheduleMap);
  reduced.addEventListener('change', scheduleMap);
  scheduleMap();
  resizeCanvas();
  frame = requestAnimationFrame(animate);

  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    cancelAnimationFrame(buildFrame);
    canvasObserver.disconnect();
    titleObserver.disconnect();
    window.removeEventListener('resize', scheduleMap);
    reduced.removeEventListener('change', scheduleMap);
    if (map) gl.deleteTexture(map.texture);
    gl.deleteProgram(program);
  };
}

export function titleLayer(canvas: HTMLCanvasElement, heading: HTMLHeadingElement, palette: number[]) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false });
  if (!gl) return;

  const extras = Array.from(heading.parentElement?.querySelectorAll<HTMLElement>('[data-title-block]') ?? []);
  let stop = render(canvas, gl, heading, extras, palette);
  if (!stop) return;
  const lost = (event: Event) => {
    event.preventDefault();
    stop?.();
    stop = undefined;
  };
  const restore = () => { stop = render(canvas, gl, heading, extras, palette); };
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restore);
  return () => {
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.removeEventListener('webglcontextrestored', restore);
    stop?.();
  };
}
