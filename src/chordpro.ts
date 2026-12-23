import { isSectionName } from "./sectionNames.ts";
import type { Song } from "./songs";

export const SHARP = [
  "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"
];
export const FLAT = [
  "C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"
];
export const FLAT_KEYS = new Set(["F", "Bb", "Eb", "Ab", "Db"]);
export const KEY_CHOICES = [
  "C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"
];

export const noteIndex = (n: string) => { const i = SHARP.indexOf(n); return i >= 0 ? i : FLAT.indexOf(n); };

export const splitKey = (key: string) => {
  const m = (key || "C").match(/^([A-G][#b]?)(.*)$/);
  return { root: m ? m[1] : "C", suffix: m ? m[2] : "" };
};

// every note name in a chord symbol: the root, a slash bass ("C/E"), and each chord of a pair charted in one
// bracket ("Am7 - C2"); letters inside a quality ("sus", "add", "b5") never follow one of these boundaries
const NOTE_NAMES = /(^|[\s/|(,\-–])([A-G][#b]?)/g;

export const transposeChord = (chord: string, shift: number, useFlats: boolean) => {
  if (shift % 12 === 0) return chord; // nothing moves, so keep the writer's own spelling
  const scale = useFlats ? FLAT : SHARP;
  return chord.replace(NOTE_NAMES, (_, before: string, note: string) => before + scale[(noteIndex(note) + shift + 12) % 12]);
};

// "m", "min" and "m7" are minor; "maj" is not
const isMinor = (suffix: string) => /^m(?!aj)/.test(suffix);

/** Whether a chart in this key is spelled with flats: a minor key takes the signature of its relative major. */
export const usesFlats = (root: string, suffix = "") => {
  if (!isMinor(suffix)) return FLAT_KEYS.has(root);
  return !root.includes("#") && (root === "Eb" || FLAT_KEYS.has(FLAT[(noteIndex(root) + 3) % 12]));
};

/** The root `shift` semitones from `root`, spelled the way a chart in that key would write it. */
export const rootAt = (root: string, shift: number, suffix = "") => {
  const idx = (noteIndex(root) + shift + 12) % 12;
  return usesFlats(FLAT[idx], suffix) ? FLAT[idx] : SHARP[idx];
};

/** The keys with the one in use spelled as it is stored ("Abm" for "G#m"), so a select bound to it finds its option. */
const withKey = (keys: string[], inUse: string) => (!inUse || keys.includes(inUse) ? keys : keys.map(k => (sameKey(k, inUse) ? inUse : k)));

/** The twelve roots a key picker offers, spelled for a major or a minor song ("C#m", not "Dbm") except the roots in use, which keep their own spelling. */
export const keyRoots = (suffix = "", ...inUse: string[]) => inUse.reduce(withKey, isMinor(suffix) ? SHARP.map((_, i) => rootAt("C", i, suffix)) : KEY_CHOICES);

/** Key choices for a picker: the package's published keys first, every other root as a preview; `selected` keeps its own spelling. */
export function keyChoices(song: Pick<Song, "songKey" | "publishedKeys" | "recommendedKey">, selected = ""): { published: string[]; preview: string[] } {
  const { root, suffix } = splitKey(song.songKey);
  const published = [...new Set((song.publishedKeys?.length ? song.publishedKeys : [song.songKey, song.recommendedKey]).filter(Boolean) as string[])];
  const roots = new Set(published.map(k => noteIndex(splitKey(k).root)));
  const preview = keyRoots(suffix, root).filter(k => !roots.has(noteIndex(k))).map(k => k + suffix);
  return { published: withKey(published, selected), preview: withKey(preview, selected) };
}

/** Signed semitones from one root to another, -5..6 — what audio pitch-shift and abcjs visualTranspose want. */
export const semitonesBetween = (from: string, to: string) => {
  const s = (noteIndex(to) - noteIndex(from) + 12) % 12;
  return s > 6 ? s - 12 : s;
};

/** How the chords are written once a key and capo are chosen — the one arithmetic the song page, /print, setlists, and packs share. */
export function chartShapes(song: { songKey: string }, key: string, capo: number) {
  const { root: origRoot, suffix } = splitKey(song.songKey);
  const { root: selRoot } = splitKey(key || song.songKey);
  const shift = (noteIndex(selRoot) - noteIndex(origRoot) + 12) % 12;
  const shapeRoot = capo ? rootAt(selRoot, -capo, suffix) : selRoot;
  return { keyLabel: selRoot + suffix, shapeLabel: shapeRoot + suffix, shift, dispShift: (shift - capo + 12) % 12, useFlats: usesFlats(shapeRoot, suffix) };
}

export interface Segment { chord?: string; text: string; }
export interface Stanza { label: string; lines: Segment[][]; }

const lineSegments = (line: string): Segment[] => {
  const parts = line.split(/\[([^\]]+)\]/);
  const segments: Segment[] = [];
  if (parts[0]) segments.push({ text: parts[0] });
  for (let i = 1; i < parts.length; i += 2) segments.push({ chord: parts[i], text: parts[i + 1] || "" });
  return segments;
};

// "Verse 1:", "Verse 1," and "CHORUS: (2x)" name the same sections as "Verse 1" and "CHORUS (2x)"
const tidyLabel = (label: string) => label.replace(/:(?=\s|$)|,\s*$/g, "").replace(/\s+/g, " ").trim();

/** "(Chorus x2)", "Chorus x2" and "Chorus x2:" name the same section: one pair of surrounding parentheses and a trailing colon dropped. */
export const unparen = (label: string) => {
  const t = (label || "").trim();
  const m = t.match(/^\((.*)\)$/);
  return tidyLabel(m ? m[1] : t);
};

/**
 * Timing stanzas as Lead worship plays them: a verse with a blank line inside it times as "Verse 1" plus unlabelled
 * blocks, and a run that ends the verse where the next block starts skips the rest of it. Each unlabelled block joins
 * the labelled stanza before it; blocks before any label, or a song with none, stay as they are.
 */
export function foldUnlabelled<T extends { label: string; lines: unknown[] }>(stanzas: T[]): T[] {
  const out: T[] = [];
  for (const s of stanzas) {
    const prev = out[out.length - 1];
    if (!s.label.trim() && prev?.label.trim()) out[out.length - 1] = { ...prev, lines: [...prev.lines, ...s.lines] };
    else out.push(s);
  }
  return out;
}

// a bare "PRE" is how many charts shorten the pre-chorus; BARE_LABEL only takes it as the whole line, so "Precious" stays a lyric
const HEADING = "(?:(?:pre[- ]?)?(?:verse|chorus|bridge|refrain|intro(?:duction)?|outro|tag|interlude|ending|coda|instrumental|turnaround)|pre)";
// "Chorus3" counts too: the heading word may run straight into its number
// "Repeat Chorus" / "REPEAT CHORUS 1" head a repeated section the same way "(Repeat Chorus)" does
const BARE_LABEL = new RegExp(String.raw`^(?:repeat\s+)?${HEADING}(?:\b|(?=\d))(?:[\s\d.:,/&+()x-]|${HEADING}|one|two|three|four|five|six)*$`, "i");
// a heading in any language songs are shared in ("Einleitung", "Verso 1"): the whole line, never a lyric that starts with one
const isHeading = (line: string) => BARE_LABEL.test(line) || isSectionName(line);
const CHORDS = /\[[^\]]*\]/g;
const COMMENT_DIRECTIVE = /^\s*\{\s*(?:c|ci|comment|comment_italic)\s*:\s*(.+?)\s*\}\s*$/i;

/**
 * The section label a chart line spells, or null when it's a sung line. A label is a known heading
 * ("Verse 1", "Pre-Chorus", "Chorus3", "Verse 1:"), a ChordPro comment ("{c: Intro}"), or, as writers
 * often mark them, any chord-free line wrapped in parentheses — "(Chorus x2)" reads as "Chorus x2".
 * Names in other languages come from section-names.json. The API's DuplicateHelper.sectionLabel and the content repo's lib.mjs sectionLabelOf apply the same rule.
 */
export function sectionLabel(line: string): string | null {
  const comment = line.match(COMMENT_DIRECTIVE);
  if (comment) return tidyLabel(comment[1]) || null;
  const bare = line.replace(CHORDS, "").trim();
  if (/^\(.+\)$/.test(bare) && !line.includes("[")) return unparen(bare);
  return isHeading(bare) ? tidyLabel(bare) : null;
}

// harvested lyrics-only files often put a blank line between every line, so each line
// parses as a label with no body. Fold those into real sections so Jump to / slides / print
// don't get one entry per lyric line. Here a parenthesised line is a stage direction
// ("(Mary sings verse 1)") unless it names a known heading.
const isDirective = (line: string) => /^\s*[>{]/.test(line);

function foldLoneLabels(lines: string[]): Stanza[] {
  const out: Stanza[] = [];
  for (const line of lines) {
    if (isDirective(line)) continue;
    if (isHeading(unparen(line))) { out.push({ label: unparen(line), lines: [] }); continue; }
    if (!out.length) out.push({ label: "Lyrics", lines: [] });
    out[out.length - 1].lines.push(lineSegments(line));
  }
  return out;
}

const sung = (line: Segment[]) => line.some(s => s.text.trim());

// chordPro: stanzas separated by blank lines, first line = label when it reads as one (see sectionLabel),
// chords inline as [D]. A block that opens on a sung line has no label — never eat a lyric as one —
// and carries on a stanza that so far holds only its label and chords ("(Bridge)" + a chord line).
// A {c: …} comment starts its own stanza even with no blank line before it; one straight after a label
// ("Verse 2" + "{c: Coro}" in harvested translations) is dropped, so the stanza keeps the label the form uses.
function splitAtComments(block: string[]): string[][] {
  const out: string[][] = [[]];
  for (const line of block) {
    const cur = out[out.length - 1];
    if (cur.length && COMMENT_DIRECTIVE.test(line)) {
      if (cur.length === 1 && sectionLabel(cur[0])) continue;
      out.push([]);
    }
    out[out.length - 1].push(line);
  }
  return out;
}

export function parseChordPro(chordPro: string): Stanza[] {
  const blocks = (chordPro || "").split(/\r?\n\s*\r?\n/).map(b => b.split(/\r?\n/).filter(l => l.trim() !== "")).filter(b => b.length).flatMap(splitAtComments);
  if (blocks.every(b => b.length === 1)) return foldLoneLabels(blocks.map(b => b[0].trim()));
  const stanzas: Stanza[] = [];
  for (const block of blocks) {
    const label = sectionLabel(block[0]) ?? (isDirective(block[0]) ? block[0].trim() : null);
    const lines = (label === null ? block : block.slice(1)).map(lineSegments);
    const prev = stanzas[stanzas.length - 1];
    if (label === null && prev && prev.label && !prev.lines.some(sung)) prev.lines.push(...lines);
    else stanzas.push({ label: label ?? "", lines });
  }
  return stanzas;
}

// Nashville numbers: chord root → scale degree of the original key (flats for non-diatonic roots); invariant under transpose and capo.
// ponytail: degrees are always major-scale relative to the tonic — a minor key reads 1m, b3, 4m, 5m, b6, b7, which is how most Nashville charts write minor
const DEGREES = [
  "1", "b2", "2", "b3", "3", "4", "b5", "5", "b6", "6", "b7", "7"
];
const nashRoot = (note: string, keyRoot: string) => DEGREES[(noteIndex(note) - noteIndex(keyRoot) + 12) % 12];
const nashvilleOne = (chord: string, keyRoot: string) => {
  const m = chord.match(/^([A-G][#b]?)([^/]*)(?:\/([A-G][#b]?))?$/);
  if (!m) return chord;
  return nashRoot(m[1], keyRoot) + m[2] + (m[3] ? "/" + nashRoot(m[3], keyRoot) : "");
};

// each chord of a pair charted in one bracket ("Am7 - C2") gets its number
export const toNashville = (chord: string, keyRoot: string) =>
  chord.split(/(\s*[-–|]\s*|\s+)/).map((part, i) => (i % 2 ? part : nashvilleOne(part, keyRoot))).join("");

export interface LintIssue { level: "error" | "warn"; line: number; message: string; vars?: Record<string, string>; }

const SECTION_DIRECTIVE = /^\s*\{\s*(verse|chorus|bridge|sov|soc|sob|start_of_\w+)\b/i;
const KEY_DIRECTIVE = /^\s*\{\s*k(?:ey)?\s*:\s*([^}]*)\}/i;
const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10];

// pitch classes of the diatonic triad roots — major scale, or natural minor for an "m" key
const diatonic = (key: string) => {
  const { root, suffix } = splitKey(key);
  const base = noteIndex(root);
  if (base < 0) return null;
  return new Set((isMinor(suffix) ? MINOR_STEPS : MAJOR_STEPS).map(s => (base + s) % 12));
};

const sameKey = (a: string, b: string) => {
  const x = splitKey(a), y = splitKey(b);
  return noteIndex(x.root) === noteIndex(y.root) && isMinor(x.suffix) === isMinor(y.suffix);
};

// Advisory checks for the submit form: bracket damage is an error, everything else is a nudge.
export function lintChordPro(text: string, key?: string): LintIssue[] {
  const issues: LintIssue[] = [];
  const lines = (text || "").split(/\r?\n/);
  const scale = key ? diatonic(key) : null;
  const outside = new Map<string, number>();
  let hasSection = false;

  lines.forEach((line, i) => {
    const n = i + 1;
    let open = false, broken = false;
    for (const ch of line) {
      if (ch === "[") { if (open) { broken = true; break; } open = true; } else if (ch === "]") { if (!open) { broken = true; break; } open = false; }
    }
    if (broken || open) issues.push({ level: "error", line: n, message: "Unmatched bracket — every [ needs a closing ]." });

    if (SECTION_DIRECTIVE.test(line) || sectionLabel(line) !== null) hasSection = true;

    const declared = line.match(KEY_DIRECTIVE);
    if (declared && key && declared[1].trim() && !sameKey(declared[1].trim(), key)) {
      issues.push({ level: "warn", line: n, message: "Key directive {declared} disagrees with the song key {key}.", vars: { declared: declared[1].trim(), key } });
    }

    // looks like a chord but has no A–G root ([H], [Hm7]): the transposer and the chart can't read it
    for (const m of line.matchAll(/\[([^\]]+)\]/g)) {
      if (/^[H-Zh-z][#b]?(m|maj|min|dim|aug|sus|add)?\d*$/.test(m[1].trim()) && !/^x$/i.test(m[1].trim())) issues.push({ level: "warn", line: n, message: "[{chord}] isn’t a chord we can read — use A–G (German H is B).", vars: { chord: m[1].trim() } });
    }

    if (!scale) return;
    for (const m of line.matchAll(/\[([^\]]+)\]/g)) {
      const chord = m[1].trim();
      const root = chord.match(/^([A-G][#b]?)/);
      if (!root || scale.has(noteIndex(root[1]))) continue;
      if (!outside.has(chord)) outside.set(chord, n);
    }
  });

  if (!hasSection && lines.length > 8) issues.push({ level: "warn", line: 1, message: "No section labels — start each section with its name (Verse 1, Chorus…)." });

  if (outside.size > 2) {
    issues.push({ level: "warn", line: Math.min(...outside.values()), message: "Chords outside {key}: {chords}", vars: { key: key || "", chords: [...outside.keys()].join(", ") } });
  }

  return issues.sort((a, b) => a.line - b.line);
}
