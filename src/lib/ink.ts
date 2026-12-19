/// <reference types="vite/client" />
import fragment from './ink.frag?raw';
import { light } from './light';
import { bands } from './music';
import { getQuality, subscribeQuality } from './quality';
import { subscribeFrame } from './scheduler';
import { titleLayer } from './title';

// One full-screen triangle, no vertex buffers. The shader uses top-left coordinates.
const vertex = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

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
  console.warn('Ink shader unavailable:', gl.getProgramInfoLog(program));
  gl.deleteProgram(program);
}

// Two inks plus the original white paper. Keep the colour in the moving ink field.
const palettes = [
  [0.14, 0.24, 1, 0.18, 0.94, 1], // cobalt / cyan
  [1, 0.12, 0.22, 1, 0.76, 0.12], // vermilion / amber
  [0.56, 0.22, 1, 1, 0.39, 0.84], // violet / pink
  [0.02, 0.65, 0.54, 0.74, 1, 0.16] // jade / lime
];

function variant() {
  const random = (min: number, max: number) => min + Math.random() * (max - min);
  return {
    palette: palettes[Math.floor(Math.random() * palettes.length)],
    seed: random(0, 100),
    pitch: random(0.8, 1.25),
    slant: random(-0.4, 0.4),
    speed: random(0.75, 1.35),
    start: performance.now()
  };
}

