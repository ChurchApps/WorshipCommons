// Reads section-names.json, the list of section headings in every song language: is a line a heading, and which kind of
// section does a label name? The list is WorshipCommonsContent's; its tools/section-names.mjs carries the same code.
import NAMES from "./section-names.json" with { type: "json" };

const KINDS = [...new Set([...Object.keys(NAMES.kinds), ...Object.keys(NAMES.numbered)])];
const kindOf: Record<string, string> = {};
const numberedKindOf: Record<string, string> = {};
for (const [kind, names] of Object.entries(NAMES.kinds)) for (const n of names) kindOf[n] ??= kind;
for (const [kind, names] of Object.entries(NAMES.numbered)) for (const n of names) numberedKindOf[n] ??= kind;

const END = "(?![\\p{L}\\p{M}])";
const HAN = /\p{Script=Han}$/u;
// longest first, so "introduction" is not read as "intro"; Chinese runs its words together, every other script needs a word end
const oneOf = (words: string[]) => "(?:" + [...words].sort((a, b) => b.length - a.length).map(w => w + (HAN.test(w) ? "" : END)).join("|") + ")";
const NAME = oneOf([...Object.keys(kindOf), ...Object.keys(numberedKindOf)]);
// each part matches one way only, or a long line of digits would take forever to turn down; [ivx]+ also reads the x of "2x"
const NUMBER = `(?:\\d+(?!\\d)(?:(?:st|nd|rd|th|er|re|e|a|o|ª|º)${END})?|[ivx]+${END}|${oneOf(NAMES.numbers)})`;
const MARK = `(?:第|${oneOf(NAMES.repeats)})`;
const GAP = "[\\s.,:;/&+()×–—-]*";
const HEADING = new RegExp(`^${GAP}(?:(?:${NAME}|${NUMBER}|${MARK})${GAP})+$`, "u");
const ANY_NAME = new RegExp(`(?:^|[^\\p{L}\\p{M}]|\\p{Script=Han})(${NAME})`, "gu");
const HAS_NUMBER = new RegExp(`(?:^|[^\\p{L}\\p{M}]|\\p{Script=Han})${NUMBER}|\\d`, "u");
const fold = (text: string | null | undefined) => (text ?? "").normalize("NFC").toLowerCase().trim();

/**
 * The kind of section a label names ("Strophe 2" → "verse", "Pre-Coro" → "pre_chorus"), or null. A label that names
 * two ("Chorus/Verse 2") is the kind section-names.json lists first.
 */
export function sectionKind(label: string | null | undefined): string | null {
  const text = fold(label);
  const names = [...text.matchAll(ANY_NAME)].map(m => m[1]);
  const found = names.map(n => kindOf[n] ?? (HAS_NUMBER.test(text) ? numberedKindOf[n] : undefined)).filter(Boolean);
  return KINDS.find(k => found.includes(k)) ?? null;
}

/** True when the whole line is a heading: section names, numbers and repeat marks, and nothing else. */
export const isSectionName = (line: string): boolean => {
  const text = fold(line);
  return text.length <= 60 && HEADING.test(text) && sectionKind(text) !== null;
};
