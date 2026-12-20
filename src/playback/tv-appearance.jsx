import React, { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { Modal } from "../components.jsx";
import palettes from "../../shared/tv/raw/tv_palettes.json";

const preference = "haohaochang.tvPalette";
const violet = palettes.find((item) => item.id === "violet");
const groups = [
  { title: "单色", items: palettes.filter((item) => item.dark.length === 1) },
  { title: "多色", items: palettes.filter((item) => item.dark.length > 1) },
];

function readPalette() {
  try {
    const id = localStorage.getItem(preference);
    return palettes.find((item) => item.id === id) || violet;
  } catch {
    return violet;
  }
}

// Older TV WebViews don't support color-mix(). Preserve the preset's hue
// while keeping even the lightest QR ink dark enough for a white background.
function shade(hex, fraction) {
  const rgb = hex
    .match(/[a-f\d]{2}/gi)
    .map((v) => Math.round(parseInt(v, 16) * fraction));
  return `rgb(${rgb.join(", ")})`;
}

function tokens({ dark, light }) {
  return {
    "--tv-accent": dark[0],
    "--tv-highlight": dark[1] || dark[0],
    "--tv-action": `linear-gradient(140deg, ${light[0]}, ${shade(light[1] || light[0], 0.82)})`,
    "--tv-selected": dark[0] + "26",
    "--tv-focus": dark[2] || dark[0],
    "--tv-ink": shade(light[0], 0.62),
  };
}

export function useTvAppearance(enabled) {
  const [selected, setSelected] = useState(() => enabled && readPalette());
  const [preview, setPreview] = useState(null);
  const [temporary, setTemporary] = useState(false);
  if (!enabled) return {};
  function choose(item) {
    setSelected(item);
    setPreview(item);
    try {
      localStorage.setItem(preference, item.id);
      setTemporary(false);
    } catch {
      setTemporary(true);
    }
  }
  return {
    style: tokens(preview || selected),
    open: () => setPreview(selected),
    dialog: preview && (
      <TvPalette
        selected={selected}
        preview={preview}
        temporary={temporary}
        choose={choose}
        previewItem={setPreview}
        close={() => setPreview(null)}
      />
    ),
  };
}

function TvPalette({
  selected,
  preview,
  temporary,
  choose,
  previewItem,
  close,
}) {
  const current = useRef(null);
  useEffect(() => {
    current.current?.focus();
  }, []);
  return (
    <Modal className="tv-palette" title="主题配色" close={close}>
      <div className="tv-palette-status">
        <strong>{preview.name}</strong>
        <span role="status">
          {preview !== selected
            ? "按确定应用"
            : temporary
              ? "已应用，浏览器未能保存"
              : "已应用到本机"}
        </span>
      </div>
      {groups.map(({ title, items }) => (
        <section key={title} aria-label={title}>
          <h3>{title}</h3>
          <div className="tv-swatches">
            {items.map((item) => (
              <button
                key={item.id}
                ref={selected === item ? current : null}
                aria-pressed={selected === item}
                onFocus={() => previewItem(item)}
                onMouseMove={() => previewItem(item)}
                onClick={() => choose(item)}
              >
                <span className="tv-swatch" aria-hidden="true">
                  {item.dark.map((color) => (
                    <i key={color} style={{ background: color }} />
                  ))}
                </span>
                {item.name}
                {selected === item && <Check size={15} aria-hidden="true" />}
              </button>
            ))}
          </div>
        </section>
      ))}
    </Modal>
  );
}

export function TvQr(props) {
  return (
    <span className="tv-qr-paper">
      <img {...props} />
    </span>
  );
}
