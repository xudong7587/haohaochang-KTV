import { canEnqueue } from "./resource-manifest.js";

export function createSungPlaylist(store, roomId, cache) {
  const { db } = store;
  const recordPlay = db.prepare(`
    INSERT INTO sung_songs (room_id, song_id, plays, last_played)
    VALUES (?, ?, 1, ?)
    ON CONFLICT(room_id, song_id) DO UPDATE
    SET plays=plays+1, last_played=excluded.last_played
  `);
  const query = `
    SELECT s.id,s.title,s.artist,s.duration,s.mode,s.status,
           CASE WHEN s.poster!='' THEN 1 ELSE 0 END AS hasPoster,
           p.plays
    FROM sung_songs p JOIN songs s ON s.id=p.song_id
    WHERE p.room_id=? AND s.status='ready'
  `;
  const ranked = db.prepare(
    query + " ORDER BY p.plays DESC, p.last_played DESC, s.id",
  );
  const shuffled = db.prepare(query + " ORDER BY RANDOM()");

  function available(statement, limit, excluded = new Set()) {
    const songs = [];
    if (limit <= 0) return songs;
    for (const song of statement.iterate(roomId)) {
      if (excluded.has(song.id) || !canEnqueue(store, song, cache)) continue;
      songs.push(song);
      if (songs.length === limit) break;
    }
    return songs;
  }

  return {
    record: (id) => recordPlay.run(roomId, id, Date.now()),
    list: () =>
      available(ranked, 300).map((song) => ({
        ...song,
        posterVersion: store.get("poster-source:" + song.id)?.hash || "",
      })),
    random: (count, excluded) => available(shuffled, count, excluded),
  };
}
