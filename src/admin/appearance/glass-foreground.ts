/** Quiet the workspace under a clear sheet while retaining its actual tint and optics. */
export function watchGlassForeground(panel: HTMLElement) {
  // The live dock can overlap a dense list. Use a separate marker so a
  // simultaneous popover cannot remove its dimming when that popover closes.
  const dock = panel.matches(".sunny-studio > .sunny-dock-face");
  if (!dock && !panel.matches(".sunny-studio-picker, .sunny-more.panel")) return;
  const marker = dock ? "data-under-dock" : "data-under-glass";
  const page = panel.closest(".sunny-studio")?.querySelector(".sunny-main");
  if (!page) return;

  const cover = panel.matches(".sunny-studio-picker") ? page.querySelector<HTMLElement>(".library-cover") : null;
  const covered = new Set<Element>();
  let observer: IntersectionObserver | undefined;
  let frame = 0;
  function reset() {
    observer?.disconnect();
    observer = undefined;
    for (const el of covered) el.removeAttribute(marker);
    covered.clear();
    cover?.style.removeProperty("--picker-start");
    cover?.style.removeProperty("--picker-end");
  }

  // IntersectionObserver tracks scrolling natively. On resize or a content change,
  // keep existing markers until the new intersections arrive to avoid a visible flash.
  const measure = () => {
    frame = 0;
    if ((!dock && !panel.matches(":popover-open")) || panel.dataset.glassRenderer === "solid") {
      reset();
      return;
    }
    const {top, right, bottom, left} = panel.getBoundingClientRect();
    const margins = [-top, right - innerWidth, bottom - innerHeight, -left];
    observer?.disconnect();
    observer = new IntersectionObserver((entries, owner) => {
      if (owner !== observer) return;
      for (const {target, isIntersecting} of entries) {
        target.toggleAttribute(marker, isIntersecting);
        if (isIntersecting) covered.add(target);
        else covered.delete(target);
      }
    }, {rootMargin: margins.map(n => Math.round(n) + "px").join(" ")});
    const targets = new Set<Element>(page.querySelectorAll("input,textarea,select,svg,img,video,canvas,.btn,.sleeve,.tv-sleeve"));
    if (cover) {
      const offset = cover.getBoundingClientRect().left;
      cover.style.setProperty("--picker-start", (left - offset) + "px");
      cover.style.setProperty("--picker-end", (right - offset) + "px");
      targets.add(cover);
    }
    const text = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    while (text.nextNode()) {
      const parent = text.currentNode.parentElement;
      if (parent instanceof HTMLElement && text.currentNode.nodeValue?.trim()) targets.add(parent);
    }
    for (const el of covered) if (!targets.has(el)) {
      el.removeAttribute(marker);
      covered.delete(el);
    }
    for (const el of targets) {
      if (!el.closest("dialog")) observer.observe(el);
    }
  };
  function schedule() { if (!frame) frame = requestAnimationFrame(measure); }
  const resize = new ResizeObserver(schedule);
  resize.observe(panel);
  const changes = new MutationObserver(entries => {
    if (entries.some(e => e.type === "childList" || e.oldValue !== panel.dataset.glassRenderer)) schedule();
  });
  changes.observe(page, {childList:true, subtree:true});
  changes.observe(panel, {attributes:true, attributeFilter:["data-glass-renderer"], attributeOldValue:true});
  const events = new AbortController();
  panel.addEventListener("animationend", schedule, {signal:events.signal});
  panel.addEventListener("toggle", schedule, {signal:events.signal});
  window.addEventListener("resize", schedule, {signal:events.signal});
  measure();
  return () => {
    events.abort();
    resize.disconnect();
    changes.disconnect();
    cancelAnimationFrame(frame);
    reset();
  };
}
