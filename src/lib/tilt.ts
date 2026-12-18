// Safari requires a user gesture before it will deliver motion events.
type MotionAPI = typeof DeviceMotionEvent & {
  requestPermission?: () => Promise<PermissionState>;
};

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

export function tilt(digits: HTMLSpanElement) {
  const events = new AbortController();
  const { signal } = events;
  let x = 0, y = 0, targetX = 0, targetY = 0;
  let frame = 0, last = 0;

  // Ease toward the input independently of the sensor's sampling rate.
  function update(now: number) {
    const blend = 1 - Math.exp(-Math.max(0, now - last) / 95);
    last = now;
    x += (targetX - x) * blend;
    y += (targetY - y) * blend;
    const settled = Math.abs(targetX - x) + Math.abs(targetY - y) < 0.002;
    if (settled) {
      x = targetX;
      y = targetY;
    }
    digits.style.setProperty('--tilt-x', String(x));
    digits.style.setProperty('--tilt-y', String(y));
    frame = settled ? 0 : requestAnimationFrame(update);
  }

  function aim(horizontal: number, vertical: number) {
    targetX = clamp(horizontal);
    targetY = clamp(vertical);
    if (!frame && (targetX !== x || targetY !== y)) {
      last = performance.now();
      frame = requestAnimationFrame(update);
    }
  }

  let dragging = false;
  function pointer(event: PointerEvent) {
    if (!event.isPrimary) return;
    dragging = event.pointerType === 'touch';
    aim(2 * event.clientX / innerWidth - 1, 2 * event.clientY / innerHeight - 1);
  }

  function reset() {
    dragging = false;
    aim(0, 0);
  }

  window.addEventListener('pointermove', pointer, { signal });
  window.addEventListener('pointerup', (event) => {
    if (event.pointerType === 'touch') reset();
  }, { signal });
  window.addEventListener('pointercancel', reset, { signal });
  document.documentElement.addEventListener('pointerleave', reset, { signal });
  window.addEventListener('blur', reset, { signal });

  let neutral: { angle: number; sign: number; right: number; pitch: number } | undefined;
  function motion(event: DeviceMotionEvent) {
    const g = event.accelerationIncludingGravity;
    if (dragging || !g || g.x == null || g.y == null || g.z == null) return;
    if (Math.hypot(g.x, g.y, g.z) < 1) return;

    // Device axes stay fixed to the phone when the screen rotates.
    const angle = screen.orientation?.angle ?? window.orientation ?? 0;
    const radians = angle * Math.PI / 180;
    const right = g.x * Math.cos(radians) - g.y * Math.sin(radians);
    const up = g.x * Math.sin(radians) + g.y * Math.cos(radians);
    if (!neutral || neutral.angle !== angle) {
      // Browsers disagree on the sign of gravity. Calibrate in the user's grip.
      const sign = Math.sign(Math.abs(up) > Math.abs(g.z) ? up : g.z) || 1;
      neutral = { angle, sign, right, pitch: Math.atan2(sign * up, sign * g.z) };
    }
    const pitch = Math.atan2(neutral.sign * up, neutral.sign * g.z);
    // Ignore sensor noise when the phone is held still.
    const dx = (neutral.right - right) * neutral.sign / 4;
    const dy = (pitch - neutral.pitch) * 2;
    aim(Math.abs(dx) < 0.035 ? 0 : dx, Math.abs(dy) < 0.035 ? 0 : dy);
  }

  const api = window.DeviceMotionEvent as MotionAPI | undefined;
  const listen = () => window.addEventListener('devicemotion', motion, { signal });
  let request: (() => Promise<void>) | undefined;
  if (window.isSecureContext && navigator.maxTouchPoints && api) {
    if (api.requestPermission) {
      request = async () => {
        try {
          if (await api.requestPermission?.() === 'granted') listen();
        } catch {
          // Dragging stays available if the browser blocks motion access.
        }
      };
    } else {
      listen();
    }
  }

  return {
    request,
    destroy() {
      events.abort();
      cancelAnimationFrame(frame);
      digits.style.removeProperty('--tilt-x');
      digits.style.removeProperty('--tilt-y');
    }
  };
}
