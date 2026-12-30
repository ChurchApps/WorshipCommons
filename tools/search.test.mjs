import test from "node:test";
import assert from "node:assert/strict";
import { fold, searchIndex, searchMatches } from "../src/search.ts";

const row = (id, title, writer, rest = {}) => ({ id, title, writer, language: "English", themes: "", scripture: "", ...rest });
const SONGS = [
  row("ag", "Amazing Grace", "John Newton", { themes: "Grace, Salvation" }),
  row("ba", "Blessed Assurance", "Fanny J. Crosby"),
  row("hark", "Hark! the Herald Angels Sing", "Charles Wesley", { themes: "Christmas" }),
  row("shep", "The Lord's My Shepherd", "Francis Rous", { scripture: "Psalm 23:1-6" }),
  row("other", "Teach Me", "Francis Rous", { scripture: "Psalm 119:123" }),
  row("sn", "Silent Night", "Joseph Mohr", { parentSongId: "snde" }),
  row("snde", "Stille Nacht", "Joseph Mohr", { language: "German" }),
  row("new", "A New Song", "Ann Lee")
];
const index = searchIndex(SONGS);
const find = (q, lyrics = new Map()) => [...searchMatches(index, lyrics, fold(q))].sort((a, b) => a[1] - b[1]).map(([s]) => s.id);

test("a search can mix title, writer and theme words in any order", () => {
  for (const q of ["amazing grace newton", "Newton Amazing Grace", "grace amazing", "grace by newton"]) assert.deepEqual(find(q), ["ag"], q);
  assert.deepEqual(find("wesley christmas"), ["hark"]);
  assert.deepEqual(find("crosby blessed assurance"), ["ba"]);
});

test("words people add around a title do not hide it", () => {
  for (const q of ["amazing grace chords", "amazing grace lyrics pdf", "amazing grace in the key of G"]) assert.deepEqual(find(q), ["ag"], q);
  assert.deepEqual(find("a new song"), ["new"]); // "song" is part of this title
});

test("short Bible book names find the passage, not a longer number", () => {
  assert.deepEqual(find("Ps 23"), ["shep"]);
  assert.deepEqual(find("psalms 23"), ["shep"]);
});

test("a language name finds a song by its title in another language", () => {
  assert.deepEqual(find("silent night german"), ["snde"]);
});

test("exact titles still lead and lyrics still match", () => {
  assert.equal(find("silent night")[0], "sn");
  assert.deepEqual(find("saved a wretch", new Map([["ag", "that saved a wretch like me"]])), ["ag"]);
  assert.deepEqual(find("zzzz"), []);
});
