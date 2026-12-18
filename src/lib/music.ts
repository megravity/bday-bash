type Cleanup = () => void;
export type Soundtrack = { destroy: Cleanup; setMuted: (muted: boolean) => void };

type CellBand = {
  node: HTMLElement;
  lo: number;
  hi: number;
  fast: number;
  slow: number;
  peak: number;
  value: number;
  tone: number;
  hold: number;
  gx: number;
  gy: number;
  dip: number;
};

// Live spectrum analysis: no precomputed beats, just what the analyser hears.
export function soundtrack(audio: HTMLAudioElement): Soundtrack {
  const events = new AbortController();
  const unlock = new AbortController();
  const { signal } = events;
  const root = document.documentElement;
  let frame = 0;
  let last = 0;
  let context: AudioContext | undefined;
  let source: MediaElementAudioSourceNode | undefined;
  let analyser: AnalyserNode | undefined;
  let outputGain: GainNode | undefined;
  let bins: Uint8Array<ArrayBuffer> | undefined;

  let bass = 0;
  let mid = 0;
  let high = 0;
  let fastBass = 0;
  let slowBass = 0;
  let fastMid = 0;
  let slowMid = 0;
  let fastHigh = 0;
  let slowHigh = 0;
  let primed = false;
  let axisClock = 0;

  const dots = document.querySelector<HTMLElement>('.dots');
  const cells = Array.from(document.querySelectorAll<HTMLElement>('.dots > span'));
  // Spread 24 logarithmically spaced bands across the grid in a coprime order,
  // so low, mid and high frequencies appear in every row instead of one corner.
  const cellBands: CellBand[] = cells.map((node, index) => {
    const bandIndex = (index * 7) % Math.max(1, cells.length);
    const step = bandIndex / Math.max(1, cells.length);
    const lo = 38 * Math.pow(9000 / 38, step);
    const hi = 38 * Math.pow(9000 / 38, (bandIndex + 1) / Math.max(1, cells.length));
    return { node, lo, hi, fast: 0, slow: 0, peak: 0, value: 0, tone: step, hold: 0, gx: 0, gy: 0, dip: 0 };
  });

  audio.volume = 0.65;

  try {
    context = new AudioContext();
    source = context.createMediaElementSource(audio);
    analyser = context.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0.55;
    analyser.minDecibels = -85;
    analyser.maxDecibels = -15;
    source.connect(analyser);
    outputGain = context.createGain();
    outputGain.gain.value = 1;
    analyser.connect(outputGain);
    outputGain.connect(context.destination);
    bins = new Uint8Array(analyser.frequencyBinCount);
  } catch {
    analyser = undefined;
  }

  const approach = (current: number, target: number, tau: number, dt: number) =>
    current + (target - current) * (1 - Math.exp(-dt / tau));
  const clamp = (value: number) => Math.max(0, Math.min(1, value));

  function setBands() {
    root.style.setProperty('--bass', bass.toFixed(3));
    root.style.setProperty('--mid', mid.toFixed(3));
    root.style.setProperty('--high', high.toFixed(3));
  }

  function resetGlitch(cell: CellBand) {
    cell.gx = cell.gy = cell.dip = 0;
    cell.node.classList.remove('glitching');
    cell.node.style.setProperty('--gx', '0');
    cell.node.style.setProperty('--gy', '0');
    cell.node.style.setProperty('--dip', '0');
    cell.node.style.removeProperty('--cut-a');
    cell.node.style.removeProperty('--cut-b');
    cell.node.style.removeProperty('--slice-shift');
    cell.node.style.removeProperty('--slice-show');
  }

  function clearCells() {
    for (const cell of cellBands) {
      cell.value = 0;
      cell.peak = 0;
      cell.hold = 0;
      cell.node.style.removeProperty('font-variation-settings');
      resetGlitch(cell);
    }
  }

  function axes(value: string) {
    const read = (name: string) => {
      const match = value.match(new RegExp(`["']${name}["']\\s+([-\\d.e+]+)`));
      return match ? Number(match[1]) : undefined;
    };
    return { crsv: read('CRSV') ?? 0.5, slnt: read('slnt') ?? -4, elsh: read('ELSH') ?? 70, elxp: read('ELXP') ?? 5, wght: read('wght') ?? 160 };
  }

  // Each cell reads the ambient suspended font settings, then adds its own
  // spectral response: lows weight the 30, highs stretch and shape it.
  function updateCellAxes() {
    if (!dots) return;
    const base = axes(getComputedStyle(dots).fontVariationSettings);
    for (const cell of cellBands) {
      const energy = cell.value;
      const tone = cell.tone;
      const wght = Math.max(100, Math.min(900, base.wght + energy * (200 - 90 * tone)));
      const elsh = Math.max(0, Math.min(100, base.elsh + energy * (14 + 16 * tone)));
      const elxp = Math.max(0, Math.min(100, base.elxp + energy * (6 + 28 * Math.max(0, tone - 0.3))));
      const slnt = Math.max(-8, Math.min(0, base.slnt + (energy - 0.08) * (-2 + 3.4 * tone)));
      cell.node.style.fontVariationSettings =
        `'CRSV' ${base.crsv}, 'slnt' ${slnt.toFixed(2)}, 'ELSH' ${elsh.toFixed(1)}, 'ELXP' ${elxp.toFixed(1)}, 'wght' ${wght.toFixed(1)}`;
    }
  }

  function band(lo: number, hi: number) {
    if (!analyser || !bins || !context) return 0;
    const nyquist = context.sampleRate / 2;
    const first = Math.max(1, Math.floor((lo / nyquist) * bins.length));
    const lastBin = Math.max(first + 1, Math.min(bins.length, Math.ceil((hi / nyquist) * bins.length)));
    let sum = 0;
    for (let i = first; i < lastBin; i++) sum += bins[i];
    return sum / ((lastBin - first) * 255);
  }

  function tick(now: number) {
    frame = 0;
    if (audio.paused || audio.ended) {
      bass = mid = high = 0;
      setBands();
      clearCells();
      return;
    }
    if (!analyser || !bins || !context || context.state !== 'running') {
      if (context && context.state === 'suspended') void context.resume().catch(() => {});
      frame = requestAnimationFrame(tick);
      return;
    }

    analyser.getByteFrequencyData(bins);
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;

    const rawBass = band(32, 150);
    const rawMid = band(220, 1800);
    const rawHigh = band(2500, 9000);

    if (!primed) {
      fastBass = slowBass = rawBass;
      fastMid = slowMid = rawMid;
      fastHigh = slowHigh = rawHigh;
      for (const cell of cellBands) {
        const raw = band(cell.lo, cell.hi);
        cell.fast = cell.slow = raw;
        cell.peak = 0;
      }
      axisClock = 1;
      primed = true;
    }

    fastBass = approach(fastBass, rawBass, 0.045, dt);
    slowBass = approach(slowBass, rawBass, 0.55, dt);
    fastMid = approach(fastMid, rawMid, 0.055, dt);
    slowMid = approach(slowMid, rawMid, 0.4, dt);
    fastHigh = approach(fastHigh, rawHigh, 0.05, dt);
    slowHigh = approach(slowHigh, rawHigh, 0.36, dt);

    const targetBass = clamp(0.14 + (fastBass - slowBass) * 8.0);
    const targetMid = clamp(0.16 + (fastMid - slowMid) * 4.5);
    const targetHigh = clamp(0.14 + (fastHigh - slowHigh) * 6.0);
    bass = approach(bass, targetBass, targetBass > bass ? 0.035 : 0.16, dt);
    mid = approach(mid, targetMid, targetMid > mid ? 0.035 : 0.16, dt);
    high = approach(high, targetHigh, targetHigh > high ? 0.035 : 0.16, dt);
    setBands();

    for (const cell of cellBands) {
      const raw = band(cell.lo, cell.hi);
      cell.fast = approach(cell.fast, raw, 0.045, dt);
      cell.slow = approach(cell.slow, raw, 0.5, dt);
      const rise = Math.max(0, cell.fast - cell.slow);
      cell.peak = Math.max(rise, cell.peak * 0.9975);
      const floor = Math.max(0.0015, cell.slow * 0.04);
      const target = 0.05 + 0.95 * Math.min(1, rise / Math.max(cell.peak, floor));
      cell.value = approach(cell.value, target, target > cell.value ? 0.035 : 0.16, dt);

      // A hot band occasionally snaps a 30 out of alignment for a few frames,
      // then drops it back to rest. This is a digital glitch, not a scale pulse.
      cell.hold = Math.max(0, cell.hold - dt);
      if (cell.hold <= 0) {
        const energy = cell.value;
        if (energy > 0.28 && Math.random() < dt * energy * energy * 4.0) {
          const roll = Math.random();
          cell.node.classList.remove('glitching');
          cell.node.style.removeProperty('--cut-a');
          cell.node.style.removeProperty('--cut-b');
          cell.node.style.removeProperty('--slice-shift');
          cell.node.style.removeProperty('--slice-show');
          cell.gx = cell.gy = cell.dip = 0;

          if (roll < 0.8) {
            // Most hits excise a slice from the middle of one 30. Half of those
            // disappear outright; the rest are repeated, displaced like a torn line.
            const a = 8 + Math.random() * 64;
            const b = Math.min(94, a + 9 + Math.random() * 25);
            const redraw = roll >= 0.34;
            cell.node.classList.add('glitching');
            cell.node.style.setProperty('--cut-a', `${a.toFixed(1)}%`);
            cell.node.style.setProperty('--cut-b', `${b.toFixed(1)}%`);
            cell.node.style.setProperty('--slice-show', redraw ? '1' : '0');
            if (redraw) {
              const shift = Math.round((Math.random() * 2 - 1) * (3 + energy * 9));
              cell.node.style.setProperty('--slice-shift', String(shift || 3));
            }
            cell.dip = Math.random() < 0.2 ? (0.1 + Math.random() * 0.35) : 0;
            cell.node.style.setProperty('--dip', cell.dip.toFixed(2));
            cell.hold = 0.06 + Math.random() * 0.09;
          } else {
            cell.gx = Math.round((Math.random() * 2 - 1) * (1 + energy * 5));
            if (cell.gx === 0) cell.gx = 1;
            cell.gy = Math.random() < 0.18 ? Math.round((Math.random() * 2 - 1) * (1 + energy * 2.5)) : 0;
            cell.dip = Math.random() < 0.3 ? (0.12 + Math.random() * 0.42) * Math.min(1, energy + 0.25) : 0;
            cell.node.style.setProperty('--gx', String(cell.gx));
            cell.node.style.setProperty('--gy', String(cell.gy));
            cell.node.style.setProperty('--dip', cell.dip.toFixed(2));
            cell.hold = 0.055 + Math.random() * 0.085;
          }
        } else if (cell.gx || cell.gy || cell.dip || cell.node.classList.contains('glitching')) {
          resetGlitch(cell);
        }
      }
    }

    axisClock += dt;
    if (axisClock >= 1 / 30) {
      axisClock = 0;
      updateCellAxes();
    }

    frame = requestAnimationFrame(tick);
  }

  function start() {
    if (audio.paused) return;
    last = 0;
    primed = false;
    if (!frame) frame = requestAnimationFrame(tick);
  }

  audio.addEventListener('play', start, { signal });
  audio.addEventListener('playing', start, { signal });
  audio.addEventListener('pause', () => {
    cancelAnimationFrame(frame);
    frame = 0;
    bass = mid = high = 0;
    setBands();
    clearCells();
  }, { signal });

  const tryPlay = () => {
    void context?.resume();
    void audio.play().then(() => unlock.abort()).catch(() => {});
  };
  const firstGesture = ['pointerdown', 'keydown', 'touchstart'] as const;
  for (const name of firstGesture) {
    window.addEventListener(name, tryPlay, { signal: unlock.signal, passive: true });
  }
  void context?.resume();
  void audio.play().then(() => unlock.abort()).catch(() => {});

  const setMuted = (muted: boolean) => {
    if (outputGain && context) {
      // The gain sits after the analyser: analysis continues while speakers go silent.
      outputGain.gain.setTargetAtTime(muted ? 0 : 1, context.currentTime, 0.012);
    } else {
      audio.muted = muted;
    }
  };

  const destroy = () => {
    events.abort();
    unlock.abort();
    cancelAnimationFrame(frame);
    frame = 0;
    audio.pause();
    source?.disconnect();
    analyser?.disconnect();
    outputGain?.disconnect();
    void context?.close();
    for (const cell of cellBands) {
      cell.node.style.removeProperty('font-variation-settings');
      resetGlitch(cell);
    }
    root.style.removeProperty('--bass');
    root.style.removeProperty('--mid');
    root.style.removeProperty('--high');
  };

  return { destroy, setMuted };
}
