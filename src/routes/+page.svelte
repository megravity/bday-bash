<script lang="ts">
  import { onMount } from 'svelte';
  import { prefersReducedMotion } from 'svelte/motion';
  import { ink } from '../lib/ink';
  import { tilt } from '../lib/tilt';

  const title = 'tim\nmarv';

  function reveal(canvas: HTMLCanvasElement) {
    if (!playing) canvas.dispatchEvent(new Event('titlechange'));
  }

  function stage(main: HTMLElement) {
    const digits = main.querySelector<HTMLSpanElement>('span');
    const canvas = main.querySelector<HTMLCanvasElement>('canvas.ink');
    const lightCanvas = main.querySelector<HTMLCanvasElement>('canvas.light');
    const heading = main.querySelector<HTMLHeadingElement>('h1');
    if (canvas && lightCanvas && digits && heading) return ink(canvas, lightCanvas, digits, heading);
  }

  let playing = $state(true);
  let requestMotion = $state<() => Promise<void>>();

  onMount(() => {
    if (prefersReducedMotion.current) playing = false;
  });

  function controls(node: HTMLSpanElement) {
    const input = tilt(node);
    requestMotion = input.request;
    return input.destroy;
  }

  function enableMotion() {
    void requestMotion?.();
    requestMotion = undefined;
  }

  function finish() {
    playing = false;
  }

  function pulse(node: HTMLSpanElement) {
    const random = (min: number, max: number) => min + Math.random() * (max - min);
    const beat = (offset: number, lift: number) => ({
      offset,
      easing: 'ease-in-out',
      fontVariationSettings: `'CRSV' .5, 'slnt' var(--slant), 'ELSH' ${random(48, 100)}, 'ELXP' ${random(2, 12)}, 'wght' calc(var(--dot-weight) + ${lift})`
    });

    let animation: Animation;
    function next() {
      const double = Math.random() < 0.35;
      const frames: Keyframe[] = [{ offset: 0, easing: 'ease-in-out' }];
      if (double) {
        frames.push(beat(0.16, random(35, 65)), beat(0.31, 8));
      }
      frames.push(beat(double ? 0.5 : random(0.2, 0.55), random(30, 85)));
      // Implicit endpoints return to the responsive base weight between beats.
      animation = node.animate(frames, random(double ? 2300 : 1400, 4800));
      animation.onfinish = next;
    }

    next();
    return () => animation.cancel();
  }
</script>

<svelte:head>
  <title>tim marv</title>
</svelte:head>

