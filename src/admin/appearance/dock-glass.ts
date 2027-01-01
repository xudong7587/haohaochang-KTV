/** Sunny UI 2.3. Geometry comes from SunnyTV / compose-miuix-ui, Apache-2.0.
 * See liquid-glass-NOTICE.txt. Only the shape of the lens is sampled.
 */
import { watchGlassForeground } from "./glass-foreground";
import { bindDockInk } from "./dock-ink";
import { glassRenderer, lensDisplacement, type GlassOptions } from "./liquid-glass";

export const glassControls = [
  ["opacity", "底栏不透明度"], ["frost", "磨砂度"], ["highlight", "高光"],
  ["shadow", "阴影"], ["depth", "边缘折射"], ["radius", "底栏圆角"],
] as const;
export type GlassSettings = Record<typeof glassControls[number][0], number>;
export const glassPresets = {
  clear: { opacity: 0, frost: 0, highlight: 17, shadow: 59, depth: 66, radius: 100 },
  light: { opacity: 11, frost: 15, highlight: 34, shadow: 31, depth: 66, radius: 100 },
  mist:  { opacity: 26, frost: 55, highlight: 40, shadow: 38, depth: 48, radius: 88 },
} as const satisfies Record<string, GlassSettings>;
export type GlassPreset = keyof typeof glassPresets;

export function normalizeGlassSettings(raw: Partial<GlassSettings>, initial: GlassPreset = "clear"): GlassSettings {
  const result: GlassSettings = { ...glassPresets[initial] };
  for (const [key] of glassControls) {
    const number = raw[key];
    if (number !== undefined && Number.isFinite(number)) result[key] = Math.round(Math.max(0, Math.min(100, number)));
  }
  return result;
}

export function readGlassSettings(read: (key: string) => string | null, initial: GlassPreset = "clear") {
  const settings: Partial<GlassSettings> = {};
  for (const [key] of glassControls) {
    const raw = read("glass-" + key);
    if (raw?.trim()) settings[key] = Number(raw);
  }
  return normalizeGlassSettings(settings, initial);
}

let count = 0;
const properties = ["--sunny-glass-opacity","--sunny-glass-inner-radius","--sunny-dock-radius","--sunny-dock-bevel",
  "--sunny-dock-frost","--sunny-dock-shadow","--sunny-dock-shine","--sunny-dock-filter"] as const;

/** One lens per complete toolbar. Return the original host to its owner on dispose. */
export function createGlassDock(element: HTMLElement, initial: Partial<GlassSettings> = {},
                                renderer: GlassOptions["renderer"] = "auto") {
  const lens = createSurface(element, initial, renderer);
  const releaseForeground = watchGlassForeground(element);
  let releaseInk: (() => void) | undefined;
  let enabled = false;
  const access = matchMedia("(forced-colors: active), (prefers-reduced-transparency: reduce)");
  function syncInk() {
    if (enabled && glassRenderer() === "refracted") releaseInk ??= bindDockInk(element);
    else { releaseInk?.(); releaseInk = undefined; }
  }
  access.addEventListener("change", syncInk);
  return {
    update: lens.update,
    setDynamicInk(value: boolean) { enabled = value; syncInk(); },
    dispose() {
      releaseForeground?.();
      access.removeEventListener("change", syncInk);
      releaseInk?.(); releaseInk = undefined;
      lens.dispose();
    },
  };
}

/** Card radius is absolute, independent from the dock radius preference. */
export function createGlassCard(element: HTMLElement, initial: Partial<GlassSettings> = {}, radiusPx = 18,
                                renderer: GlassOptions["renderer"] = "auto") {
  const lens = createSurface(element, initial, renderer, radiusPx);
  const releaseForeground = watchGlassForeground(element);
  return { update: lens.update, dispose() { releaseForeground?.(); lens.dispose(); } };
}

