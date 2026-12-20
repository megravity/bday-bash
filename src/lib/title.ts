/// <reference types="vite/client" />
import fragment from './title.frag?raw';
import { getQuality } from './quality';
import { subscribeFrame } from './scheduler';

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
async function chamfer(dist: Float32Array, width: number, height: number, yieldIfBusy: () => Promise<void> | undefined) {
  for (let y = 0; y < height; y++) {
    if (y % 32 === 0) {
      const pause = yieldIfBusy();
      if (pause) await pause;
    }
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
    if (y % 32 === 0) {
      const pause = yieldIfBusy();
      if (pause) await pause;
    }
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
type TitleMap = { texture: WebGLTexture; region: [number, number, number, number]; edgePad: number; caption: [number, number] };

async function createTitleMap(gl: WebGL2RenderingContext, title: HTMLHeadingElement, extras: HTMLElement[], disposed: () => boolean): Promise<TitleMap | undefined> {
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

  let caption: [number, number] = [0, 1];
  for (const extra of extras) {
    const rect = extra.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) continue;
    if (extra.hasAttribute('data-caption')) caption = [rect.top, Number(getComputedStyle(extra).opacity)];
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
  const mapPixels = getQuality().tier === 'efficient' ? 800_000 : 1_600_000;
  const scale = Math.min(2, Math.sqrt(mapPixels / (cssWidth * cssHeight)));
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
  if (!ctx || !detailCtx) {
    if (ctx) ctx.canvas.width = 0;
    if (detailCtx) detailCtx.canvas.width = 0;
    return;
  }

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

  // Share scratch buffers across masks and yield between short batches so the
  // intro and the skip button stay responsive even on slower phones.
  const outside = new Float32Array(count);
  const inside = new Float32Array(count);
  const data = new Uint8Array(count * 2);
  let deadline = performance.now() + 5;
  function yieldIfBusy() {
    if (performance.now() < deadline) return;
    return new Promise<void>(resolve => setTimeout(() => {
      deadline = performance.now() + 5;
      resolve();
    }, 0));
  }

  async function writeChannel(target: CanvasRenderingContext2D, channel: number) {
    const alpha = target.getImageData(0, 0, width, height).data;
    // Release the backing store before the distance passes yield to the browser.
    target.canvas.width = 0;
    for (let i = 0; i < count; i++) {
      const solid = alpha[i * 4 + 3] > 127;
      outside[i] = solid ? 0 : 1e6;
      inside[i] = solid ? 1e6 : 0;
    }
    await chamfer(outside, width, height, yieldIfBusy);
    if (disposed()) return;
    await chamfer(inside, width, height, yieldIfBusy);
    if (disposed()) return;
    for (let i = 0; i < count; i++) {
      const solid = alpha[i * 4 + 3] > 127;
      const distance = (solid ? -(inside[i] - 0.5) : outside[i] - 0.5) / scale;
      const normalized = Math.max(0, Math.min(1, distance / (MAX_DISTANCE * 2) + 0.5));
      data[i * 2 + channel] = Math.round(normalized * 255);
    }
  }

  try {
    await writeChannel(ctx, 0);
    if (disposed()) return;
    await writeChannel(detailCtx, 1);
  } finally {
    if (ctx.canvas.width) ctx.canvas.width = 0;
    if (detailCtx.canvas.width) detailCtx.canvas.width = 0;
  }
  if (disposed()) return;

  const texture = gl.createTexture();
  if (!texture) return;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, width, height, 0, gl.RG, gl.UNSIGNED_BYTE, data);
  return { texture, region: [x, y, cssWidth, cssHeight], edgePad: pad, caption };
}

function render(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, title: HTMLHeadingElement, extras: HTMLElement[], palette: number[]) {
  const program = createProgram(gl);
  if (!program) return;
  gl.useProgram(program);

  const uSdf = gl.getUniformLocation(program, 'sdf');
  const uResolution = gl.getUniformLocation(program, 'resolution');
  const uPixelRatio = gl.getUniformLocation(program, 'pixelRatio');
  const uRegion = gl.getUniformLocation(program, 'region');
  const uCaption = gl.getUniformLocation(program, 'caption');
  const uEdgePad = gl.getUniformLocation(program, 'edgePad');
  const uHeadingOpacity = gl.getUniformLocation(program, 'headingOpacity');
  const uTime = gl.getUniformLocation(program, 'time');
  gl.uniform3fv(gl.getUniformLocation(program, 'dye'), palette.slice(0, 3));
  gl.uniform3fv(gl.getUniformLocation(program, 'highlight'), palette.slice(3));
  gl.uniform1i(uSdf, 0);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const start = performance.now();
  let map: TitleMap | undefined;
  let disposed = false;
  let stopFrame: (() => void) | undefined;
  let buildFrame = 0;
  let building = false;
  let pendingBuild = false;
  let rasterizing = false;
  let cleared = true;
  let cssWidth = 0, cssHeight = 0, pixelWidth = 0, pixelHeight = 0;

  const bindMap = () => {
    if (!map) return;
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, map.texture);
    gl.uniform4f(uRegion, ...map.region);
    gl.uniform1f(uEdgePad, map.edgePad);
    gl.uniform2f(uCaption, ...map.caption);
  };

  const draw = (now: number) => {
    if (disposed) return;
    if (!map) {
      if (!cleared) {
        gl.clear(gl.COLOR_BUFFER_BIT);
        cleared = true;
      }
      return;
    }
    gl.uniform1f(uTime, reduced.matches ? 0 : (now - start) / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    cleared = false;
  };

  const resizeCanvas = () => {
    if (disposed) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    // Reduce animation frequency under load, not text resolution.
    const canvasPixels = getQuality().tier === 'efficient' ? 900_000 : 2_100_000;
    const scale = Math.min(devicePixelRatio, 2, Math.sqrt(canvasPixels / (width * height)));
    const nextWidth = Math.max(1, Math.round(width * scale));
    const nextHeight = Math.max(1, Math.round(height * scale));
    if (width !== cssWidth || height !== cssHeight || nextWidth !== pixelWidth || nextHeight !== pixelHeight) {
      cssWidth = width;
      cssHeight = height;
      pixelWidth = nextWidth;
      pixelHeight = nextHeight;
      canvas.width = nextWidth;
      canvas.height = nextHeight;
      gl.viewport(0, 0, nextWidth, nextHeight);
      gl.uniform2f(uResolution, width, height);
      gl.uniform1f(uPixelRatio, nextWidth / width);
      cleared = true;
    }
    draw(performance.now());
  };

  async function buildMap() {
    if (disposed || building) return;
    building = true;
    try {
      const style = getComputedStyle(title);
      try {
        await document.fonts.load(`${style.fontStyle} ${style.fontWeight} 16px ${style.fontFamily}`);
      } catch {
        // Fall back to the current face if the font loader rejects a shorthand.
      }
      await document.fonts.ready;
    } catch {
      // Continue with whatever face the browser has.
    }
    if (disposed) {
      building = false;
      return;
    }
    rasterizing = true;
    const next = await createTitleMap(gl, title, extras, () => disposed);
    rasterizing = false;
    if (disposed) {
      if (next) gl.deleteTexture(next.texture);
      building = false;
      return;
    }
    if (map) gl.deleteTexture(map.texture);
    map = next;
    if (map) {
      bindMap();
      cleared = false;
    } else {
      cleared = true;
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    syncLoop();
    draw(performance.now());
    if (map && !canvas.hasAttribute('data-ready')) canvas.setAttribute('data-ready', '');
    building = false;
    if (pendingBuild) {
      pendingBuild = false;
      scheduleMap();
    }
  }

  function scheduleMap() {
    if (disposed) return;
    if (building) {
      // Before rasterization begins, the pending font wait already covers resize.
      pendingBuild = rasterizing;
      return;
    }
    if (buildFrame) return;
    buildFrame = requestAnimationFrame(() => {
      buildFrame = 0;
      void buildMap();
    });
  }

  function syncLoop() {
    if (disposed) return;
    if (reduced.matches || !map || !title.classList.contains('visible')) {
      stopFrame?.();
      stopFrame = undefined;
    } else if (!stopFrame) {
      stopFrame = subscribeFrame(draw, () => getQuality().fps.title);
    }
  }

  const onReducedChange = () => {
    if (disposed) return;
    if (reduced.matches) {
      stopFrame?.();
      stopFrame = undefined;
    } else {
      syncLoop();
    }
    draw(performance.now());
  };

  const onTitleResize = () => scheduleMap();

  // Prepaint once while transparent; only animate after the intro ends.
  const syncHeading = () => {
    gl.useProgram(program);
    gl.uniform1f(uHeadingOpacity, Number(getComputedStyle(title).opacity));
    syncLoop();
  };
  syncHeading();
  const visibilityObserver = new MutationObserver(syncHeading);
  visibilityObserver.observe(title, { attributes: true, attributeFilter: ['class'] });
  const canvasObserver = new ResizeObserver(resizeCanvas);
  const titleObserver = new ResizeObserver(onTitleResize);
  titleObserver.observe(title);
  for (const extra of extras) titleObserver.observe(extra);
  canvasObserver.observe(canvas);
  window.addEventListener('resize', onTitleResize);
  reduced.addEventListener('change', onReducedChange);
  resizeCanvas();
  scheduleMap();

  return () => {
    disposed = true;
    stopFrame?.();
    stopFrame = undefined;
    if (buildFrame) {
      cancelAnimationFrame(buildFrame);
      buildFrame = 0;
    }
    visibilityObserver.disconnect();
    canvasObserver.disconnect();
    titleObserver.disconnect();
    window.removeEventListener('resize', onTitleResize);
    reduced.removeEventListener('change', onReducedChange);
    if (map) {
      gl.deleteTexture(map.texture);
      map = undefined;
    }
    gl.deleteProgram(program);
  };
}

export function titleLayer(canvas: HTMLCanvasElement, heading: HTMLHeadingElement, palette: number[]) {
  const extras = Array.from(heading.parentElement?.querySelectorAll<HTMLElement>('[data-title-block]') ?? []);
  let gl: WebGL2RenderingContext | undefined;
  let stop: (() => void) | undefined;
  let contextBound = false;
  let disposed = false;


  function ensureContext() {
    if (gl) return gl;
    gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false }) ?? undefined;
    if (gl && !contextBound) {
      canvas.addEventListener('webglcontextlost', lost);
      canvas.addEventListener('webglcontextrestored', restore);
      contextBound = true;
    }
    return gl;
  }

  function start() {
    if (disposed || stop) return;
    const context = ensureContext();
    if (!context) return;
    stop = render(canvas, context, heading, extras, palette);
  }

  function pause() {
    stop?.();
    stop = undefined;
  }

  function lost(event: Event) {
    event.preventDefault();
    pause();
  }

  function restore() {
    start();
  }

  start();

  return () => {
    disposed = true;
    if (contextBound) {
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restore);
      contextBound = false;
    }
    pause();
  };
}
