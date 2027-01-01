/**
 * Classify the rendered backdrop before counting. A separable box kernel reaches
 * both edges even from the opposite edge. Outside samples are transparent, so
 * the unpremultiplied red channel is the same dark-area fraction at every pixel.
 * Only glyph geometry reaches JS. The compositor follows scrolling and image loads.
 */
let serial = 0;
export function installInkFilters(node: HTMLElement) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.style.cssText = "position:fixed;width:0;height:0;pointer-events:none";
  const id = "sunny-ink-" + ++serial;
  function add(parent: SVGElement, tag: string, attrs: Record<string, string>) {
    const child = document.createElementNS(ns, tag);
    for (const [name, value] of Object.entries(attrs)) child.setAttribute(name, value);
    parent.append(child);
    return child;
  }
  function filter(key: string, width: number, height: number, accent: boolean) {
    const f = add(svg, "filter", { id: id + key, x:"0%", y:"0%", width:"100%", height:"100%",
      "color-interpolation-filters":"sRGB" });
    // Same cutoff as SunnyTV (0.5 / 1.09). Count dark pixels, not mean brightness.
    add(f, "feColorMatrix", { values:"-212.6 -715.2 -72.2 0 459  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" });
    for (const [axis, size] of [width, height].entries()) {
      const n = 2 * Math.ceil(size * devicePixelRatio + 1) + 1;
      add(f, "feConvolveMatrix", { order: axis ? "1 " + n : n + " 1", edgeMode:"none",
        kernelMatrix: Array(n).fill("1").join(" ") });
    }
    // Turn the vote into a binary mask. No intermediate grey, even for a tie.
    add(f, "feColorMatrix", { values:"0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 0 0 0 0" });
    const binary = add(f, "feComponentTransfer", { result:"vote" });
    add(binary, "feFuncA", { type:"discrete", tableValues:"0 1" });
    add(f, "feFlood", { "flood-color":accent ? "color-mix(in srgb, var(--accent) 24%, white)" : "white" });
    add(f, "feComposite", { in2:"vote", operator:"in", result:"light" });
    add(f, "feFlood", { "flood-color":accent ? "color-mix(in srgb, var(--accent) 38%, black)" : "black" });
    add(f, "feComposite", { in:"light", operator:"over" });
    node.style.setProperty("--sunny-ink-" + key, 'url("#' + f.id + '")');
  }
  let previous = "";
  function resize() {
    const label = node.querySelector<HTMLElement>(":scope > button[aria-current] > span");
    const width = label?.offsetWidth || 22, height = label?.offsetHeight || 18;
    const geometry = [devicePixelRatio, width, height].join(":");
    if (geometry === previous) return;
    previous = geometry;
    svg.replaceChildren();
    filter("icon", 22, 22, false);
    filter("active", 22, 22, true);
    filter("label", width, height, true);
  }
  document.body.append(svg);
  const sizes = new ResizeObserver(resize);
  function watch() {
    sizes.disconnect();
    for (const label of node.querySelectorAll(":scope > button > span")) sizes.observe(label);
    resize();
  }
  const buttons = new MutationObserver(watch);
  buttons.observe(node, { childList:true, subtree:true, attributes:true, attributeFilter:["aria-current"] });
  window.addEventListener("resize", resize);
  watch();
  return () => {
    buttons.disconnect();
    sizes.disconnect();
    window.removeEventListener("resize", resize);
    svg.remove();
    for (const key of ["icon","active","label"]) node.style.removeProperty("--sunny-ink-" + key);
  };
}
