import { installInkFilters } from "./ink-filters";

/** Encode only the shape of each icon or label. The page behind it stays in the compositor. */
type Glyph = SVGSVGElement | HTMLSpanElement;

function maskSource(glyph: Glyph) {
  if (glyph instanceof SVGSVGElement) {
    // Support ordinary self-contained inline icons, including Phosphor's currentColor paths.
    // Keep the original for sprites, external artwork and other custom icon components.
    if (!glyph.hasAttribute("viewBox") || !glyph.childElementCount ||
        glyph.querySelector("use,image,foreignObject,script,style,animate")) return;
    const icon = glyph.cloneNode(true) as SVGSVGElement;
    icon.removeAttribute("style");
    icon.setAttribute("width", "22");
    icon.setAttribute("height", "22");
    return "data:image/svg+xml," + encodeURIComponent(new XMLSerializer().serializeToString(icon));
  }
  const label = glyph.textContent?.trim();
  if (!label || glyph.childElementCount) return;
  // Only the current label is visible. Measure all labels at the selected weight.
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const font = "700 12px " + getComputedStyle(glyph).fontFamily;
  ctx.font = font;
  const scale = Math.min(3, Math.max(2, window.devicePixelRatio));
  canvas.width = Math.ceil(ctx.measureText(label).width * scale);
  canvas.height = 18 * scale;
  if (!canvas.width) return;
  ctx.scale(scale, scale);
  ctx.font = font;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText(label, canvas.width / (2 * scale), 9);
  return canvas.toDataURL();
}

export function bindDockInk(node: HTMLElement) {
  const releaseFilters = installInkFilters(node);
  const masks = new Map<Glyph, string>();
  function release(glyph: Glyph) {
    masks.delete(glyph);
    glyph.style.removeProperty("--sunny-dock-glyph");
    glyph.removeAttribute("data-sunny-ink");
  }
  function sync() {
    const glyphs = new Set(node.querySelectorAll<Glyph>(":scope > button > :is(svg,span)"));
    for (const glyph of masks.keys()) if (!glyphs.has(glyph)) release(glyph);
    for (const glyph of glyphs) {
      const source = maskSource(glyph);
      if (masks.get(glyph) === source) continue;
      release(glyph);
      if (!source) continue;
      masks.set(glyph, source);
      // A restrictive img-src policy can block the data URL. Never hide the fallback
      // until the mask is available. Ignore decodes after unmount or a label change.
      const mask = new Image();
      mask.onload = () => {
        if (masks.get(glyph) !== source) return;
        glyph.style.setProperty("--sunny-dock-glyph", 'url("' + source + '")');
        glyph.setAttribute("data-sunny-ink", "");
      };
      mask.src = source;
    }
  }
  const observer = new MutationObserver(sync);
  observer.observe(node, { subtree:true, childList:true, characterData:true, attributes:true,
    attributeFilter:["d","viewBox","points","stroke-width","transform","fill","stroke"] });
  sync();
  return () => {
    observer.disconnect();
    releaseFilters();
    for (const glyph of masks.keys()) release(glyph);
  };
}
