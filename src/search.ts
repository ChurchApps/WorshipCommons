import { wcGet } from "./api";
import type { Song } from "./songs";

// Fold Latin accents without losing vowel signs in Malayalam or letters such as й.
export const fold = (value: string) => value.toLowerCase().normalize("NFD")
  .replace(/(\p{Script=Latin})\p{M}+/gu, "$1").normalize("NFC")
  .replace(/['’]/g, "").replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();

export function searchIndex(songs: Song[]) {
  return songs.map(song => ({
    song,
    title: fold(song.title),
    metadata: fold([song.writer, song.scripture, song.themes, song.firstLine, song.tune].join(" "))
  }));
}

// One omission, substitution, insertion or adjacent transposition in a title word.
function near(a: string, b: string) {
  if (a === b) return true;
  if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
  if (b.length > a.length) return a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

export function searchMatches(index: ReturnType<typeof searchIndex>, lyrics: Map<string, string>, query: string) {
  const matches = new Map<Song, number>();
  if (!query) return matches;
  const words = query.split(" ");
  for (const { song, title, metadata } of index) {
    if (title.includes(query)) matches.set(song, title === query ? 0 : 1);
    else if (metadata.includes(query)) matches.set(song, 2);
    else if (lyrics?.get(song.id)?.includes(query)) matches.set(song, 3);
    else if (words.length <= 8 && words.some(w => w.length >= 4)) {
      const parts = title.split(" ");
      if (parts.some((_, i) => words.every((w, j) => near(w, parts[i + j] || "")))) matches.set(song, 4);
    }
  }
  return matches;
}

let pending: Promise<Map<string, string>> | undefined;
export function lyricIndex() {
  if (!pending) {
    pending = wcGet("/songs/lyric-index").then((rows: { id: string; lyrics: string }[]) =>
      new Map(rows.map(r => [r.id, fold(r.lyrics)]))).catch(err => { pending = undefined; throw err; });
  }
  return pending;
}
