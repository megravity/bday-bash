// Click/tap response for the 30 background string. A synchronized clone of the
// dot grid is run through an SVG displacement filter and revealed inside a soft
// mask around the click (local mosh) or expanding from a tap (ring ripple), while
// the original layer is masked out in the same spot so the type tears apart.

const RIPPLE_LIFE = 1.35;
const RIPPLE_SPEED = 320;
const RIPPLE_BAND = 72;

type Ripple = { x: number; y: number; start: number };

let installed = 0;
let reduced: MediaQueryList | undefined;
let active: Ripple | null = null;
let base: HTMLElement | null = null;
let clone: HTMLElement | null = null;
let filterHost: SVGSVGElement | null = null;
let filterEl: SVGFilterElement | null = null;
let tearNoise: SVGFETurbulenceElement | null = null;
let grainNoise: SVGFETurbulenceElement | null = null;
let tearMap: SVGFEDisplacementMapElement | null = null;
let grainMap: SVGFEDisplacementMapElement | null = null;
let lastTick = -1;

function svgEl<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string>) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

function ensureFilter() {
  if (filterHost) return;
  const svg = svgEl("svg", { width: "0", height: "0", "aria-hidden": "true" });
  svg.style.position = "absolute";
  svg.style.pointerEvents = "none";
  const defs = svgEl("defs", {});
  const filter = svgEl("filter", {
    id: "dot-mosh-filter",
    filterUnits: "userSpaceOnUse",
    x: "0",
    y: "0",
    width: "1",
    height: "1",
    "color-interpolation-filters": "sRGB"
  });
  const tear = svgEl("feTurbulence", {
    type: "fractalNoise",
    baseFrequency: "0.016 0.15",
    numOctaves: "2",
    seed: "3",
    result: "tear"
  });
  const tearDisp = svgEl("feDisplacementMap", {
    in: "SourceGraphic",
    in2: "tear",
    scale: "0",
    xChannelSelector: "R",
    yChannelSelector: "G",
    result: "torn"
  });
  const grain = svgEl("feTurbulence", {
    type: "fractalNoise",
    baseFrequency: "0.34 0.34",
    numOctaves: "1",
    seed: "7",
    result: "grain"
  });
  const grainDisp = svgEl("feDisplacementMap", {
    in: "torn",
    in2: "grain",
    scale: "0",
    xChannelSelector: "R",
    yChannelSelector: "G"
  });
  filter.append(tear, tearDisp, grain, grainDisp);
  defs.append(filter);
  svg.append(defs);
  document.body.append(svg);
  filterHost = svg;
  filterEl = filter;
  tearNoise = tear;
  grainNoise = grain;
  tearMap = tearDisp;
  grainMap = grainDisp;
}

function setMask(el: HTMLElement, value: string) {
  el.style.setProperty("mask-image", value);
  el.style.setProperty("-webkit-mask-image", value);
  el.style.setProperty("mask-size", "100% 100%");
  el.style.setProperty("-webkit-mask-size", "100% 100%");
  el.style.setProperty("mask-repeat", "no-repeat");
  el.style.setProperty("-webkit-mask-repeat", "no-repeat");
}

function clearMask(el: HTMLElement) {
  for (const prop of [
    "mask-image",
    "-webkit-mask-image",
    "mask-size",
    "-webkit-mask-size",
    "mask-repeat",
    "-webkit-mask-repeat"
  ]) {
    el.style.removeProperty(prop);
  }
}

function masksFor(cx: number, cy: number, age: number): [string, string, number] {
  const radius = age * RIPPLE_SPEED;
  const inner = Math.max(0, radius - RIPPLE_BAND);
  const outer = radius + RIPPLE_BAND;
  const cloneMask = `radial-gradient(circle at ${cx}px ${cy}px, rgba(0,0,0,0) 0px, rgba(0,0,0,0) ${inner}px, rgba(0,0,0,1) ${radius}px, rgba(0,0,0,0) ${outer}px, rgba(0,0,0,0) 100%)`;
  const baseMask = `radial-gradient(circle at ${cx}px ${cy}px, rgba(0,0,0,1) 0px, rgba(0,0,0,1) ${inner}px, rgba(0,0,0,0) ${radius}px, rgba(0,0,0,1) ${outer}px, rgba(0,0,0,1) 100%)`;
  return [cloneMask, baseMask, outer + 40];
}

