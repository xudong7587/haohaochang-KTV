import { multi } from "./presets";

/** SunnyTV 1.2.5 (material bytes inherited unchanged from 1.2.4).
 * NativeAppearance.kt:81–124,398–473,475–546; Theme.kt:28–72.
 * Source NativeAppearance.kt SHA256:
 * ab60809dba6a5d4e451bc7daddf764f2d4a2872e60c7e08cdf25d466a9d2536f.
 * Static vector faces only: no backdrop capture, canvas, image decode or animation clock.
 * SVG uses CSS pixels as dp. Browser antialiasing may differ from native Android rasterization.
 */
export const refinedMaterialIds = ["marble", "metal", "linen", "duotone", "clear", "mesh"] as const;
export type RefinedMaterial = typeof refinedMaterialIds[number];
export const materialRefinementNotes: Record<RefinedMaterial, string> = {
  marble: "自然矿脉 · 温润石面",
  metal: "细腻拉丝 · 冷银柔光",
  linen: "疏朗交织 · 哑光触感",
  duotone: "主题配色 · 深浅交融",
  clear: "中性实色 · 柔和投影",
  mesh: "同色柔光 · 哑光色场",
};
const refinedIds = new Set<string>(refinedMaterialIds);
const multiIds = new Set<string>(multi.map(item => item.id));
export function isRefinedMaterial(id: string): id is RefinedMaterial { return refinedIds.has(id); }

export interface MaterialFaceOptions {
  accent?: string;
  accent2?: string;
  accent3?: string;
  multicolor?: boolean;
  /** Native panels use 1; controls and material previews use .8. */
  detail?: number;
}
type RGB = readonly [number, number, number];
type Point = readonly [number, number];
type FaceSpec = {
  id: RefinedMaterial; theme: "light" | "dark"; width: number; height: number;
  accent: RGB; accent2: RGB; accent3: RGB; multicolor: boolean; detail: number;
};
const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];
const MAX_SIZE = 4096;
const MAX_CACHE = 24;
const faceCache = new Map<string, { svg: string; url?: string }>();
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const number = (value: number) => String(Math.round(value * 10000) / 10000);
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgb = (value: RGB) => `rgb(${value.map(c => number(clamp(c, 0, 255))).join(",")})`;