function createSurface(element: HTMLElement, initial: Partial<GlassSettings>,
                       renderer: GlassOptions["renderer"], cardRadius?: number) {
  const className = cardRadius == null ? "sunny-dock-face" : "sunny-card-face";
  const style = element.style;
  const previous = properties.map(key => [key, style.getPropertyValue(key), style.getPropertyPriority(key)] as const);
  const attributes = ["data-sunny-glass", "data-glass-renderer"].map(key => [key, element.getAttribute(key)] as const);
  const hadClass = element.classList.contains(className);
  element.classList.add(className);
  element.dataset.sunnyGlass = "glass";

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.style.cssText = "position:fixed;width:0;height:0;pointer-events:none;overflow:hidden";
  const id = (cardRadius == null ? "sunny-dock-lens-" : "sunny-card-lens-") + ++count;
  const filter = document.createElementNS(svg.namespaceURI!, "filter");
  filter.id = id;
  filter.setAttribute("filterUnits", "userSpaceOnUse");
  filter.setAttribute("color-interpolation-filters", "sRGB");
  const map = document.createElementNS(svg.namespaceURI!, "feImage");
  map.setAttribute("result", "lens");
  map.setAttribute("preserveAspectRatio", "none");
  const warp = document.createElementNS(svg.namespaceURI!, "feDisplacementMap");
  warp.setAttribute("in", "SourceGraphic");
  warp.setAttribute("in2", "lens");
  warp.setAttribute("xChannelSelector", "R");
  warp.setAttribute("yChannelSelector", "G");
  filter.append(map, warp);
  svg.append(filter);
  document.body.append(svg);

  let settings = normalizeGlassSettings(initial), lastGeometry = "", frame = 0, closed = false;
  function draw() {
    frame = 0;
    const { opacity, frost, highlight, shadow, depth, radius } = settings;
    const width = element.offsetWidth, height = element.offsetHeight;
    const radiusPx = Math.min(cardRadius ?? Math.round(8 + radius * .19), width / 2, height / 2);
    style.setProperty("--sunny-glass-opacity", opacity + "%");
    style.setProperty("--sunny-dock-radius", radiusPx + "px");
    style.setProperty("--sunny-dock-bevel", Math.min(radiusPx, 3 + depth * .11) + "px");
    const diffusion = frost ? `blur(${(.04 * frost + .0008 * frost ** 2).toFixed(2)}px)` : "";
    style.setProperty("--sunny-dock-frost", diffusion || "none");
    style.setProperty("--sunny-dock-shine", String(highlight / 100));
    style.setProperty("--sunny-dock-shadow", shadow ? `0 5px 18px -3px rgb(12 31 60 / ${.0046 * shadow}), 0 1px 4px rgb(12 31 60 / ${.0023 * shadow})` : "none");
    style.setProperty("--sunny-glass-inner-radius", Math.max(0, radiusPx - 5) + "px");
    const mode = glassRenderer(renderer);
    element.dataset.glassRenderer = mode;
    if (mode !== "refracted" || depth === 0 || width < 1 || height < 1) {
      style.removeProperty("--sunny-dock-filter");
      return;
    }
    warp.setAttribute("scale", String(+(depth * .32).toFixed(2)));
    const factor = Math.min(2, window.devicePixelRatio || 1, 640 / Math.max(width, height));
    const geometry = [width, height, radiusPx, factor].join(":");
    if (lastGeometry !== geometry) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * factor));
      canvas.height = Math.max(1, Math.round(height * factor));
      const ctx = canvas.getContext("2d");
      if (!ctx) { element.dataset.glassRenderer = "blur"; style.removeProperty("--sunny-dock-filter"); return; }
      const pixels = ctx.createImageData(canvas.width, canvas.height);
      for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
        const [dx, dy] = lensDisplacement((x + .5) * width / canvas.width, (y + .5) * height / canvas.height, width, height, radiusPx);
        const offset = (y * canvas.width + x) * 4;
        pixels.data[offset] = Math.round(255 * (.5 + dx / 28));
        pixels.data[offset + 1] = Math.round(255 * (.5 + dy / 28));
        pixels.data[offset + 3] = 255;
      }
      ctx.putImageData(pixels, 0, 0);
      for (const node of [filter, map]) {
        const pad = node === filter ? 40 : 0;
        node.setAttribute("x", String(-pad)); node.setAttribute("y", String(-pad));
        node.setAttribute("width", String(width + pad * 2)); node.setAttribute("height", String(height + pad * 2));
      }
      map.setAttribute("href", canvas.toDataURL());
      lastGeometry = geometry;
    }
    style.setProperty("--sunny-dock-filter", [diffusion, `url("#${id}")`].filter(Boolean).join(" "));
  }
  function schedule() { if (!closed && !frame) frame = requestAnimationFrame(draw); }
  const resize = new ResizeObserver(schedule);
  resize.observe(element);
  const accessibility = matchMedia("(forced-colors: active), (prefers-reduced-transparency: reduce)");
  accessibility.addEventListener("change", schedule);
  draw();
  return {
    update(changes: Partial<GlassSettings>, pixels?: number) {
      if (cardRadius != null && pixels != null && Number.isFinite(pixels)) cardRadius = Math.max(0,pixels);
      settings = normalizeGlassSettings({ ...settings, ...changes }); schedule();
    },
    dispose() {
      if (closed) return;
      closed = true;
      cancelAnimationFrame(frame);
      accessibility.removeEventListener("change", schedule);
      resize.disconnect();
      svg.remove();
      if (!hadClass) element.classList.remove(className);
      for (const [key, value] of attributes) {
        if (value == null) element.removeAttribute(key); else element.setAttribute(key, value);
      }
      for (const [key, value, priority] of previous) {
        if (!value) style.removeProperty(key); else style.setProperty(key, value, priority);
      }
    },
  };
}

