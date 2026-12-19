/// <reference types="vite/client" />
import fragment from './light.frag?raw';
import { bands } from './music';
import { getQuality, subscribeQuality } from './quality';
import { subscribeFrame } from './scheduler';

// One full-screen triangle for the grayscale paper/wave layer.
const vertex = `#version 300 es\nvoid main() {\n  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);\n  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);\n}`;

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
  console.warn('Paper layer unavailable:', gl.getProgramInfoLog(program));
  gl.deleteProgram(program);
}

function render(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
  const program = createProgram(gl);
  if (!program) return;
  gl.useProgram(program);
  const uResolution = gl.getUniformLocation(program, 'resolution');
  const uPixelRatio = gl.getUniformLocation(program, 'pixelRatio');
  const uTime = gl.getUniformLocation(program, 'time');
  const uBass = gl.getUniformLocation(program, 'bass');
  const uMid = gl.getUniformLocation(program, 'mid');
  const uHigh = gl.getUniformLocation(program, 'high');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const start = performance.now();
  let disposed = false;
  let ready = false;
  let stopFrame: (() => void) | undefined;
  let cssWidth = 0, cssHeight = 0, pixelWidth = 0, pixelHeight = 0;

  const draw = (now: number) => {
    if (disposed) return;
    const still = reduced.matches;
    gl.uniform1f(uTime, still ? 0 : (now - start) / 1000);
    gl.uniform1f(uBass, still ? 0 : bands.bass);
    gl.uniform1f(uMid, still ? 0 : bands.mid);
    gl.uniform1f(uHigh, still ? 0 : bands.high);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const resize = () => {
    if (disposed) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const profile = getQuality();
    const scale = Math.min(1.5, Math.sqrt(profile.pixels.light / (width * height)));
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
    }
    draw(performance.now());
  };

  function syncLoop() {
    if (disposed) return;
    if (reduced.matches) {
      stopFrame?.();
      stopFrame = undefined;
    } else if (!stopFrame) {
      stopFrame = subscribeFrame(draw, () => getQuality().fps.light);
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

  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);

  const canvasObserver = new ResizeObserver(resize);
  canvasObserver.observe(canvas);
  reduced.addEventListener('change', onReducedChange);
  const unsubscribeQuality = subscribeQuality(resize);
  ready = true;
  resize();
  syncLoop();

  return () => {
    disposed = true;
    stopFrame?.();
    stopFrame = undefined;
    unsubscribeQuality();
    canvasObserver.disconnect();
    reduced.removeEventListener('change', onReducedChange);
    gl.deleteProgram(program);
  };
}

export function light(canvas: HTMLCanvasElement) {
  if (!CSS.supports('mix-blend-mode', 'screen')) return;
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
  if (!gl) return;

  canvas.style.mixBlendMode = 'screen';
  let stop = render(canvas, gl);
  if (!stop) {
    canvas.style.removeProperty('mix-blend-mode');
    return;
  }
  const lost = (event: Event) => {
    event.preventDefault();
    stop?.();
    stop = undefined;
  };
  const restore = () => { stop = render(canvas, gl); };
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restore);
  return () => {
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.removeEventListener('webglcontextrestored', restore);
    stop?.();
    canvas.style.removeProperty('mix-blend-mode');
  };
}