/** Covers computed CSS sRGB colours as well as the original hex presets; no DOM needed. */
function parseColor(value: string | undefined, fallback: RGB): RGB {
  if (!value) return fallback;
  const text = value.trim().toLowerCase();
  const hex = text.match(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map(c => c + c).join("") : hex;
    return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
  }
  const match = text.match(/^(rgba?\(|color\(srgb\s+)([^)]+)\)$/);
  if (!match) return fallback;
  const srgb = match[1].startsWith("color");
  const channels = match[2].split("/")[0].trim().split(/[\s,]+/).slice(0, 3);
  if (channels.length !== 3) return fallback;
  const parsed = channels.map(c => parseFloat(c) * (c.endsWith("%") ? 2.55 : srgb ? 255 : 1));
  return parsed.every(Number.isFinite) ? parsed.map(c => clamp(c, 0, 255)) as unknown as RGB : fallback;
}
function luminance(value: RGB) {
  const channels = value.map(c => { const n = c / 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; });
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
}
function boost(value: RGB): RGB {
  // Native first converts to ARGB8, then multiplies HSV saturation by 1.1 and rounds back.
  const c = value.map(Math.round) as unknown as RGB;
  const max = Math.max(...c), min = Math.min(...c), delta = max - min;
  if (delta === 0) return c;
  const scale = Math.min(1, delta / max * 1.1) / (delta / max);
  return c.map(channel => Math.round(max - (max - channel) * scale)) as unknown as RGB;
}
/** Kotlin Random(Int): XorWowRandom(seed, seed >> 31), including 64 warm-up draws. */
function random(seed: number) {
  let x = seed | 0, y = seed >> 31, z = 0, w = 0, v = ~seed;
  let addend = ((seed << 10) ^ (y >>> 4)) | 0;
  function nextInt() {
    let t = x; t ^= t >>> 2;
    x = y; y = z; z = w; w = v;
    t = ((t ^ (t << 1)) ^ v ^ (v << 4)) | 0;
    v = t; addend = (addend + 362437) | 0;
    return (t + addend) | 0;
  }
  for (let i = 0; i < 64; i++) nextInt();
  return () => (nextInt() >>> 8) / 16777216;
}
function normalize(id: RefinedMaterial, theme: "light" | "dark", width: number, height: number, options: MaterialFaceOptions): FaceSpec {
  const dark = theme === "dark";
  return {
    id, theme: dark ? "dark" : "light",
    width: clamp(Number.isFinite(width) ? width : 1, 1, MAX_SIZE),
    height: clamp(Number.isFinite(height) ? height : 1, 1, MAX_SIZE),
    accent: parseColor(options.accent, dark ? [183, 165, 255] : [121, 88, 200]),
    accent2: parseColor(options.accent2, dark ? [243, 166, 206] : [179, 67, 121]),
    accent3: parseColor(options.accent3, dark ? [121, 209, 222] : [34, 119, 138]),
    multicolor: options.multicolor ?? true,
    detail: Number.isFinite(options.detail) ? clamp(options.detail!, 0, 1) : 1,
  };
}
function stopColors(spec: FaceSpec): RGB[] {
  const dark = spec.theme === "dark";
  const surfaces: Partial<Record<RefinedMaterial, readonly [RGB, RGB]>> = {
    marble: [[249, 250, 251], [30, 34, 42]],
    metal: [[233, 237, 242], [29, 33, 40]],
    linen: [[238, 234, 224], [39, 37, 33]],
  };
  const surface = surfaces[spec.id]?.[dark ? 1 : 0] ?? (dark ? [26, 33, 43] : WHITE);
  const text: RGB = dark ? [233, 238, 246] : [24, 33, 46];
  let colors: RGB[];
  switch (spec.id) {
    case "marble": colors = dark ? [[49, 61, 67], [27, 36, 43]] : [[247, 248, 247], [232, 236, 236]]; break;
    case "metal": colors = dark ? [[76, 95, 113], [48, 62, 75], [31, 43, 55]] : [[221, 226, 229], [200, 207, 212], [194, 203, 209], [216, 223, 227]]; break;
    case "linen": colors = dark ? [[52, 57, 47], [37, 42, 35]] : [[238, 235, 229], [226, 223, 216]]; break;
    case "duotone": colors = dark
      ? [mix(surface, spec.accent, .32), mix(surface, spec.accent2, .15), mix(surface, spec.accent3, .24)]
      : spec.multicolor
        ? [mix(surface, spec.accent, .198), mix(surface, spec.accent2, .10), mix(surface, spec.accent3, .15)]
        : [mix(surface, spec.accent, .198), mix(surface, spec.accent, .0495)]; break;
    default: colors = [surface, surface];
  }
  return colors.map(tone => {
    let result = spec.id === "duotone" ? boost(tone) : tone;
    for (let i = 0; i < 8; i++) {
      const x = luminance(text), y = luminance(result);
      if ((Math.max(x, y) + .05) / (Math.min(x, y) + .05) < 4.7) result = mix(result, surface, .25);
    }
    return result;
  });
}
function vein(start: Point, end: Point, seed: number, width: number, height: number) {
  const r = random(seed), dx = end[0] - start[0], dy = end[1] - start[1];
  const distance = Math.max(1, Math.hypot(dx, dy)), nx = -dy / distance, ny = dx / distance;
  const points: Point[] = []; let drift = 0;
  for (let i = 0; i <= 24; i++) {
    drift = drift * .60 + (r() - .5) * Math.min(width, height) * .065;
    points.push([start[0] + dx * i / 24 + nx * drift, start[1] + dy * i / 24 + ny * drift]);
  }
  let path = `M${number(points[0][0])},${number(points[0][1])}`;
  for (let i = 0; i < 24; i++) {
    const before = points[Math.max(i - 1, 0)], a = points[i], b = points[i + 1], after = points[Math.min(i + 2, 24)];
    path += `C${number(a[0] + (b[0] - before[0]) / 6)},${number(a[1] + (b[1] - before[1]) / 6)} ${number(b[0] - (after[0] - a[0]) / 6)},${number(b[1] - (after[1] - a[1]) / 6)} ${number(b[0])},${number(b[1])}`;
  }
  return { path, points };
}
function pathElement(path: string, color: RGB, alpha: number, width: number, round = false) {
  return `<path d="${path}" fill="none" stroke="${rgb(color)}" stroke-opacity="${number(alpha)}" stroke-width="${number(width)}"${round ? ' stroke-linecap="round"' : ""}/>`;
}
function buildSvg(spec: FaceSpec): string {
  const { id, width: w, height: h, detail } = spec, dark = spec.theme === "dark";
  const x2 = id === "metal" ? w * .12 : w, y2 = id === "metal" ? h : h * .65;
  const colors = stopColors(spec);
  let defs = `<linearGradient id="face" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${number(x2)}" y2="${number(y2)}">${colors.map((c, i) => `<stop offset="${number(i / (colors.length - 1))}" stop-color="${rgb(c)}"/>`).join("")}</linearGradient>`;
  let face = '<rect width="100%" height="100%" fill="url(#face)"/>';
  if (id === "marble") {
    const main = vein([w * .075, -h * .18], [w * 1.13, h * 1.08], 29, w, h);
    const secondary = vein([w * .68, -h * .12], [w * 1.03, h * 1.12], 83, w, h);
    const a = main.points[9], b = main.points[17];
    const branches = vein(a, [a[0] + w * .27, a[1] - h * .13], 107, w, h).path + vein(b, [b[0] + w * .12, b[1] + h * .34], 211, w, h).path;
    const ink: RGB = dark ? [198, 209, 210] : [111, 124, 127];
    face += pathElement(main.path, ink, (dark ? .038 : .018) * detail, 4, true)
      + pathElement(main.path, ink, (dark ? .29 : .19) * detail, dark ? .75 : .55, true)
      + pathElement(secondary.path, ink, (dark ? .17 : .10) * detail, .45, true)
      + pathElement(branches, ink, (dark ? .145 : .085) * detail, .40, true);
  } else if (id === "metal") {
    const r = random(71397), step = Math.max(.75, h / 1200);
    let fibers = "", light = "", count = 0;
    for (let y = 0; y < h && count++ < 1200; y += step * (.85 + r() * .30)) {
      const offset = r() * .20, x = r() * w * .65;
      fibers += `M0,${number(y + offset)}H${number(w)}`;
      light += `M${number(x)},${number(y + .32)}H${number(Math.min(w, x + w * (.12 + r() * .30)))}`;
    }
    defs += `<linearGradient id="sheen" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${number(w)}" y2="${number(h * .15)}">${[[0, 0], [.16, 0], [.43, dark ? .14 : .26], [.72, dark ? .025 : .055], [1, 0]].map(([at, alpha]) => `<stop offset="${number(at)}" stop-color="white" stop-opacity="${number(alpha)}"/>`).join("")}</linearGradient>`;
    face += pathElement(fibers, BLACK, (dark ? .14 : .028) * detail, dark ? .42 : .30)
      + pathElement(light, WHITE, .07, .30) + '<rect width="100%" height="100%" fill="url(#sheen)"/>';
  } else if (id === "linen") {
    let fibers = "", light = "", count = 0;
    const step = Math.max(7, (w + h) / 300), text: RGB = dark ? [233, 238, 246] : [24, 33, 46];
    for (let x = -h; x < w + h && count++ < 600; x += step) {
      fibers += `M${number(x)},0L${number(x + h)},${number(h)}`;
      light += `M${number(x)},${number(h)}L${number(x + h)},0`;
    }
    face += pathElement(fibers, text, (dark ? .10 : .055) * detail, dark ? .85 : .65)
      + pathElement(light, text, (dark ? .075 : .045) * detail, dark ? .70 : .55);
  } else if (id === "mesh") {
    const fields: readonly [RGB, number, number, number, number][] = [
      [spec.accent, dark ? .25 : .15, 0, 0, Math.max(w, h) * .95],
      [spec.accent2, dark ? .22 : .105, w, h, Math.max(w, h) * .90],
      [spec.accent3, dark ? .18 : .07, w, 0, Math.max(w, h) * .85],
    ];
    fields.forEach(([color, alpha, cx, cy, radius], i) => {
      defs += `<radialGradient id="field${i}" gradientUnits="userSpaceOnUse" cx="${number(cx)}" cy="${number(cy)}" r="${number(radius)}"><stop stop-color="${rgb(color)}" stop-opacity="${number(alpha)}"/><stop offset="1" stop-color="${rgb(color)}" stop-opacity="0"/></radialGradient>`;
      face += `<rect width="100%" height="100%" fill="url(#field${i})"/>`;
    });
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${number(w)}" height="${number(h)}" viewBox="0 0 ${number(w)} ${number(h)}" preserveAspectRatio="none" color-interpolation="sRGB"><defs>${defs}</defs>${face}</svg>`;
}
function cachedFace(spec: FaceSpec) {
  const key = JSON.stringify(spec);
  let face = faceCache.get(key);
  if (face) faceCache.delete(key);
  else face = { svg: buildSvg(spec) };
  faceCache.set(key, face);
  if (faceCache.size > MAX_CACHE) faceCache.delete(faceCache.keys().next().value!);
  return face;
}
/** Pure, deterministic export for static CSS fallbacks and non-DOM tooling. */
export function createMaterialFaceSvg(id: RefinedMaterial, theme: "light" | "dark", width: number, height: number, options: MaterialFaceOptions = {}): string {
  return cachedFace(normalize(id, theme, width, height, options)).svg;
}

const targets = ".panel,.sidebar,.topbar,.appearance-pop,.popover,.task-dialog,dialog.detail,.btn:not(.primary):not(.ghost),.mini-btn:not(.primary):not(.ghost):not(.danger),.icon-btn,.appearance-btn,.input,.side-note,.status-chip,[data-sunny-material-preview]";
const controls = ".btn,.mini-btn,.icon-btn,.appearance-btn,.input,.status-chip";
type ManagedSurface = { previousAttribute: string | null; previousFace: string; previousPriority: string; key: string };

/** Automatically attach only the six approved material faces; cleanup restores owned properties.
 * Resize and attribute/DOM notifications share one pending RAF, never a continuous render loop.
 */
export function installMaterialRefinements(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined"
    || typeof ResizeObserver === "undefined" || typeof MutationObserver === "undefined" || !document.body) return () => {};
  const root = document.documentElement;
  const managed = new Map<HTMLElement, ManagedSurface>();
  let disposed = false, queued = 0;
  // Resolve CSS colour expressions through a hidden text colour; never sample rendered pixels.
  const colorProbe = document.createElement("span");
  colorProbe.hidden = true;
  colorProbe.setAttribute("aria-hidden", "true");
  const forcedColors = typeof window.matchMedia === "function" ? window.matchMedia("(forced-colors: active)") : null;
  function schedule() { if (!disposed && !queued) queued = window.requestAnimationFrame(update); }
  let resize: ResizeObserver | undefined;
  let rootObserver: MutationObserver | undefined;
  let bodyObserver: MutationObserver | undefined;
  function detach(node: HTMLElement, state: ManagedSurface) {
    resize?.unobserve(node);
    if (state.previousAttribute == null) node.removeAttribute("data-sunny-material");
    else node.setAttribute("data-sunny-material", state.previousAttribute);
    if (state.previousFace) node.style.setProperty("--sunny-material-face", state.previousFace, state.previousPriority);
    else node.style.removeProperty("--sunny-material-face");
    managed.delete(node);
  }
  function computedAccent(name: string, style: CSSStyleDeclaration) {
    const value = style.getPropertyValue(name).trim();
    colorProbe.style.color = "";
    // Resolve wide-gamut / OKLCH host colours into the native renderer's sRGB space.
    colorProbe.style.color = `color-mix(in srgb,${value} 100%,transparent)`;
    if (!colorProbe.style.color) colorProbe.style.color = value;
    return colorProbe.style.color ? getComputedStyle(colorProbe).color : undefined;
  }
  function update() {
    queued = 0;
    if (disposed) return;
    try { refresh(); } catch { dispose(); }
  }
  function refresh() {
    const current = root.dataset.material ?? "", active = isRefinedMaterial(current);
    const desired = new Map<HTMLElement, RefinedMaterial>();
    if (!forcedColors?.matches) for (const node of root.querySelectorAll<HTMLElement>(targets)) {
      if (!(node instanceof HTMLElement)) continue;
      const preview = node.getAttribute("data-sunny-material-preview");
      if (preview !== null) {
        // Picker swatches intentionally show their own material even inside a glass popover.
        if (isRefinedMaterial(preview)) desired.set(node, preview);
      } else if (!node.closest(".sunny-glass,[data-sunny-glass],.on-hero") && active) desired.set(node, current);
    }
    for (const [node, state] of managed) if (!node.isConnected || !desired.has(node)) detach(node, state);
    if (!desired.size) return;
    const style = getComputedStyle(root), theme = root.dataset.theme === "dark" ? "dark" : "light";
    const palette: MaterialFaceOptions = {
      accent: computedAccent("--accent", style), accent2: computedAccent("--accent-2", style), accent3: computedAccent("--accent-3", style),
      multicolor: multiIds.has(root.dataset.color ?? ""),
    };
    for (const [node, id] of desired) {
      let state = managed.get(node);
      if (!state) {
        state = { previousAttribute: node.getAttribute("data-sunny-material"), previousFace: node.style.getPropertyValue("--sunny-material-face"), previousPriority: node.style.getPropertyPriority("--sunny-material-face"), key: "" };
        managed.set(node, state); resize?.observe(node);
      }
      const width = node.offsetWidth, height = node.offsetHeight;
      if (width < 1 || height < 1) continue;
      const detail = node.hasAttribute("data-sunny-material-preview") || node.matches(controls) ? .8 : 1;
      const spec = normalize(id, theme, width, height, { ...palette, detail });
      const key = JSON.stringify(spec);
      if (key === state.key) continue;
      const face = cachedFace(spec);
      face.url ??= `url("data:image/svg+xml,${encodeURIComponent(face.svg)}")`;
      node.setAttribute("data-sunny-material", id);
      node.style.setProperty("--sunny-material-face", face.url);
      state.key = key;
    }
  }
  function dispose() {
    if (disposed) return;
    disposed = true; window.cancelAnimationFrame(queued);
    rootObserver?.disconnect(); bodyObserver?.disconnect(); resize?.disconnect();
    forcedColors?.removeEventListener("change", schedule);
    for (const [node, state] of managed) detach(node, state);
    managed.clear(); colorProbe.remove();
  }
  try {
    resize = new ResizeObserver(schedule);
    rootObserver = new MutationObserver(schedule);
    bodyObserver = new MutationObserver(schedule);
    document.body.append(colorProbe);
    rootObserver.observe(root, { attributes: true, attributeFilter: ["data-theme", "data-material", "data-color", "data-corner", "style"] });
    bodyObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "data-sunny-material-preview", "data-sunny-glass"] });
    forcedColors?.addEventListener("change", schedule);
    update();
    return dispose;
  } catch {
    dispose();
    return () => {};
  }
}