function syncClone() {
  if (!base || !clone) return;
  const baseClass = base.className.replace(/\bplaying\b/g, "").trim();
  clone.className = baseClass ? `${baseClass} mosh-clone` : "mosh-clone";
  clone.style.setProperty("font-variation-settings", getComputedStyle(base).fontVariationSettings);
  clone.style.setProperty("pointer-events", "none");
  const baseCells = base.children;
  const cloneCells = clone.children;
  for (let i = 0; i < baseCells.length && i < cloneCells.length; i++) {
    const source = baseCells[i];
    const target = cloneCells[i];
    if (!(source instanceof HTMLElement) || !(target instanceof HTMLElement)) continue;
    if (target.className !== source.className) target.className = source.className;
    const style = source.getAttribute("style");
    if (style === null) {
      if (target.hasAttribute("style")) target.removeAttribute("style");
    } else if (target.getAttribute("style") !== style) {
      target.setAttribute("style", style);
    }
  }
}

function ensureClone() {
  if (base?.isConnected && clone?.isConnected) return;
  clearVisual();
  base = document.querySelector<HTMLElement>(".dots:not(.mosh-clone)");
  if (!base) return;
  clone = base.cloneNode(true) as HTMLElement;
  clone.setAttribute("aria-hidden", "true");
  base.after(clone);
  ensureFilter();
  syncClone();
}

function clearVisual() {
  if (base) clearMask(base);
  if (clone) {
    clearMask(clone);
    clone.style.removeProperty("filter");
    clone.remove();
  }
  base = null;
  clone = null;
  lastTick = -1;
}

function onPointerDown(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (reduced?.matches) return;
  active = { x: event.clientX, y: event.clientY, start: performance.now() };
  lastTick = -1;
}

function onReducedChange() {
  if (reduced?.matches) {
    active = null;
    clearVisual();
  }
}

export function installRipples(): () => void {
  installed++;
  if (installed === 1) {
    reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    reduced.addEventListener("change", onReducedChange);
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
  }
  return () => {
    installed = Math.max(0, installed - 1);
    if (installed === 0) {
      window.removeEventListener("pointerdown", onPointerDown);
      reduced?.removeEventListener("change", onReducedChange);
      active = null;
      clearVisual();
      filterHost?.remove();
      filterHost = null;
      filterEl = null;
      tearNoise = null;
      grainNoise = null;
      tearMap = null;
      grainMap = null;
    }
  };
}

export function updateRipples(now: number) {
  if (!active) return;
  const age = (now - active.start) / 1000;
  if (age < 0) return;
  const life = RIPPLE_LIFE;
  if (age >= life) {
    active = null;
    clearVisual();
    return;
  }
  ensureClone();
  if (!base || !clone || !filterEl) return;
  syncClone();

  const rect = base.getBoundingClientRect();
  const cx = active.x - rect.left;
  const cy = active.y - rect.top;
  const decay = Math.pow(Math.max(1 - age / life, 0), 1.25);
  const pulse = (1 - Math.exp(-age * 55)) * decay;
  const tick = Math.floor(age * 20);
  if (tick !== lastTick) {
    lastTick = tick;
    const seed = Math.floor(active.x * 0.13 + active.y * 0.17);
    tearNoise?.setAttribute("seed", String((seed + tick * 7) % 997));
    grainNoise?.setAttribute("seed", String((seed + tick * 13 + 31) % 997));
  }

  const [cloneMask, baseMask, extent] = masksFor(cx, cy, age);
  setMask(clone, cloneMask);
  setMask(base, baseMask);
  clone.style.setProperty("filter", "url(#dot-mosh-filter)");

  const x0 = Math.max(0, cx - extent);
  const y0 = Math.max(0, cy - extent);
  const x1 = Math.min(rect.width, cx + extent);
  const y1 = Math.min(rect.height, cy + extent);
  filterEl.setAttribute("x", x0.toFixed(1));
  filterEl.setAttribute("y", y0.toFixed(1));
  filterEl.setAttribute("width", Math.max(1, x1 - x0).toFixed(1));
  filterEl.setAttribute("height", Math.max(1, y1 - y0).toFixed(1));

  const tearScale = 34 * pulse;
  const grainScale = 11 * pulse;
  tearMap?.setAttribute("scale", tearScale.toFixed(1));
  grainMap?.setAttribute("scale", grainScale.toFixed(1));
}
