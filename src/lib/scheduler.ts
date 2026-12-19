import { sampleQualityFrame } from './quality';

type FrameCallback = (now: number) => void;
type FrameRate = number | (() => number);
type FrameTask = { draw: FrameCallback; fps: FrameRate; last: number };

const tasks = new Set<FrameTask>();
let raf = 0;
let lastFrame = 0;
let listening = false;

function visible(): boolean {
  return typeof document === 'undefined' || !document.hidden;
}

function intervalFor(task: FrameTask): number {
  const value = typeof task.fps === 'function' ? task.fps() : task.fps;
  const fps = Number.isFinite(value) && value > 0 ? value : 60;
  return 1000 / fps;
}

function resetTasks(): void {
  for (const task of tasks) task.last = 0;
}

function stop(): void {
  if (raf) {
    cancelAnimationFrame(raf);
    raf = 0;
  }
  lastFrame = 0;
}

function start(): void {
  if (raf || !visible() || tasks.size === 0 || typeof requestAnimationFrame === 'undefined') return;
  raf = requestAnimationFrame(loop);
}

function loop(now: number): void {
  raf = 0;
  if (!visible() || tasks.size === 0) {
    lastFrame = 0;
    return;
  }
  if (lastFrame) {
    const delta = now - lastFrame;
    if (delta > 0 && delta < 1000) sampleQualityFrame(delta);
  }
  lastFrame = now;
  for (const task of tasks) {
    const interval = intervalFor(task);
    if (!task.last || now - task.last >= interval - 1) {
      task.last = now;
      task.draw(now);
    }
  }
  if (tasks.size && visible()) raf = requestAnimationFrame(loop);
  else lastFrame = 0;
}

function onVisibility(): void {
  if (typeof document === 'undefined') return;
  if (document.hidden) {
    stop();
    resetTasks();
  } else {
    resetTasks();
    start();
  }
}

function bindVisibility(): void {
  if (listening || typeof document === 'undefined') return;
  document.addEventListener('visibilitychange', onVisibility);
  listening = true;
}

function unbindVisibility(): void {
  if (!listening || typeof document === 'undefined') return;
  document.removeEventListener('visibilitychange', onVisibility);
  listening = false;
}

export function subscribeFrame(draw: FrameCallback, fps: FrameRate): () => void {
  const task: FrameTask = { draw, fps, last: 0 };
  tasks.add(task);
  bindVisibility();
  if (visible()) start();
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    tasks.delete(task);
    if (tasks.size === 0) {
      stop();
      unbindVisibility();
    }
  };
}