/** One lifecycle per app. Only visible top-level liquid glass panels get optics. */
export function installGlassCards(root: HTMLElement, initial: GlassSettings, radiusPx: number) {
  const selector = ".sunny-main .panel, .sunny-more.panel, [data-sunny-card]";
  const visible = new Map<HTMLElement, ReturnType<typeof createGlassCard>>();
  const watched = new Set<HTMLElement>();
  let current = initial, radius = radiusPx, pending = 0;
  function release(el: HTMLElement) { visible.get(el)?.dispose(); visible.delete(el); }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const el = entry.target as HTMLElement;
      if (!entry.isIntersecting || !watched.has(el)) release(el);
      else if (!visible.has(el)) visible.set(el, createGlassCard(el, current, radius));
    }
  }, { rootMargin: "120px" });
  function scan() {
    pending = 0;
    const found = new Set(root.dataset.material === "glass" ?
      [...root.querySelectorAll<HTMLElement>(selector)].filter(el =>
        !el.parentElement?.closest(selector + ", [data-sunny-glass]") &&
        (!el.hasAttribute("data-sunny-glass") || visible.has(el))) : []);
    for (const el of watched) if (!found.has(el)) {
      observer.unobserve(el); watched.delete(el); release(el);
    }
    for (const el of found) if (!watched.has(el)) {
      watched.add(el); observer.observe(el);
    }
  }
  const changes = new MutationObserver(() => {
    if (!pending && (watched.size > 0 || root.dataset.material === "glass")) pending = requestAnimationFrame(scan);
  });
  changes.observe(root, { subtree:true, childList:true, attributes:true, attributeFilter:["data-material","data-sunny-card","class"] });
  scan();
  return {
    update(settings: GlassSettings, pixels: number) {
      current = settings; radius = pixels;
      for (const lens of visible.values()) lens.update(settings, pixels);
    },
    dispose() {
      changes.disconnect(); observer.disconnect(); cancelAnimationFrame(pending);
      for (const el of visible.keys()) release(el);
      watched.clear();
    },
  };
}
