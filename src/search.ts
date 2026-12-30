import type { Song } from "./songs";

// Fold Latin accents without losing vowel signs in Malayalam or letters such as й.
export const fold = (value: string) => value.toLowerCase().normalize("NFD")
  .replace(/(\p{Script=Latin})\p{M}+/gu, "$1").normalize("NFC")
  .replace(/['’]/g, "").replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();

export function searchIndex(songs: Song[]) {
  const families = new Map<string, string[]>();
  for (const s of songs) {
    const root = s.parentSongId || s.id;
    families.set(root, [...(families.get(root) || []), s.title]);
  }
  return songs.map(song => {
    const title = fold(song.title);
    const metadata = fold([song.writer, song.scripture, song.themes, song.firstLine, song.tune].join(" "));
    // a translation is also found by its other titles: "silent night german" finds Stille Nacht
    return { song, title, metadata, all: ` ${title} ${metadata} ${fold(`${song.language || ""} ${families.get(song.parentSongId || song.id)!.join(" ")}`)} ` };
  });
}

const KEY_WORDS = /\b(?:in )?(?:the )?key of [a-g](?: (?:sharp|flat))?(?: (?:major|minor))?\b/g;
// what people type around a song's name, and small words that say nothing on their own
const FILLER = new Set("chord chords lyric lyrics song songs hymn hymns sheet music pdf free tab tabs a an the of by in for and to about with".split(" "));
const BOOKS: Record<string, string> = { ps: "psalm", psa: "psalm", pss: "psalm", psalms: "psalm", mt: "matthew", mk: "mark", lk: "luke", jn: "john" };

/** A folded query with Bible book short forms spelled out ("ps 23" → "psalm 23"). */
const expandBooks = (query: string) => query.replace(/\b([a-z]+)(?= \d)/g, w => BOOKS[w] || w);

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

function nearTitle(title: string, words: string[]) {
  if (words.length > 8 || !words.some(w => w.length >= 4)) return false;
  const parts = title.split(" ");
  return parts.some((_, i) => words.every((w, j) => near(w, parts[i + j] || "")));
}

export function searchMatches(index: ReturnType<typeof searchIndex>, lyrics: Map<string, string>, query: string) {
  const matches = new Map<Song, number>();
  if (!query) return matches;
  const full = expandBooks(query);
  // "amazing grace chords in the key of g" also searches as "amazing grace"
  // unless a title really says that ("A New Song")
  const titled = index.some(({ title }) => title.includes(full));
  const words = titled ? full.split(" ") : full.replace(KEY_WORDS, " ").split(" ").filter(w => w && !FILLER.has(w));
  const phrases = [...new Set([query, full, words.join(" ")])].filter(Boolean);
  for (const { song, title, metadata, all } of index) {
    const lyric = lyrics?.get(song.id);
    if (phrases.includes(title)) matches.set(song, 0);
    else if (phrases.some(p => title.includes(p))) matches.set(song, 1);
    else if (phrases.some(p => metadata.includes(p))) matches.set(song, 2);
    else if (lyric && phrases.some(p => lyric.includes(p))) matches.set(song, 3);
    else if (phrases.some(p => nearTitle(title, p.split(" ")))) matches.set(song, 4);
    // the words in any order, spread over title, writer, theme, scripture and language
    else if (words.length && words.every(w => all.includes(/^\d+$/.test(w) ? ` ${w} ` : ` ${w}`))) matches.set(song, 5);
  }
  return matches;
}
