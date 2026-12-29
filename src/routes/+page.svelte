<script lang="ts">
  import sponsorLogo from "../lib/deutz-krueger.svg";
  import { onMount, tick } from "svelte";
  import { prefersReducedMotion } from "svelte/motion";
  import { ink } from "../lib/ink";
  import { soundtrack, type Soundtrack } from "../lib/music";
  import { tilt } from "../lib/tilt";
  import { pickTrack, trackSource } from "../lib/tracks";

  const title = "tim+\nmarv";
  const dotCells = Array.from({ length: 24 }, (_, index) => index);

  function reveal(canvas: HTMLCanvasElement) {
    if (!playing) canvas.dispatchEvent(new Event("titlechange"));
  }

  function stage(main: HTMLElement) {
    const digits = main.querySelector<HTMLSpanElement>(".dots");
    const canvas = main.querySelector<HTMLCanvasElement>("canvas.ink");
    const lightCanvas = main.querySelector<HTMLCanvasElement>("canvas.light");
    const titleCanvas = main.querySelector<HTMLCanvasElement>("canvas.title");
    const heading = main.querySelector<HTMLHeadingElement>("h1");
    if (canvas && lightCanvas && titleCanvas && digits && heading)
      return ink(canvas, lightCanvas, titleCanvas, digits, heading);
  }

  const slots = [
    { start: "21", end: "22", dj: "joji" },
    { start: "22", end: "00", dj: "vali" },
    { start: "00", end: "02", dj: "manus malone" },
    { start: "02", end: "end", dj: "marv" },
  ];
  let timetable = $state(false);
  let delays = $state<number[]>([]);

  function swipe(main: HTMLElement) {
    let start: Touch | undefined;
    const controller = new AbortController();
    const { signal } = controller;

    main.addEventListener("touchstart", (event) => {
      start = entered && !playing && event.touches.length === 1
        ? event.touches[0] : undefined;
    }, { passive: true, signal });

    main.addEventListener("touchend", (event) => {
      const from = start;
      start = undefined;
      if (!from) return;
      const end = event.changedTouches[0];
      const dy = end.clientY - from.clientY;
      const dx = end.clientX - from.clientX;
      if (Math.abs(dy) < 48 || Math.abs(dy) < 1.5 * Math.abs(dx)) return;

      // Don't also activate a link or button under the swipe.
      if (event.cancelable) event.preventDefault();
      if ((dy < 0) !== timetable) void switchPanel();
    }, { passive: false, signal });

    main.addEventListener("touchcancel", () => { start = undefined; }, { signal });
    return () => controller.abort();
  }

  async function switchPanel(event?: MouseEvent) {
    const button = event?.currentTarget as HTMLButtonElement | undefined;
    let delay = 0;
    delays = slots.map(() => {
      const start = delay;
      delay += 24 + Math.random() * 58;
      return start;
    });
    timetable = !timetable;
    if (!button?.matches(":focus-visible")) return;
    await tick();
    document.querySelector<HTMLButtonElement>(".panel:not([inert]) button")?.focus({ preventScroll: true });
  }
  let entered = $state(false);
  let playing = $state(true);
  let muted = $state(true);
  let track!: HTMLAudioElement;
  let sound: Soundtrack | undefined;
  let requestMotion = $state<() => Promise<void>>();

  onMount(() => {
    console.log("hi, you nerd. appreciate you checking. come find Marv and say 'unc still got it' to claim a free shot.");
    if (prefersReducedMotion.current) playing = false;
    if (!track) return;
    const selected = pickTrack();
    const source =
      selected && trackSource(selected, (type) => track.canPlayType(type));
    if (!source) return;
    track.src = source;
    const player = soundtrack(track);
    sound = player;
    player.setMuted(muted);
    return () => {
      sound = undefined;
      player.destroy();
    };
  });

  function controls(node: HTMLSpanElement) {
    const input = tilt(node);
    requestMotion = input.request;
    return input.destroy;
  }

  function enter(withSound: boolean) {
    if (entered) return;
    entered = true;
    // Keep both permission-sensitive calls in the same user gesture.
    if (withSound) setMuted(false, true);
    void requestMotion?.();
    requestMotion = undefined;
  }

  function toggleSound() {
    setMuted(!muted);
  }

  function setMuted(next: boolean, fadeIn = false) {
    if (!track) return;
    muted = next;
    if (sound) sound.setMuted(muted, fadeIn);
    else {
      track.muted = muted;
      if (!muted) void track.play().catch(() => {});
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if (
      !entered ||
      event.repeat ||
      event.isComposing ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    )
      return;
    const key = event.key.toLowerCase();
    if (key === " " && event.target instanceof HTMLButtonElement) return;
    const isMuteKey =
      key === "m" ||
      key === " " ||
      key === "spacebar" ||
      key === "escape" ||
      key === "esc" ||
      event.code === "Space" ||
      event.code === "Escape";
    if (!isMuteKey) return;
    event.preventDefault();
    toggleSound();
  }

  function finish() {
    playing = false;
  }

  function pulse(node: HTMLSpanElement) {
    const random = (min: number, max: number) =>
      min + Math.random() * (max - min);
    const beat = (offset: number, lift: number) => ({
      offset,
      easing: "ease-in-out",
      fontVariationSettings: `'CRSV' .5, 'slnt' var(--slant), 'ELSH' ${random(32, 72)}, 'ELXP' ${random(2, 10)}, 'wght' calc(var(--dot-weight) + ${lift})`,
    });

    let animation: Animation;
    function next() {
      const double = Math.random() < 0.35;
      const frames: Keyframe[] = [{ offset: 0, easing: "ease-in-out" }];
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
  <title>tim & marv invite you</title>
  <meta name="description" content="We're celebrating our 30th birthday and would be delighted if you'd join us! See you at Gallery 22!" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="https://30.fyi/" />
  <meta property="og:title" content="We want to party with you" />
  <meta property="og:description" content="We're celebrating our 30th birthday and would be delighted if you'd join us! See you at Gallery 22!" />
  <meta property="og:image" content="https://30.fyi/og-image.jpg" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="tim+marv" />
  <meta name="twitter:card" content="summary_large_image" />
</svelte:head>

<svelte:window onkeydown={onKeydown} />

<main class:waiting={!entered} {@attach stage} {@attach swipe}>
  <span
    class="dots"
    class:playing={entered && playing}
    aria-hidden="true"
    onanimationend={finish}
    {@attach !prefersReducedMotion.current ? controls : undefined}
    {@attach !playing && !prefersReducedMotion.current ? pulse : undefined}
  >
    {#each dotCells as cell (cell)}
      <span>30</span>
    {/each}
  </span>
  <canvas class="ink" aria-hidden="true" {@attach reveal}></canvas>
  <canvas class="light" aria-hidden="true"></canvas>
  {#if !entered}<div class="veil"></div>{/if}
  <canvas class="title" class:visible={!entered || !playing} aria-hidden="true"></canvas>
  <div class="masthead">
    <h1 class:subdued={!entered} class:visible={!entered || !playing}>{title}</h1>
    <div class="entrance" hidden={entered}>
      <button data-title-block onclick={() => enter(true)}><span>enter with sound</span></button>
      <button data-title-block onclick={() => enter(false)}><span>enter quietly</span></button>
      <p data-title-block data-caption><span>best experienced with sound &amp; motion</span></p>
    </div>
    {#if entered && !playing}
      {#snippet navigation(back: boolean)}
        <button class="navigation" class:back type="button" onclick={switchPanel}>
          {back ? "details" : "timetable"}
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18"
            fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M9 2v14m-6-6 6 6 6-6" />
          </svg>
        </button>
      {/snippet}
      <div class="viewport">
        <div class="panel info" inert={timetable}>
          <p class="details">
            <span>jan. 29 2027</span>
            <span>prinzenstr. 22</span>
            <span>password: tba</span>
          </p>
          <p class="notes">
            <span>9pm - late</span>
            <span>free entry, drink plenty</span>
            <span>cash only @ the bar</span>
            <span>bring your loved ones</span>
          </p>
          {@render navigation(false)}
        </div>
        <div class="panel lineup" inert={!timetable}>
          {@render navigation(true)}
          <dl class="schedule" aria-label="DJ timetable">
            {#each slots as slot, i}
              <div class="slot" style:--delay={`${delays[i] ?? 0}ms`}>
                <dt><span>{slot.start}</span><span>–</span><span>{slot.end}</span></dt>
                <dd>{slot.dj}</dd>
              </div>
            {/each}
          </dl>
        </div>
      </div>
    {/if}
  </div>
  <!-- svelte-ignore a11y_media_has_caption -->
  <audio bind:this={track} loop preload="auto" playsinline></audio>
  {#if entered && playing}
    <button
      class="skip"
      type="button"
      aria-label="Skip birthday intro"
      onclick={finish}
      onwheel={finish}
    ></button>
  {/if}
  <button
    class="mute"
    inert={!entered}
    type="button"
    aria-label={muted ? "Unmute music" : "Mute music"}
    onclick={toggleSound}
  >
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M4 9h3l4-3v12l-4-3H4z" />
      {#if muted}
        <path d="M15.5 9.5l5 5m0-5l-5 5" />
      {:else}
        <path d="M15.5 8.7a4.7 4.7 0 0 1 0 6.6M18.5 6.2a8.5 8.5 0 0 1 0 11.6" />
      {/if}
    </svg>
  </button>
  <svg width="0" height="0" aria-hidden="true" style="position: absolute">
    <filter id="credit-grain" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="2" />
      <feColorMatrix type="saturate" values="0" />
      <feComponentTransfer>
        <feFuncR type="linear" slope="3" intercept="-1" />
        <feFuncG type="linear" slope="3" intercept="-1" />
        <feFuncB type="linear" slope="3" intercept="-1" />
        <feFuncA type="linear" slope="0" intercept="1" />
      </feComponentTransfer>
      <feComposite
        in2="SourceGraphic"
        operator="arithmetic"
        k1="0.35"
        k3="0.65"
      />
    </filter>
  </svg>
  <a
    class="sponsor"
    class:visible={entered && !playing}
    href="https://deutzkrueger.de"
    target="_blank"
    rel="noopener noreferrer"
    aria-label="sponsored by Deutz & Krüger"
  >
    <span>sponsored by</span>
    <img src={sponsorLogo} alt="" />
  </a>
</main>

<style>
  @font-face {
    font-family: "ABC Areal";
    src: url("/fonts/ABCAreal-Regular.woff2") format("woff2");
    font-weight: 400;
    font-display: swap;
  }

  @font-face {
    font-family: "ABC Areal";
    src: url("/fonts/ABCAreal-Bold.woff2") format("woff2");
    font-weight: 700;
    font-display: swap;
  }

  @font-face {
    font-family: Bitcount;
    src: url("/fonts/bitcount.woff2") format("woff2");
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
    --margin: 5vw;
    --title-size: 6.5vw;
    --detail-size: clamp(18px, 3.2vw, 72px);
  }

  .dots {
    position: absolute;
    /* Allow for subpixel rounding of the six glyph advances. */
    inset: calc(-5 * 100vw / 1728) -1px 0 0;
    color: #929292ea;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    --type-size: calc(100vw * 480 / 1728);
    font-size: var(--type-size);
    line-height: calc(100vw * 298 / 1728);
    --base-weight: 100;
    --pitch: var(--tilt-y, 0);
    --dot-weight: calc(var(--base-weight) + 109 * max(0, var(--pitch)));
    /* Bitcount stops at upright, so shear each cell for the left lean. */
    --slant: calc(-4 - 4 * var(--tilt-x, 0));
    --left-lean: calc(9.5deg * max(0, -1 * var(--tilt-x, 0)));
    font-variation-settings:
      "CRSV" 0.5,
      "slnt" var(--slant),
      "ELSH" 92,
      "ELXP" 0,
      "wght" var(--dot-weight);
  }

  /* Each 30 stays anchored; active bands jab it or slice part of it away. */
  .dots > span {
    position: relative;
    display: block;
    white-space: nowrap;
    transform:
      translate(calc(var(--gx, 0) * 1px), calc(var(--gy, 0) * 1px))
      skewX(var(--left-lean))
      scaleY(calc(1 - 0.152 * var(--pitch)));
    opacity: calc(1 - var(--dip, 0));
  }

  /* A transparent band subtracts a horizontal slice of the glyph cell. */
  :global(.dots > span.glitching) {
    -webkit-mask-image: linear-gradient(
      to bottom,
      #000 0 var(--cut-a, 50%),
      transparent var(--cut-a, 50%) var(--cut-b, 50%),
      #000 var(--cut-b, 50%) 100%
    );
    mask-image: linear-gradient(
      to bottom,
      #000 0 var(--cut-a, 50%),
      transparent var(--cut-a, 50%) var(--cut-b, 50%),
      #000 var(--cut-b, 50%) 100%
    );
  }

  /* Sometimes the excised slice is redrawn shifted like torn scanlines. */
  :global(.dots > span.glitching)::after {
    content: "30";
    position: absolute;
    inset: 0;
    pointer-events: none;
    transform: translateX(calc(var(--slice-shift, 0) * 1px));
    clip-path: inset(var(--cut-a, 50%) 0 calc(100% - var(--cut-b, 50%)) 0);
    opacity: var(--slice-show, 0);
  }

  /* Use the actual glyph size so portrait and landscape both compensate for small dots. */
  @media (max-width: 700px) {
    .dots {
      --base-weight: 195;
    }
  }

  @supports (font-weight: calc(300 - 1vw / 1px)) {
    .dots {
      --base-weight: clamp(100, 310 - 0.7 * var(--type-size) / 1px, 225);
    }
  }

  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  /* White glyphs take the ink color; the black between them stays black. */
  canvas.ink {
    mix-blend-mode: multiply;
  }

  /* The title layer stays hidden until the intro has finished, then fades in. */
  canvas.title {
    opacity: 0;
    transition: opacity 1200ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  canvas.title.visible:global([data-ready]) {
    opacity: 1;
  }

  .masthead {
    position: absolute;
    inset: var(--margin);
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-rows: auto 1fr auto;
    align-items: start;
    pointer-events: none;
  }

  /* The heading stays as layout and accessible text; WebGL draws the grainy title. */
  h1 {
    grid-column: 1;
    grid-row: 1;
    justify-self: start;
    margin: 0;
    white-space: pre;
    text-align: left;
    font:
      700 var(--title-size) / 0.86 "ABC Areal",
      sans-serif;
    letter-spacing: -0.035em;
    color: transparent;
    visibility: hidden;
    pointer-events: none;
  }

  h1.visible {
    visibility: visible;
  }

  .panel,
  .navigation,
  .sponsor {
    font-family: "ABC Areal", sans-serif;
    font-weight: 700;
    letter-spacing: 0.005em;
  }

  .viewport {
    --travel: clamp(56px, 12dvh, 132px);
    /* Feather moving text beyond the resting bounds, not through it. */
    margin-block: -28px;
    padding-block: 28px;
    mask-image: linear-gradient(transparent, black 28px, black calc(100% - 28px), transparent);
  }

  .viewport, .panel {
    position: relative;
    grid-area: 1 / 1 / -1 / -1;
    display: grid;
    grid-template-columns: subgrid;
    grid-template-rows: subgrid;
    align-self: stretch;
    font-size: var(--detail-size);
    line-height: calc(var(--title-size) * 1.72 / 3);
  }

  .details, .notes, .navigation {
    margin: 0;
    filter: url(#credit-grain);
  }

  /* Texture the text before the parent row moves or fades. */
  .slot > :is(dt, dd) {
    filter: url(#credit-grain);
  }

  .schedule {
    margin: 0;
    display: grid;
    grid-area: 2 / 1 / -1 / 2;
    margin-top: 84px;
    justify-self: start;
    align-self: start;
    grid-template-columns: auto auto;
    grid-template-rows: none;
    column-gap: 1em;
  }

  dd { margin: 0; white-space: nowrap; }

  .slot {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
  }

  /* Keep digit widths equal even if the font lacks tabular figures. */
  dt {
    display: grid;
    grid-template-columns: 2ch 0.6em 1fr;
    column-gap: 0.3em;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }

  dt > :last-child {
    white-space: nowrap;
  }

  .panel[inert] :is(.navigation, .details, .notes, .slot) { opacity: 0; }
  .info[inert] > :is(.details, .notes) { transform: translateY(calc(-1 * var(--travel))); }
  .lineup[inert] .slot { transform: translateY(var(--travel)); }

  .navigation {
    pointer-events: auto;
    left: 50%;
    transform: translateX(-50%);
    bottom: 0;
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 3px;
    min-height: 48px;
    padding: 0 12px;
    color: white;
    font-size: clamp(15px, 0.9vw, 18px);
    line-height: 1.22;
  }

  .navigation.back {
    position: relative;
    top: auto;
    bottom: auto;
    left: auto;
    transform: none;
    grid-row: 1;
    grid-column: 1 / -1;
    align-self: center;
    justify-self: center;
  }

  .back svg {
    order: -1;
    transform: rotate(180deg);
  }

  @media (prefers-reduced-motion: no-preference) {
    .navigation { transition: opacity 140ms ease-out 120ms; }
    .panel[inert] > .navigation { transition: opacity 100ms ease-out; }

    .notes { --delay: 80ms; }

    .panel :is(.details, .notes, .slot) {
      transition:
        transform 560ms cubic-bezier(0.22, 1, 0.36, 1),
        opacity 320ms ease;
      transition-delay: calc(270ms + var(--delay, 0ms));
    }

    .panel[inert] :is(.details, .notes, .slot) {
      transition:
        transform 360ms cubic-bezier(0.45, 0, 0.7, 1) 100ms,
        opacity 230ms ease-in 100ms;
    }
    @starting-style {
      .info :is(.navigation, .details, .notes) { opacity: 0; }
    }
  }

  /* Three detail lines fill the height of the two-line headline exactly. */
  .details {
    grid-column: 2;
    grid-row: 1;
    justify-self: end;
    text-align: right;
  }

  /* Practical info sits in the bottom-left corner on wide screens. */
  .notes {
    grid-column: 1;
    grid-row: 3;
    justify-self: start;
    align-self: end;
    text-align: left;
  }

  .details span,
  .notes span {
    display: block;
  }

  @media (max-aspect-ratio: 1/1) {
    main {
      --margin: 8vw;
      --title-size: 14vw;
      --detail-size: clamp(18px, min(7.2vw, (100dvh - 48vw - 120px - env(safe-area-inset-bottom)) / 8.54), 56px);
    }

    .masthead:has(.viewport) {
      bottom: calc(64px + env(safe-area-inset-bottom));
      display: grid;
      grid-template-columns: 1fr;
      grid-template-rows: auto minmax(0, 1fr);
    }

    .viewport {
      grid-area: 2 / 1;
      grid-template-rows: minmax(0, 1fr);
      line-height: 1.22;
    }

    .panel {
      display: flex;
      flex-direction: column;
      gap: calc(var(--title-size) * 0.55);
    }

    .schedule {
      align-self: flex-start;
      margin-top: 84px;
    }

    .navigation.back {
      position: absolute;
      top: 0;
      bottom: auto;
      left: 50%;
      transform: translateX(-50%);
    }

    .masthead {
      bottom: auto;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      justify-content: flex-start;
      gap: calc(var(--title-size) * 0.55);
    }

    .details,
    .notes {
      line-height: 1.22;
      text-align: left;
    }

    .notes {
      align-self: flex-start;
    }

    .dots {
      top: calc(-5 * 100vw / 402);
      grid-template-columns: repeat(2, 1fr);
      --type-size: calc(100vw * 167 / 402);
      line-height: calc(100vw * 110.2 / 402);
    }
  }

  button {
    position: absolute;
    background: transparent;
    border: 0;
    cursor: pointer;
    outline-offset: -4px;
  }

  .veil {
    position: absolute;
    inset: 0;
    background: rgb(5 6 6 / 70%);
  }

  .waiting .mute {
    display: none;
  }

  .entrance {
    grid-column: 1 / -1;
    grid-row: 2 / -1;
    align-self: end;
    margin-bottom: 8dvh;
    width: 100%;
    color: transparent;
    font: 700 clamp(18px, min(2.4vw, 5vh), 44px) / 1.22 "ABC Areal", sans-serif;
    letter-spacing: 0.005em;
    text-align: left;
  }

  h1.subdued {
    opacity: 0.55;
  }

  .entrance p {
    margin: 0.65em 0 0;
    opacity: 0.72;
    font-size: clamp(14px, 0.62em, 22px);
    line-height: 1.3;
  }

  .entrance span {
    display: block;
  }

  .entrance button {
    display: block;
    position: static;
    pointer-events: auto;
    min-height: 44px;
    padding: 0;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    text-align: left;
    outline-offset: 3px;
  }

  .entrance button:first-of-type {
    padding-top: 8px;
  }

  .entrance button:last-of-type {
    padding-bottom: 8px;
  }

  .entrance button span {
    text-decoration: underline rgb(255 255 255 / 70%) 0.06em;
    text-underline-offset: 0.16em;
  }

  @media (max-aspect-ratio: 1/1) {
    .waiting .masthead {
      bottom: calc(15dvh + env(safe-area-inset-bottom));
    }

    .entrance {
      margin: auto 0 0;
      font-size: clamp(19px, 5.4vw, 32px);
    }
  }

  .entrance button:focus-visible {
    outline: 2px solid white;
  }

  .entrance button:hover span {
    text-decoration-color: white;
    text-decoration-thickness: 0.11em;
  }

  .waiting canvas.title:not(:global([data-ready])) + .masthead :is(h1, .entrance) {
    color: white;
  }

  .waiting canvas.title {
    transition: none;
  }

  .skip {
    inset: 0;
  }

  .mute {
    bottom: calc(12px + env(safe-area-inset-bottom));
    width: 48px;
    height: 48px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    color: white;
    background: rgb(0 0 0 / 85%);
    border: 1px solid rgb(255 255 255 / 55%);
  }

  .sponsor {
    position: absolute;
    right: calc(clamp(20px, 2.5vw, 56px) + env(safe-area-inset-right));
    bottom: calc(14px + env(safe-area-inset-bottom));
    display: flex;
    align-items: center;
    gap: 0.65em;
    min-height: 44px;
    font-size: clamp(15px, 0.9vw, 18px);
    filter: url(#credit-grain);
    line-height: 1.22;
    color: #929292;
    text-decoration: none;
    visibility: hidden;
  }

  .sponsor.visible {
    visibility: visible;
  }

  .sponsor img {
    width: 2em;
    height: auto;
    aspect-ratio: 709 / 538;
  }

  .mute {
    left: calc(12px + env(safe-area-inset-left));
    background: transparent;
    border-color: transparent;
    filter: drop-shadow(0 0 5px rgb(0 0 0 / 75%));
  }

  @media (prefers-reduced-motion: reduce) {
    .skip {
      display: none;
    }
    canvas.title {
      transition: none;
    }
  }

  @media (scripting: none) {
    .entrance,
    button {
      display: none;
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .dots.playing {
      animation: intro 3.8s cubic-bezier(0.42, 0, 0.48, 1);
    }
  }

  /* Both animations meet at the span's base axis values. */
  @keyframes intro {
    0% {
      font-variation-settings:
        "CRSV" 0.5,
        "slnt" var(--slant),
        "ELSH" 36,
        "ELXP" 100,
        "wght" var(--dot-weight);
    }
    22% {
      font-variation-settings:
        "CRSV" 0.5,
        "slnt" var(--slant),
        "ELSH" 36,
        "ELXP" 100,
        "wght" 900;
    }
    49% {
      font-variation-settings:
        "CRSV" 0.5,
        "slnt" var(--slant),
        "ELSH" 100,
        "ELXP" 0,
        "wght" 492;
    }
    73% {
      font-variation-settings:
        "CRSV" 0.5,
        "slnt" var(--slant),
        "ELSH" 0,
        "ELXP" 100,
        "wght" 364;
    }
  }
</style>
