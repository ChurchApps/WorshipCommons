// Index pages that reach every song by plain links: English titles by first letter, other languages one page each.
// Shared by the React app (pages/Browse.tsx) and tools/prerender.mjs, like src/collections.mjs.
import { folderSlug } from "./slug.mjs";

export const BROWSE_PATH = "/songs/a-z";
// a language with fewer songs is listed on the index itself instead of on a page of its own
const MIN_LANGUAGE_SONGS = 5;

const byTitle = (a, b) => String(a.title).localeCompare(String(b.title));
const languageOf = (song) => song.language || "English";

/** "A" to "Z" by the first letter or digit of the title without its accent; "#" for anything else. */
export function letterOf(title) {
  const first = String(title || "").normalize("NFD").match(/[\p{L}\p{N}]/u)?.[0].toUpperCase() || "";
  return /^[A-Z]$/.test(first) ? first : "#";
}

/**
 * @typedef {import("./collections.mjs").CollectionSong} BrowseSong
 * @typedef {{ kind: "letter" | "language", name: string, path: string, songs: any[] }} BrowsePage
 * @param {any[]} songs
 * @returns {{ letters: BrowsePage[], languages: BrowsePage[], others: any[] }}
 */
export function browseIndex(songs) {
  const letters = new Map(), languages = new Map();
  for (const song of [...songs].sort(byTitle)) {
    const english = languageOf(song) === "English";
    const [group, name] = english ? [letters, letterOf(song.title)] : [languages, languageOf(song)];
    group.set(name, [...(group.get(name) || []), song]);
  }
  const page = (kind, path) => ([name, list]) => ({ kind, name, path: path(name), songs: list });
  const all = [...languages.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  return {
    letters: [...letters.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(page("letter", n => `${BROWSE_PATH}/${n === "#" ? "0-9" : n.toLowerCase()}`)),
    languages: all.filter(([, list]) => list.length >= MIN_LANGUAGE_SONGS).map(page("language", n => `/songs/language/${folderSlug(n)}`)),
    others: all.filter(([, list]) => list.length < MIN_LANGUAGE_SONGS).flatMap(([, list]) => list)
  };
}
