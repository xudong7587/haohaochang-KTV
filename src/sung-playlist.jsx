import React from "react";
import "./sung-playlist.css";

export function SungPlaylistActions({ disabled, onRandom }) {
  return (
    <aside
      className="initial-picker sung-playlist-actions"
      aria-label="随机点歌"
    >
      {[10, 20, 30].map((count) => (
        <button
          key={count}
          type="button"
          disabled={disabled}
          onClick={() => onRandom(count)}
        >
          随机点 {count} 首
        </button>
      ))}
    </aside>
  );
}