function render(
  canvas: HTMLCanvasElement,
  gl: WebGL2RenderingContext,
  digits: HTMLSpanElement,
  title: HTMLHeadingElement,
  style: ReturnType<typeof variant>
) {
  const program = createProgram(gl);
  if (!program) return;

  gl.useProgram(program);
  const size = gl.getUniformLocation(program, 'size');
  const titleBox = gl.getUniformLocation(program, 'titleBox');
  const time = gl.getUniformLocation(program, 'time');
  const axes = gl.getUniformLocation(program, 'axes');
  const travel = gl.getUniformLocation(program, 'travel');
  const uBass = gl.getUniformLocation(program, 'bass');
  const uMid = gl.getUniformLocation(program, 'mid');
  const uHigh = gl.getUniformLocation(program, 'high');
  gl.uniform3fv(gl.getUniformLocation(program, 'dye'), style.palette.slice(0, 3));
  gl.uniform3fv(gl.getUniformLocation(program, 'highlight'), style.palette.slice(3));
  gl.uniform1f(gl.getUniformLocation(program, 'seed'), style.seed);
  gl.uniform2f(gl.getUniformLocation(program, 'hatch'), style.pitch, style.slant);

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const type = getComputedStyle(digits);
  let disposed = false;
  let stopFrame: (() => void) | undefined;
  let lastDraw = 0;
  let velocityX = 0, velocityY = 0;
  let travelX = 0, travelY = 0;
  let cachedSettings = '';
  let axisShape = 0.92, axisExpansion = 0, axisWeight = 0;
  let cssWidth = 0, cssHeight = 0, pixelWidth = 0, pixelHeight = 0;

  const updateTitleBox = () => {
    if (disposed) return;
    if (title.classList.contains('visible')) {
      const box = title.getBoundingClientRect();
      gl.uniform4f(titleBox, box.left + box.width / 2, box.top + box.height / 2, box.width / 2, box.height / 2);
    } else {
      // Park the field outside the canvas during the intro.
      gl.uniform4f(titleBox, -1, -1, 0, 1);
    }
  };

  const draw = (now: number) => {
    if (disposed) return;
    // Sample the browser's interpolated axes, including its easing and any intro skip.
    const settings = type.fontVariationSettings;
    if (settings !== cachedSettings) {
      cachedSettings = settings;
      const shape = Number(settings.match(/["']ELSH["']\s+([\d.e+-]+)/)?.[1] ?? 92);
      const expansion = Number(settings.match(/["']ELXP["']\s+([\d.e+-]+)/)?.[1] ?? 0);
      const weight = Number(settings.match(/["']wght["']\s+([\d.e+-]+)/)?.[1] ?? 100);
      axisShape = shape / 100;
      axisExpansion = expansion / 100;
      axisWeight = Math.sqrt((weight - 100) / 800);
    }
    gl.uniform3f(axes, axisShape, axisExpansion, axisWeight);

    // Input steers the current, not the position. Cap elapsed time after tab suspension.
    const still = reduced.matches;
    const dt = still ? 0 : Math.min(lastDraw ? (now - lastDraw) / 1000 : 0, 0.1);
    if (still) {
      velocityX = velocityY = 0;
    } else {
      const ease = 1 - Math.exp(-dt / 0.24);
      const speed = 0.24; // viewport lengths per second at full tilt
      const tiltX = Number(type.getPropertyValue('--tilt-x')) || 0;
      const tiltY = Number(type.getPropertyValue('--tilt-y')) || 0;
      velocityX += (tiltX * speed - velocityX) * ease;
      velocityY += (tiltY * speed - velocityY) * ease;
      travelX += velocityX * dt;
      travelY += velocityY * dt;
    }
    gl.uniform2f(travel, travelX, travelY);
    gl.uniform1f(uBass, still ? 0 : bands.bass);
    gl.uniform1f(uMid, still ? 0 : bands.mid);
    gl.uniform1f(uHigh, still ? 0 : bands.high);
    gl.uniform1f(time, still ? 0 : (now - style.start) * style.speed / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    lastDraw = now;
  };

  const resize = () => {
    if (disposed) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const profile = getQuality();
    const scale = Math.min(devicePixelRatio, 2, Math.sqrt(profile.pixels.ink / (width * height)));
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
      gl.uniform2f(size, width, height);
    }
    updateTitleBox();
    draw(performance.now());
  };

  function syncLoop() {
    if (disposed) return;
    if (reduced.matches) {
      stopFrame?.();
      stopFrame = undefined;
    } else if (!stopFrame) {
      stopFrame = subscribeFrame(draw, () => getQuality().fps.ink);
    }
  }

  const onTitleChange = () => {
    updateTitleBox();
    draw(performance.now());
  };

  const onReducedChange = () => {
    if (disposed) return;
    if (reduced.matches) {
      velocityX = velocityY = 0;
      stopFrame?.();
      stopFrame = undefined;
    } else {
      syncLoop();
    }
    draw(performance.now());
  };

  const canvasObserver = new ResizeObserver(resize);
  canvasObserver.observe(canvas);
  const titleObserver = new ResizeObserver(onTitleChange);
  titleObserver.observe(title);
  canvas.addEventListener('titlechange', onTitleChange);
  reduced.addEventListener('change', onReducedChange);
  const unsubscribeQuality = subscribeQuality(resize);
  resize();
  syncLoop();

  return () => {
    disposed = true;
    stopFrame?.();
    stopFrame = undefined;
    unsubscribeQuality();
    canvasObserver.disconnect();
    titleObserver.disconnect();
    canvas.removeEventListener('titlechange', onTitleChange);
    reduced.removeEventListener('change', onReducedChange);
    gl.deleteProgram(program);
  };
}

export function ink(canvas: HTMLCanvasElement, lightCanvas: HTMLCanvasElement, titleCanvas: HTMLCanvasElement, digits: HTMLSpanElement, title: HTMLHeadingElement) {
  if (!CSS.supports('mix-blend-mode', 'multiply')) return;
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false });
  if (!gl) return;

  // A mobile browser can reclaim the context while the tab is in the background.
  const style = variant();
  const stopLight = light(lightCanvas);
  const stopTitle = titleLayer(titleCanvas, title, style.palette);
  let stop = render(canvas, gl, digits, title, style);
  const lost = (event: Event) => {
    event.preventDefault();
    stop?.();
    stop = undefined;
  };
  const restore = () => { stop = render(canvas, gl, digits, title, style); };

  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restore);
  return () => {
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.removeEventListener('webglcontextrestored', restore);
    stop?.();
    stopLight?.();
    stopTitle?.();
  };
}
