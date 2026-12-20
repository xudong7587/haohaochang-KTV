import React, { useState } from "react";
import { Disc3 } from "lucide-react";
export function posterUrl(song, token) {
  return `/api/poster/${encodeURIComponent(song.id || song.song_id)}?token=${encodeURIComponent(token)}&v=${encodeURIComponent(song.posterVersion || song.posterSource?.hash || "")}`;
}
export function SongArtwork({
  song,
  token,
  className = "",
  size = 36,
  sleeve = false,
}) {
  const url = posterUrl(song, token);
  const [failed, setFailed] = useState("");
  return song.hasPoster && failed !== url ? (
    <img
      className={className}
      src={url}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(url)}
    />
  ) : sleeve ? (
    <span
      className="tv-sleeve"
      data-art={sleeveIndex(song.title)}
      aria-hidden="true"
    />
  ) : (
    <Disc3 size={size} aria-hidden="true" />
  );
}

// Match Android String.hashCode so an unillustrated song keeps its artwork.
function sleeveIndex(title = "") {
  let hash = 0;
  for (let i = 0; i < title.length; i++)
    hash = (31 * hash + title.charCodeAt(i)) | 0;
  return (hash ^ (hash >>> 8)) & 7;
}
