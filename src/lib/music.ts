import { subscribeFrame } from './scheduler';

type Cleanup = () => void;
export type Soundtrack = { destroy: Cleanup; setMuted: (muted: boolean, fadeIn?: boolean) => void };
export type BandState = { bass: number; mid: number; high: number };

// Shaders read this object directly instead of going through CSS custom properties.
export const bands: BandState = { bass: 0, mid: 0, high: 0 };

type Range = { first: number; last: number; inv: number };

type CellBand = {
  node: HTMLElement;
  lo: number;
  hi: number;
  range: Range;
  fast: number;
  slow: number;
  peak: number;
  value: number;
  tone: number;
  hold: number;
  gx: number;
  gy: number;
  dip: number;
  cutA: number;
  cutB: number;
  sliceShift: number;
  sliceShow: boolean;
  glitching: boolean;
  fvs: string;
  dirty: boolean;
};

type AudioGraph = {
  context: AudioContext;
  source: MediaElementAudioSourceNode;
  analyser: AnalyserNode;
  outputGain: GainNode;
  bins: Uint8Array<ArrayBuffer>;
  prefix: Float32Array;
};

const AXIS_RE = /["'](CRSV|slnt|ELSH|ELXP|wght)["']\s+([-\d.e+]+)/g;

function axes(value: string) {
  const found: Record<string, number> = {};
  AXIS_RE.lastIndex = 0;
  for (let match = AXIS_RE.exec(value); match; match = AXIS_RE.exec(value)) {
    found[match[1]] = Number(match[2]);
  }
  return {
    crsv: found.CRSV ?? 0.5,
    slnt: found.slnt ?? -4,
    elsh: found.ELSH ?? 70,
    elxp: found.ELXP ?? 5,
    wght: found.wght ?? 160
  };
}

function makeRange(lo: number, hi: number, sampleRate: number, binCount: number): Range {
  const nyquist = sampleRate / 2;
  const first = Math.max(1, Math.min(binCount - 1, Math.floor((lo / nyquist) * binCount)));
  const last = Math.max(first + 1, Math.min(binCount, Math.ceil((hi / nyquist) * binCount)));
  return { first, last, inv: 1 / ((last - first) * 255) };
}

function readRange(range: Range, prefix: Float32Array): number {
  return (prefix[range.last] - prefix[range.first]) * range.inv;
}

const EMPTY_RANGE: Range = { first: 0, last: 0, inv: 0 };

// Live spectrum analysis: no precomputed beats, just what the analyser hears.
export function soundtrack(audio: HTMLAudioElement): Soundtrack {
  const events = new AbortController();
  const unlock = new AbortController();
  const { signal } = events;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let unsubscribeFrame: Cleanup | undefined;
  let disposed = false;
  let last = 0;
  let context: AudioContext | undefined;
  let source: MediaElementAudioSourceNode | undefined;
  let analyser: AnalyserNode | undefined;
  let outputGain: GainNode | undefined;
  let bins: Uint8Array<ArrayBuffer> | undefined;
  let prefix: Float32Array | undefined;
  let graph: AudioGraph | undefined;
  let rangesReady = false;
  let bassRange = EMPTY_RANGE;
  let midRange = EMPTY_RANGE;
  let highRange = EMPTY_RANGE;

  let muted = true;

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
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const axisInterval = 1 / (ios ? 15 : 30);
  let axisClock = 0;

  const dots = document.querySelector<HTMLElement>('.dots');
  let dotsStyle: CSSStyleDeclaration | undefined;
  const cells = Array.from(document.querySelectorAll<HTMLElement>('.dots > span'));
  // Spread 24 logarithmically spaced bands across the grid in a coprime order,
  // so low, mid and high frequencies appear in every row instead of one corner.
  const cellBands: CellBand[] = cells.map((node, index) => {
    const bandIndex = (index * 7) % Math.max(1, cells.length);
    const step = bandIndex / Math.max(1, cells.length);
    const lo = 38 * Math.pow(9000 / 38, step);
    const hi = 38 * Math.pow(9000 / 38, (bandIndex + 1) / Math.max(1, cells.length));
    return {
      node,
      lo,
      hi,
      range: EMPTY_RANGE,
      fast: 0,
      slow: 0,
      peak: 0,
      value: 0,
      tone: step,
      hold: 0,
      gx: 0,
      gy: 0,
      dip: 0,
      cutA: 50,
      cutB: 50,
      sliceShift: 0,
      sliceShow: false,
      glitching: false,
      fvs: '',
      dirty: false
    };
  });

  audio.volume = 0.65;

  function publishBands() {
    bands.bass = bass;
    bands.mid = mid;
    bands.high = high;
  }

  const approach = (current: number, target: number, tau: number, dt: number) =>
    current + (target - current) * (1 - Math.exp(-dt / tau));
  const clamp = (value: number) => Math.max(0, Math.min(1, value));

  function cellStyle(cell: CellBand) {
    let css = '';
    if (cell.fvs) css += `font-variation-settings:${cell.fvs};`;
    if (cell.glitching) {
      css += `--cut-a:${cell.cutA}%;--cut-b:${cell.cutB}%;--slice-show:${cell.sliceShow ? '1' : '0'};`;
      if (cell.sliceShow) css += `--slice-shift:${cell.sliceShift}px;`;
    }
    if (cell.gx) css += `--gx:${cell.gx};`;
    if (cell.gy) css += `--gy:${cell.gy};`;
    if (cell.dip) css += `--dip:${cell.dip.toFixed(2)};`;
    return css;
  }

  function flushCell(cell: CellBand) {
    if (!cell.dirty) return;
    cell.dirty = false;
    cell.node.style.cssText = cellStyle(cell);
  }

  function flushCells() {
    for (const cell of cellBands) flushCell(cell);
  }

  function setGlitchClass(cell: CellBand, on: boolean) {
    if (cell.glitching === on) return;
    cell.glitching = on;
    cell.node.classList.toggle('glitching', on);
    cell.dirty = true;
  }

  function resetGlitch(cell: CellBand) {
    cell.gx = cell.gy = cell.dip = 0;
    cell.cutA = 50;
    cell.cutB = 50;
    cell.sliceShift = 0;
    cell.sliceShow = false;
    setGlitchClass(cell, false);
    cell.dirty = true;
  }

  function clearCells() {
    for (const cell of cellBands) {
      cell.value = 0;
      cell.peak = 0;
      cell.hold = 0;
      cell.gx = 0;
      cell.gy = 0;
      cell.dip = 0;
      cell.cutA = 50;
      cell.cutB = 50;
      cell.sliceShift = 0;
      cell.sliceShow = false;
      cell.glitching = false;
      cell.fvs = '';
      cell.dirty = false;
      cell.node.classList.remove('glitching');
      cell.node.style.cssText = '';
    }
  }

  function resetVisuals() {
    bass = mid = high = 0;
    publishBands();
    clearCells();
  }

  // Each cell reads the ambient suspended font settings, then adds its own
  // spectral response: lows weight the 30, highs stretch and shape it.
  function updateCellAxes() {
    if (!dots) return;
    dotsStyle ??= getComputedStyle(dots);
    const base = axes(dotsStyle.fontVariationSettings);
    for (const cell of cellBands) {
      const energy = cell.value;
      const tone = cell.tone;
      const wght = Math.max(100, Math.min(900, base.wght + energy * (200 - 90 * tone)));
      const elsh = Math.max(0, Math.min(100, base.elsh + energy * (14 + 16 * tone)));
      const elxp = Math.max(0, Math.min(100, base.elxp + energy * (6 + 28 * Math.max(0, tone - 0.3))));
      const slnt = Math.max(-8, Math.min(0, base.slnt + (energy - 0.08) * (-2 + 3.4 * tone)));
      // Snap the final axes so ambient motion and tilt can't introduce fractional variants.
      const fvs = ios
        ? `'CRSV' ${base.crsv}, 'slnt' ${Math.round(slnt)}, 'ELSH' ${Math.round(elsh / 10) * 10}, 'ELXP' ${Math.round(elxp / 5) * 5}, 'wght' ${Math.round(wght / 25) * 25}`
        : `'CRSV' ${base.crsv}, 'slnt' ${slnt.toFixed(2)}, 'ELSH' ${elsh.toFixed(1)}, 'ELXP' ${elxp.toFixed(1)}, 'wght' ${wght.toFixed(1)}`;
      if (fvs !== cell.fvs) {
        cell.fvs = fvs;
        cell.dirty = true;
      }
    }
  }

  function configureRanges(g: AudioGraph) {
    const binCount = g.bins.length;
    const sampleRate = g.context.sampleRate;
    bassRange = makeRange(32, 150, sampleRate, binCount);
    midRange = makeRange(220, 1800, sampleRate, binCount);
    highRange = makeRange(2500, 9000, sampleRate, binCount);
    for (const cell of cellBands) {
      cell.range = makeRange(cell.lo, cell.hi, sampleRate, binCount);
    }
    rangesReady = true;
  }

  function ensureGraph(): AudioGraph | undefined {
    if (graph) return graph;
    if (disposed) return undefined;
    let nextContext: AudioContext | undefined;
    try {
      const ctx = new AudioContext();
      nextContext = ctx;
      const nextSource = ctx.createMediaElementSource(audio);
      const nextAnalyser = ctx.createAnalyser();
      nextAnalyser.fftSize = 4096;
      nextAnalyser.smoothingTimeConstant = 0.55;
      nextAnalyser.minDecibels = -85;
      nextAnalyser.maxDecibels = -15;
      nextSource.connect(nextAnalyser);
      const nextGain = ctx.createGain();
      nextGain.gain.value = muted ? 0 : 1;
      nextAnalyser.connect(nextGain);
      nextGain.connect(ctx.destination);
      const nextBins: Uint8Array<ArrayBuffer> = new Uint8Array(nextAnalyser.frequencyBinCount);
      const nextPrefix = new Float32Array(nextBins.length + 1);
      const nextGraph: AudioGraph = {
        context: ctx,
        source: nextSource,
        analyser: nextAnalyser,
        outputGain: nextGain,
        bins: nextBins,
        prefix: nextPrefix
      };
      graph = nextGraph;
      context = ctx;
      source = nextSource;
      analyser = nextAnalyser;
      outputGain = nextGain;
      bins = nextBins;
      prefix = nextPrefix;
      audio.muted = false;
      configureRanges(nextGraph);
      ctx.addEventListener('statechange', syncAnalysis, { signal });
      return nextGraph;
    } catch {
      try {
        void nextContext?.close();
      } catch {
        // Ignore a failed teardown of a partial audio graph.
      }
      return undefined;
    }
  }

  function tick(now: number) {
    if (disposed) return;
    const g = graph;
    if (!g || !rangesReady) {
      stopAnalysis();
      return;
    }
    if (audio.paused || audio.ended) {
      stopAnalysis();
      resetVisuals();
      return;
    }
    if (g.context.state !== 'running') {
      if (g.context.state === 'suspended') void g.context.resume().catch(() => {});
      stopAnalysis();
      return;
    }

    const { analyser: node, bins: buffer, prefix: sums, context: audioContext } = g;
    node.getByteFrequencyData(buffer);
    sums[0] = 0;
    for (let i = 0; i < buffer.length; i++) sums[i + 1] = sums[i] + buffer[i];

    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;

    const rawBass = readRange(bassRange, sums);
    const rawMid = readRange(midRange, sums);
    const rawHigh = readRange(highRange, sums);

    if (!primed) {
      fastBass = slowBass = rawBass;
      fastMid = slowMid = rawMid;
      fastHigh = slowHigh = rawHigh;
      for (const cell of cellBands) {
        const raw = readRange(cell.range, sums);
        cell.fast = cell.slow = raw;
        cell.peak = 0;
      }
      axisClock = axisInterval - dt;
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
    publishBands();

    const peakDecay = 0.9975 ** (dt * 60);
    for (const cell of cellBands) {
      const raw = readRange(cell.range, sums);
      cell.fast = approach(cell.fast, raw, 0.045, dt);
      cell.slow = approach(cell.slow, raw, 0.5, dt);
      const rise = Math.max(0, cell.fast - cell.slow);
      cell.peak = Math.max(rise, cell.peak * peakDecay);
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
          cell.cutA = 50;
          cell.cutB = 50;
          cell.sliceShift = 0;
          cell.sliceShow = false;
          cell.gx = cell.gy = cell.dip = 0;
          setGlitchClass(cell, false);

          if (roll < 0.8) {
            // Most hits excise a slice from the middle of one 30. Half of those
            // disappear outright; the rest are repeated, displaced like a torn line.
            const a = 8 + Math.random() * 64;
            const b = Math.min(94, a + 9 + Math.random() * 25);
            const redraw = roll >= 0.34;
            cell.cutA = a;
            cell.cutB = b;
            cell.sliceShow = redraw;
            setGlitchClass(cell, true);
            if (redraw) {
              const shift = Math.round((Math.random() * 2 - 1) * (3 + energy * 9));
              cell.sliceShift = shift || 3;
            }
            cell.dip = Math.random() < 0.2 ? (0.1 + Math.random() * 0.35) : 0;
            cell.hold = 0.06 + Math.random() * 0.09;
            cell.dirty = true;
          } else {
            cell.gx = Math.round((Math.random() * 2 - 1) * (1 + energy * 5));
            if (cell.gx === 0) cell.gx = 1;
            cell.gy = Math.random() < 0.18 ? Math.round((Math.random() * 2 - 1) * (1 + energy * 2.5)) : 0;
            cell.dip = Math.random() < 0.3 ? (0.12 + Math.random() * 0.42) * Math.min(1, energy + 0.25) : 0;
            cell.hold = 0.055 + Math.random() * 0.085;
            cell.dirty = true;
          }
        } else if (cell.gx || cell.gy || cell.dip || cell.glitching) {
          resetGlitch(cell);
        }
      }
    }

    axisClock += dt;
    if (axisClock >= axisInterval - 0.001) {
      axisClock -= axisInterval;
      updateCellAxes();
    }
    flushCells();
  }

  function stopAnalysis() {
    unsubscribeFrame?.();
    unsubscribeFrame = undefined;
  }

  function syncAnalysis() {
    if (disposed || reduced.matches || audio.paused || audio.ended) {
      stopAnalysis();
      return;
    }
    const g = graph;
    if (!g || !rangesReady || g.context.state !== 'running') {
      stopAnalysis();
      return;
    }
    if (!unsubscribeFrame) {
      last = 0;
      // Sample short hits independently of the adaptive render budget.
      unsubscribeFrame = subscribeFrame(tick, 60);
    }
  }

  function start() {
    if (disposed) return;
    last = 0;
    primed = false;
    syncAnalysis();
  }

  function pauseAnalysis() {
    stopAnalysis();
    resetVisuals();
  }

  audio.addEventListener('play', start, { signal });
  audio.addEventListener('playing', start, { signal });
  audio.addEventListener('pause', pauseAnalysis, { signal });
  audio.addEventListener('ended', pauseAnalysis, { signal });

  function onReducedChange() {
    if (reduced.matches) {
      pauseAnalysis();
    } else if (!audio.paused && !audio.ended) {
      start();
    }
  }
  reduced.addEventListener('change', onReducedChange);

  // Safari can allow muted media playback while Web Audio is still locked.
  // Create and resume the graph inside a gesture, not a later play event.
  const tryPlay = () => {
    const g = ensureGraph();
    const resume = g?.context.resume();
    const play = audio.play();
    void Promise.all([resume, play]).then(() => {
      if (!g || g.context.state === 'running') unlock.abort();
    }).catch(() => {});
  };
  for (const name of ['click', 'keydown'] as const) {
    window.addEventListener(name, tryPlay, { signal: unlock.signal, capture: true });
  }
  audio.muted = true;
  void audio.play().catch(() => {});

  const setMuted = (next: boolean, fadeIn = false) => {
    // Retry on every explicit unmute, including after an iOS interruption.
    if (!next) ensureGraph();
    muted = next;
    if (graph && outputGain && context) {
      // The gain sits after the analyser: analysis continues while speakers go silent.
      outputGain.gain.setTargetAtTime(muted ? 0 : 1, context.currentTime, fadeIn && !muted ? 0.2 : 0.012);
      audio.muted = false;
    } else {
      audio.muted = muted;
    }
    if (!muted) tryPlay();
  };

  const destroy = () => {
    disposed = true;
    events.abort();
    unlock.abort();
    stopAnalysis();
    reduced.removeEventListener('change', onReducedChange);
    audio.pause();
    source?.disconnect();
    analyser?.disconnect();
    outputGain?.disconnect();
    void context?.close();
    graph = undefined;
    context = undefined;
    source = undefined;
    analyser = undefined;
    outputGain = undefined;
    bins = undefined;
    prefix = undefined;
    rangesReady = false;
    clearCells();
    bass = mid = high = 0;
    publishBands();
  };

  return { destroy, setMuted };
}
