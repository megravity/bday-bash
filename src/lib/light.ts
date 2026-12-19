/// <reference types="vite/client" />
import fragment from './light.frag?raw';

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
  const uAvoid = gl.getUniformLocation(program, 'avoid[0]');
  const uAvoidCount = gl.getUniformLocation(program, 'avoidCount');
  const avoidZones = Array.from(document.querySelectorAll<HTMLElement>('.masthead h1, .masthead [data-title-block]'));
  const avoidData = new Float32Array(16);
  let avoidCount = 0;
  const updateAvoid = () => {
    let count = 0;
    for (const zone of avoidZones) {
      if (count >= 4) break;
      const rect = zone.getBoundingClientRect();
      if (!(rect.width > 0 && rect.height > 0)) continue;
      const base = count * 4;
      avoidData[base] = rect.left;
      avoidData[base + 1] = rect.top;
      avoidData[base + 2] = rect.right;
      avoidData[base + 3] = rect.bottom;
      count++;
    }
    avoidCount = count;
  };
  const zoneObserver = new ResizeObserver(updateAvoid);
  for (const zone of avoidZones) zoneObserver.observe(zone);
  window.addEventListener('resize', updateAvoid);
  void document.fonts.ready.then(updateAvoid);
  updateAvoid();
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const root = document.documentElement;
  const start = performance.now();
  let frame = 0;
  let lastDraw = 0;

  const draw = (now: number) => {
    gl.useProgram(program);
    gl.uniform1f(uTime, reduced.matches ? 0 : (now - start) / 1000);
    const style = getComputedStyle(root);
    const band = (name: string) => reduced.matches ? 0 : (parseFloat(style.getPropertyValue(name)) || 0);
    gl.uniform1f(uBass, band('--bass'));
    gl.uniform1f(uMid, band('--mid'));
    gl.uniform1f(uHigh, band('--high'));
    gl.uniform4fv(uAvoid, avoidData);
    gl.uniform1i(uAvoidCount, avoidCount);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  function animate(now: number) {
    if (now - lastDraw >= 1000 / 30 - 1) {
      draw(now);
      lastDraw = now;
    }
    frame = requestAnimationFrame(animate);
  }

  const resize = () => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const scale = Math.min(1.5, Math.sqrt(800_000 / (width * height)));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uResolution, width, height);
    gl.uniform1f(uPixelRatio, canvas.width / width);
    cancelAnimationFrame(frame);
    draw(performance.now());
    if (!reduced.matches) frame = requestAnimationFrame(animate);
  };

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  reduced.addEventListener('change', resize);
  resize();

  return () => {
    observer.disconnect();
    zoneObserver.disconnect();
    window.removeEventListener('resize', updateAvoid);
    reduced.removeEventListener('change', resize);
    cancelAnimationFrame(frame);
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
