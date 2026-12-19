export type QualityTier = 'efficient' | 'balanced' | 'high';
export type QualityLayer = 'ink' | 'light' | 'title';

export type QualityProfile = {
  readonly tier: QualityTier;
  readonly pixels: Readonly<Record<Exclude<QualityLayer, 'title'>, number>>;
  readonly fps: Readonly<Record<QualityLayer, number>>;
};

export const QUALITY_PROFILES: Readonly<Record<QualityTier, QualityProfile>> = {
  efficient: {
    tier: 'efficient',
    pixels: { ink: 550_000, light: 180_000 },
    fps: { ink: 24, light: 15, title: 20 }
  },
  balanced: {
    tier: 'balanced',
    pixels: { ink: 900_000, light: 300_000 },
    fps: { ink: 30, light: 20, title: 24 }
  },
  high: {
    tier: 'high',
    pixels: { ink: 1_500_000, light: 500_000 },
    fps: { ink: 30, light: 24, title: 30 }
  }
};

const TIER_ORDER: QualityTier[] = ['efficient', 'balanced', 'high'];
const WARMUP_MS = 4_000;
const COOLDOWN_MS = 5_000;
const WINDOW_MS = 1_500;
const SLOW_FRAME_MS = 32;
const SLOW_RATIO = 0.35;
const MIN_FRAMES = 12;

type QualityListener = (profile: QualityProfile) => void;

type NavigatorHints = Navigator & { deviceMemory?: number };

let currentTier: QualityTier | undefined;
let currentProfile: QualityProfile | undefined;
let listeners: Set<QualityListener> | undefined;
let windowStart = 0;
let windowFrames = 0;
let slowFrames = 0;
let cooldownUntil = 0;
function detectTier(): QualityTier {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'balanced';
  const cores = navigator.hardwareConcurrency ?? 4;
  const memory = (navigator as NavigatorHints).deviceMemory;
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  if (cores <= 4 || (memory !== undefined && memory <= 4)) return 'efficient';
  if (coarse && (memory === undefined || memory <= 6 || cores <= 6)) return 'efficient';
  if (!coarse && cores >= 8 && memory !== undefined && memory >= 8) return 'high';
  return 'balanced';
}

function ensure(): QualityProfile {
  if (currentProfile) return currentProfile;
  currentTier = detectTier();
  currentProfile = QUALITY_PROFILES[currentTier];
  listeners = new Set();
  const now = performance.now();
  windowStart = now;
  cooldownUntil = now + WARMUP_MS;
  return currentProfile;
}

export function getQuality(): QualityProfile {
  return ensure();
}

export function subscribeQuality(listener: QualityListener): () => void {
  ensure();
  listeners?.add(listener);
  return () => {
    listeners?.delete(listener);
  };
}

function downgrade(now: number): void {
  if (!currentTier || !currentProfile) return;
  const index = TIER_ORDER.indexOf(currentTier);
  if (index <= 0) return;
  currentTier = TIER_ORDER[index - 1];
  currentProfile = QUALITY_PROFILES[currentTier];
  cooldownUntil = now + COOLDOWN_MS;
  windowStart = now;
  windowFrames = 0;
  slowFrames = 0;
  for (const listener of listeners ?? []) listener(currentProfile);
}

// One-way adaptation keeps the tier from oscillating while still rescuing slow devices.
export function sampleQualityFrame(deltaMs: number): void {
  ensure();
  if (!(deltaMs > 0) || deltaMs > 1000) return;
  const now = performance.now();
  if (now < cooldownUntil) {
    windowStart = 0;
    windowFrames = 0;
    slowFrames = 0;
    return;
  }
  if (!windowStart) windowStart = now;
  windowFrames++;
  if (deltaMs > SLOW_FRAME_MS) slowFrames++;
  if (now - windowStart < WINDOW_MS) return;

  const slowRatio = windowFrames ? slowFrames / windowFrames : 0;
  const slow = windowFrames >= MIN_FRAMES && slowRatio >= SLOW_RATIO;
  windowStart = now;
  windowFrames = 0;
  slowFrames = 0;
  if (slow) downgrade(now);
}