<main {@attach stage}>
  <span
    aria-hidden="true"
    class:playing
    onanimationend={finish}
    {@attach !prefersReducedMotion.current ? controls : undefined}
    {@attach !playing && !prefersReducedMotion.current ? pulse : undefined}
  >{'30'.repeat(24)}</span>
  <canvas class="ink" aria-hidden="true" {@attach reveal}></canvas>
  <canvas class="light" aria-hidden="true"></canvas>
  <h1 class:visible={!playing}>{title}</h1>
  {#if playing}
    <button class="skip" type="button" aria-label="Skip birthday intro" onclick={finish} onwheel={finish}></button>
  {/if}
  {#if requestMotion && !prefersReducedMotion.current}
    <button class="motion" type="button" aria-label="Enable tilt controls" onclick={enableMotion}>
      <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <rect x="7.5" y="4" width="9" height="16" rx="2" transform="rotate(25 12 12)" />
        <path d="M2 12a10 10 0 0 1 4-8M2 12l-1-3m1 3 3-1M22 12a10 10 0 0 1-4 8m4-8 1 3m-1-3-3 1" />
      </svg>
    </button>
  {/if}
</main>

<style>
  @font-face {
    font-family: 'ABC Areal';
    src: url('/fonts/ABCAreal-Bold.woff2') format('woff2');
    font-weight: 700;
    font-display: swap;
  }

  @font-face {
    font-family: Bitcount;
    src: url('/fonts/bitcount.woff2') format('woff2');
    font-weight: 100 900;
    font-display: swap;
    /* The design trims each line to the font's 600/1000 cap height. */
    ascent-override: 60%;
    descent-override: 0%;
    line-gap-override: 0%;
  }

  :global(body) {
    margin: 0;
    background: #0b0c0c;
    color: white;
  }

  main {
    position: fixed;
    inset: 0;
    overflow: clip;
    touch-action: pinch-zoom;
    user-select: none;
    background: #050606;
    font-family: Bitcount, monospace;
  }

  span {
    position: absolute;
    /* Allow for subpixel rounding of the six glyph advances. */
    inset: calc(-5 * 100vw / 1728) -1px 0 0;
    word-break: break-all;
    --type-size: calc(100vw * 480 / 1728);
    font-size: var(--type-size);
    line-height: calc(100vw * 298 / 1728);
    --dot-weight: 100;
    /* Bitcount runs from upright (0) to a right lean (-8). */
    --slant: calc(-4 - 4 * var(--tilt-x, 0));
    font-variation-settings: 'CRSV' .5, 'slnt' var(--slant), 'ELSH' 92, 'ELXP' 0, 'wght' var(--dot-weight);
  }

  @media (max-aspect-ratio: 1/1) {
    span {
      top: calc(-5 * 100vw / 402);
      --type-size: calc(100vw * 167 / 402);
      line-height: calc(100vw * 110.2 / 402);
    }
  }

  /* Use the actual glyph size so portrait and landscape both compensate for small dots. */
  @media (max-width: 700px) {
    span { --dot-weight: 195; }
  }

  @supports (font-weight: calc(300 - 1vw / 1px)) {
    span { --dot-weight: clamp(100, 310 - 0.7 * var(--type-size) / 1px, 225); }
  }

  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  /* White glyphs take the ink color; the black between them stays black. */
  canvas.ink { mix-blend-mode: multiply; }

  /* The heading stays as layout and accessible text; WebGL draws the outlined light. */
  h1 {
    position: absolute;
    left: 5vw;
    top: 5vw;
    margin: 0;
    white-space: pre;
    text-align: left;
    font: 700 6.5vw / 0.86 'ABC Areal', sans-serif;
    letter-spacing: -0.035em;
    color: transparent;
    visibility: hidden;
    pointer-events: none;
  }

  @media (max-aspect-ratio: 1/1) {
    h1 { left: 8vw; top: 8vw; font-size: 10vw; }
  }

  h1.visible {
    visibility: visible;
  }

  button {
    position: absolute;
    background: transparent;
    border: 0;
    cursor: pointer;
    outline-offset: -4px;
  }

  .skip { inset: 0; }

  .motion {
    bottom: calc(12px + env(safe-area-inset-bottom));
    right: calc(12px + env(safe-area-inset-right));
    width: 48px;
    height: 48px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    color: white;
    background: rgb(0 0 0 / 85%);
    border: 1px solid rgb(255 255 255 / 55%);
  }

  @media (prefers-reduced-motion: reduce), (scripting: none) {
    button { display: none; }
  }

  @media (prefers-reduced-motion: no-preference) {
    span.playing { animation: intro 3.8s cubic-bezier(.42, 0, .48, 1); }
  }

  /* Both animations meet at the span's base axis values. */
  @keyframes intro {
    0% { font-variation-settings: 'CRSV' .5, 'slnt' var(--slant), 'ELSH' 36, 'ELXP' 100, 'wght' var(--dot-weight); }
    22% { font-variation-settings: 'CRSV' .5, 'slnt' var(--slant), 'ELSH' 36, 'ELXP' 100, 'wght' 900; }
    49% { font-variation-settings: 'CRSV' .5, 'slnt' var(--slant), 'ELSH' 100, 'ELXP' 0, 'wght' 492; }
    73% { font-variation-settings: 'CRSV' .5, 'slnt' var(--slant), 'ELSH' 0, 'ELXP' 100, 'wght' 364; }
  }
</style>
