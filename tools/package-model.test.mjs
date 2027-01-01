// The one runnable check for the package-model helpers: node --test tools/package-model.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { composeMatrix, matrixForLicense, needsCcliReport, rightsMatrixFor } from "../src/rights.ts";
import { isModernWorship } from "../src/era.ts";
import { sectionKind } from "../src/sectionNames.ts";
import { sectionsFor, slidesFor } from "../src/slides.ts";
import { chartShapes, foldUnlabelled, parseChordPro, rootAt, sectionLabel, semitonesBetween, toNashville, transposeChord, unparen, usesFlats, keyChoices, keyRoots } from "../src/chordpro.ts";

test("Lead worship folds an unlabelled timing block into the labelled stanza before it", () => {
  const st = (label, ...lines) => ({ label, lines });
  assert.deepEqual(foldUnlabelled([st("Verse 1", "a", "b"), st("", "c"), st("", "d"), st("Chorus", "e"), st("", "f")]),
    [st("Verse 1", "a", "b", "c", "d"), st("Chorus", "e", "f")]);
  // nothing to join before the first label, or in a song with no labels
  assert.deepEqual(foldUnlabelled([st("", "a"), st("Verse", "b")]), [st("", "a"), st("Verse", "b")]);
  assert.deepEqual(foldUnlabelled([st("", "a"), st("", "b")]), [st("", "a"), st("", "b")]);
});
import { passageQueries } from "../src/bible.ts";
import { partNames, soloVoice } from "../src/abc.ts";

test("PD permits everything with no conditions", () => {
  const m = matrixForLicense("PD");
  for (const u of ["project", "print", "stream", "arrange", "record"]) assert.deepEqual(m[u], { allowed: true, conditions: [] });
});

test("CC BY-NC-SA: credit + non-commercial everywhere, share-alike on arrange and record", () => {
  const m = matrixForLicense("CC-BY-NC-SA");
  assert.equal(m.project.allowed, true);
  assert.deepEqual(m.print.conditions, ["Credit the writer and link the license", "Non-commercial use only"]);
  assert.ok(m.arrange.conditions.some(c => c.startsWith("Share alike")));
  assert.ok(m.record.conditions.some(c => c.startsWith("Share alike")));
});

test("ND forbids arranging but not recording; unknown licenses forbid everything", () => {
  assert.equal(matrixForLicense("CC-BY-ND").arrange.allowed, false);
  assert.equal(matrixForLicense("CC-BY-ND").record.allowed, true);
  assert.equal(matrixForLicense("ASCAP").print.allowed, false);
});

test("custom Larry Holder grant: church uses allowed, CCLI not required, translation flagged on arrange", () => {
  const m = matrixForLicense("larry-holder");
  assert.equal(m.print.allowed, true);
  assert.equal(m.stream.allowed, true);
  assert.ok(m.print.conditions.some(c => /credit/i.test(c)));
  assert.ok(m.arrange.conditions.some(c => /translation/i.test(c)));
  assert.equal(needsCcliReport({ license: "larry-holder" }), false);
  assert.equal(needsCcliReport({ license: "larry-holder", ccliReport: true }), false);
});

test("layers compose: PD text over a CC BY tune needs credit; a WC recording adds the stream condition", () => {
  const m = composeMatrix(["PD", "CC-BY", "WC"]);
  assert.equal(m.project.allowed, true);
  assert.deepEqual(m.project.conditions, ["Credit the writer and link the license"]);
  assert.equal(m.stream.conditions.length, 2);
  assert.equal(composeMatrix([]).print.allowed, false);
});

test("song helpers prefer what the API sent and fall back to the layers, then the asset license", () => {
  const pd = { license: "PD" };
  assert.equal(needsCcliReport(pd), false);
  assert.equal(needsCcliReport({ license: "PD", ccliReport: true }), true);
  assert.equal(needsCcliReport({ license: "CCLI" }), true);
  const sent = { license: "PD", rightsMatrix: { project: { allowed: false, conditions: ["x"] } } };
  assert.equal(rightsMatrixFor(sent).project.allowed, false);
});

test("slides follow the form map order, strip chords, and fall back to written order", () => {
  const chordPro = "Verse 1\n[G]Amazing [C]grace how [G]sweet\n\nChorus\nPraise [D]Him\n\nVerse 2\nT'was [G]grace";
  const deck = slidesFor({ title: "T", chordPro, form: { sections: [], defaultOrder: ["Verse 1", "Chorus", "Verse 2", "Chorus"] } });
  assert.deepEqual(deck.slides.map(s => s.label), ["Verse 1", "Chorus", "Verse 2", "Chorus"]);
  assert.deepEqual(deck.slides[0].lines, ["Amazing grace how sweet"]);
  assert.deepEqual(slidesFor({ title: "T", chordPro }).slides.map(s => s.label), ["Verse 1", "Chorus", "Verse 2"]);
  assert.deepEqual(slidesFor({ title: "T", chordPro }, ["Chorus"]).slides.map(s => s.label), ["Chorus"]);
  // a repeat mark at the end of a sung line is for the band
  assert.deepEqual(slidesFor({ title: "T", chordPro: "Chorus\n[C]The Great I Am (2x)" }).slides[0].lines, ["The Great I Am"]);
  // so is a direction to jump: "(To the Top)", "D.S. al Coda"
  assert.deepEqual(slidesFor({ title: "T", chordPro: "Chorus\n[F]To the coming of our Lord!\n(To the Top)\nD.S. al Coda" }).slides[0].lines, ["To the coming of our Lord!"]);
});

test("blank-line ChordPro keeps the first line as the stanza label", () => {
  const s = parseChordPro("Verse 1\n[G]Amazing [C]grace\n\nChorus\nPraise [D]Him");
  assert.deepEqual(s.map(x => x.label), ["Verse 1", "Chorus"]);
  assert.equal(s[0].lines.length, 1);
  assert.equal(s[1].lines.length, 1);
});

test("a {c: …} comment with no blank line before it starts its own stanza", () => {
  const s = parseChordPro("{c: Chorus}\nI will [E7]obey.\n{c: Vamp}\n[F#m] [C#7]");
  assert.deepEqual(s.map(x => x.label), ["Chorus", "Vamp"]);
  assert.equal(s[0].lines.length, 1);
  const t = parseChordPro("Verse 2\n{c: Coro}\nAlabad\n\nVerse 3\nLine");
  assert.deepEqual(t.map(x => [x.label, x.lines.length]), [["Verse 2", 1], ["Verse 3", 1]]);
});

test("double-spaced lyrics fold onto section headings instead of one stanza per line", () => {
  const s = parseChordPro(">Lyrics\n\nIntroduction\n\n(Mary sings verse 1)\n\nFor the wonder of God's love,\n\nBridge\n\nTo the least of all His servants,");
  assert.deepEqual(s.map(x => x.label), ["Introduction", "Bridge"]);
  assert.deepEqual(s[0].lines.map(l => l.map(g => g.text).join("")), ["(Mary sings verse 1)", "For the wonder of God's love,"]);
  assert.equal(s[1].lines.length, 1);
});

test("double-spaced lyrics with no headings become one Lyrics stanza", () => {
  const s = parseChordPro("{title: X}\n\nAmazing grace\n\nhow sweet the sound");
  assert.equal(s.length, 1);
  assert.equal(s[0].label, "Lyrics");
  assert.equal(s[0].lines.length, 2);
});

// "By Our Side" as its writer sent it: parenthesised labels, chord-only intro lines, and a bridge whose lyrics start a new block
const byOurSide = "(Intro)\n[A / Bm / G / | A / Bm / G]\n\n(Verse 1)\n[A] We won't [Bm] go, if You're not [G] with [A] us\n\n(Chorus x2)\n[G] Your [D]love is [A]constant\n\n(Bridge)\n[G / D / A / Bm | G / D / A]\n\n[G]When the [D]music [A]fades   Still [Bm]by our side\n[G]When we [D]lose our [A]way\n\n(Intro/Instrumental)\n\n(PreChorus)\n[Asus] You've given [Gsus]everything I need";
const text = line => line.map(g => g.text).join("").trim();

const examples = JSON.parse(fs.readFileSync(new URL("./section-names.examples.json", import.meta.url), "utf8"));

test("section headings are read in every song language, each as the right kind", () => {
  for (const [language, headings] of Object.entries(examples.headings)) for (const [line, kind] of Object.entries(headings)) {
    assert.ok(sectionLabel(line), `${language}: ${line}`);
    assert.equal(sectionKind(line), kind, `${language}: ${line}`);
  }
});

test("a lyric that starts with or resembles a section name stays a lyric", () => {
  for (const [language, lines] of Object.entries(examples.lyrics)) for (const line of lines) assert.equal(sectionLabel(line), null, `${language}: ${line}`);
});

test("a German chart splits into its writer's sections, not lyric lines", () => {
  const stanzas = parseChordPro("Einleitung\n[Dm]\n\nStrophe 1\n[Dm]Von Propheten vorhergesagt\n\nRefrain 1\nEr konnte eine Million");
  assert.deepEqual(stanzas.map(s => s.label), ["Einleitung", "Strophe 1", "Refrain 1"]);
});

test("sectionLabel reads bare and parenthesised labels, never a sung line", () => {
  const labels = {
    "(Verse 1)": "Verse 1",
    "(Chorus x2)": "Chorus x2",
    "(Intro/Instrumental)": "Intro/Instrumental",
    "( Turnaround )": "Turnaround",
    "Verse 1": "Verse 1",
    "Chorus": "Chorus",
    "Pre-Chorus": "Pre-Chorus",
    "Verse 2:": "Verse 2",
    "Chorus Two": "Chorus Two",
    "PRE": "PRE",
    "Pre 2:": "Pre 2",
    "Verse 1,": "Verse 1",
    "Repeat Chorus": "Repeat Chorus",
    "REPEAT CHORUS 1": "REPEAT CHORUS 1"
  };
  for (const [line, label] of Object.entries(labels)) assert.equal(sectionLabel(line), label, line);
  for (const line of [
    "[G]When the [D]music [A]fades", "([G]Repeat)", "[A / Bm / G]", "Amazing grace how sweet the sound", "Chorus of angels sing", "Precious Lord", "Pre-ordained love", "Repeat after me"
  ]) assert.equal(sectionLabel(line), null, line);
  assert.equal(unparen(" (Chorus x2) "), "Chorus x2");
  assert.equal(unparen("Verse 1"), "Verse 1");
});

test("parenthesised labels label their stanzas and a lyric-first block keeps its first line", () => {
  const s = parseChordPro(byOurSide);
  assert.deepEqual(s.map(x => x.label), ["Intro", "Verse 1", "Chorus x2", "Bridge", "Intro/Instrumental", "PreChorus"]);
  assert.equal(text(s[1].lines[0]), "We won't  go, if You're not  with  us");
  assert.deepEqual(s[3].lines.map(text), ["", "When the music fades   Still by our side", "When we lose our way"]);
  assert.equal(s[4].lines.length, 0);
  assert.equal(slidesFor({ title: "T", chordPro: byOurSide }).slides[0].lines.length, 0, "a chord-only intro projects no blank line");
  // the submit form's "first sung line" skips (Intro) and its chord line
  assert.equal(s.flatMap(st => st.lines).map(text).find(Boolean), "We won't  go, if You're not  with  us");
});

test("a label with only chords takes the unlabelled lyric block after it (By Our Side's bridge)", () => {
  const bridge = "(Bridge)\n[G / D / A / Bm | G / D / A]\n\n[G]When the [D]music [A]fades   Still [Bm]by our side\n[G]When we [D]lose our [A]way   Still [Bm]by our side\n[G] You [D]delight to [A]be   [Bm]By our side   By our [A]side\n[G]When we've [D]lost our [A]song   Still [Bm]by our side\n[G]When our [D]strength is [A]gone   Still [Bm]by our side\n[G] You are [D]always [A]faithful   [Bm]By our [G]side   By our [A]side\n\n(Chorus x2)\n[G] Your [D]love is [A]constant";
  const s = parseChordPro(bridge);
  assert.deepEqual(s.map(x => x.label), ["Bridge", "Chorus x2"]);
  assert.equal(s[0].lines.map(text).filter(Boolean).length, 6);
  assert.equal(text(s[0].lines[1]), "When the music fades   Still by our side");
});

test("an unlabelled lyric block after a sung stanza stands on its own", () => {
  const s = parseChordPro("Verse 1\n[G]Amazing grace\n\n[C]Through many dangers\ntoils and snares");
  assert.deepEqual(s.map(x => x.label), ["Verse 1", ""]);
  assert.deepEqual(s[1].lines.map(text), ["Through many dangers", "toils and snares"]);
});

test("form labels match stanza labels with or without parentheses", () => {
  const plain = "Verse 1\n[G]Amazing grace\n\nChorus x2\nPraise [D]Him";
  assert.deepEqual(sectionsFor({ chordPro: plain, form: { sections: [], defaultOrder: ["(Chorus x2)", "(Verse 1)"] } }).map(x => x.label), ["Chorus x2", "Verse 1"]);
  assert.deepEqual(sectionsFor({ chordPro: byOurSide, form: { sections: [], defaultOrder: ["Verse 1", "Bridge"] } }).map(x => x.label), ["Verse 1", "Bridge"]);
  assert.deepEqual(sectionsFor({ chordPro: byOurSide }, ["(verse 1)"]).map(x => x.label), ["Verse 1"]);
});

test("chartShapes, rootAt, and semitonesBetween agree on one key arithmetic", () => {
  const s = chartShapes({ songKey: "G" }, "A", 2);
  assert.deepEqual([s.keyLabel, s.shapeLabel, s.shift, s.dispShift, s.useFlats], ["A", "G", 2, 0, false]);
  assert.equal(chartShapes({ songKey: "Em" }, "F#m", 0).keyLabel, "F#m");
  assert.equal(rootAt("C", 1), "Db");
  assert.equal(rootAt("C", -1), "B");
  assert.equal(semitonesBetween("C", "G"), -5);
  assert.equal(semitonesBetween("C", "F"), 5);
});

test("modern worship is an era, not a license: CC, PD, and WC after 1970 all count", () => {
  assert.equal(isModernWorship({ year: 2008, license: "PD" }), true);
  assert.equal(isModernWorship({ year: 2009, license: "CC-BY" }), true);
  assert.equal(isModernWorship({ year: 2024, license: "WC" }), true);
  assert.equal(isModernWorship({ year: 1997, license: "larry-holder" }), true);
  assert.equal(isModernWorship({ year: 1779, license: "PD" }), false);
});

test("scripture references: any dash is a hyphen, a list splits at each new book, a verse list stays whole", () => {
  assert.deepEqual(passageQueries("Romans 8:15–16"), ["Romans 8:15-16"]);
  assert.deepEqual(passageQueries("Psalm 91:4, Isaiah 43:2"), ["Psalm 91:4", "Isaiah 43:2"]);
  assert.deepEqual(passageQueries("John 3:16,18; 1 John 4:8"), ["John 3:16,18", "1 John 4:8"]);
  assert.deepEqual(passageQueries("Hébreux 10,22–23"), ["Hébreux 10,22-23"]);
  assert.deepEqual(passageQueries("Luke 24:32    Isaiah 6:6-8"), ["Luke 24:32", "Isaiah 6:6-8"]);
  assert.deepEqual(passageQueries("Romans 8:28 1 John 4:8"), ["Romans 8:28", "1 John 4:8"]);
  assert.deepEqual(passageQueries("John 3:16 and 18"), ["John 3:16 and 18"]);
  assert.deepEqual(passageQueries("Psalm 91 and Matthew 23:37"), ["Psalm 91", "Matthew 23:37"]);
  assert.deepEqual(passageQueries("Romans 8:28 & 1 John 4:8"), ["Romans 8:28", "1 John 4:8"]);
  assert.deepEqual(passageQueries("1  Thessalonians 5:16-23"), ["1 Thessalonians 5:16-23"]);
  assert.deepEqual(passageQueries("Isaiah 40: 1-5, 9"), ["Isaiah 40:1-5,9"]);
  assert.deepEqual(passageQueries("Psalm 91 : 4, Isaiah 43:2 – 3"), ["Psalm 91:4", "Isaiah 43:2-3"]);
});

test("{c:} comments, trailing colons and a number run onto the heading are section labels", () => {
  assert.equal(sectionLabel("{c: Intro}"), "Intro");
  assert.equal(sectionLabel("Chorus3:"), "Chorus3");
  assert.equal(sectionLabel("Verse 1:"), "Verse 1");
  assert.equal(sectionLabel("CHORUS: (2x)"), "CHORUS (2x)");
  assert.equal(unparen("Chorus 1:"), "Chorus 1");
  const st = parseChordPro("{c: Intro}\n[F]  [C]\n\n{c: Chorus}\nI'm gonna [F]praise You\n\nChorus3:\nGod of [Cm]peace");
  assert.deepEqual(st.map(s => s.label), ["Intro", "Chorus", "Chorus3"]);
});

test("transpose moves every note in a chord symbol: slash bass and a pair in one bracket", () => {
  assert.equal(transposeChord("C/E", 2, false), "D/F#");
  assert.equal(transposeChord("G/B", 2, false), "A/C#");
  assert.equal(transposeChord("Am7 - C2", 2, false), "Bm7 - D2");
  assert.equal(transposeChord("Cm7b5", 1, true), "Dbm7b5");
  assert.equal(transposeChord("Gsus", 2, false), "Asus");
  assert.equal(transposeChord("Bb/D", -2, true), "Ab/C");
  assert.equal(toNashville("Am7 - C2", "G"), "2m7 - 42");
  assert.equal(toNashville("C/E", "G"), "4/6");
});

test("a chart at its own key keeps the writer's spelling, and flat minor keys stay flat", () => {
  // a borrowed chord in a sharp-side key: Bb in C must not print as A#
  assert.equal(transposeChord("Bb/D", 0, false), "Bb/D");
  const cm = chartShapes({ songKey: "Cm" }, "Cm", 0);
  assert.equal(transposeChord("Eb", cm.dispShift, cm.useFlats), "Eb");
  const dm = chartShapes({ songKey: "Cm" }, "Dm", 0);
  assert.equal(transposeChord("Ab", dm.dispShift, dm.useFlats), "Bb");
  assert.deepEqual(["D", "G", "C", "F", "Bb", "Eb"].map(r => usesFlats(r, "m")), Array(6).fill(true));
  assert.deepEqual(["A", "E", "B", "F#", "C#", "G#"].map(r => usesFlats(r, "m")), Array(6).fill(false));
  assert.equal(usesFlats("D", "maj7"), false);
});

test("minor songs offer minor key names", () => {
  assert.deepEqual(keyRoots("m"), [
    "C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"
  ]);
  assert.ok(keyRoots("").includes("Db"));
  assert.equal(chartShapes({ songKey: "Am" }, "Am", 1).shapeLabel, "G#m");
});

test("key pickers keep the key in use under its own spelling", () => {
  const abm = keyRoots("m", "Ab", "Ab");
  assert.ok(abm.includes("Ab"));
  assert.ok(!abm.includes("G#"));
  assert.equal(abm.length, 12);
  // another key picked: the song's own key is still listed as the song spells it
  assert.ok(keyRoots("m", "Ab", "A").includes("Ab"));
  const csm = keyRoots("m", "C#", "C#");
  assert.ok(csm.includes("C#"));
  assert.ok(!csm.includes("Db"));
  // nothing picked yet
  assert.deepEqual(keyRoots("m", "C", ""), keyRoots("m"));

  const all = c => [...c.published, ...c.preview];
  const saved = all(keyChoices({ songKey: "Am" }, "Dbm"));
  assert.ok(saved.includes("Dbm"));
  assert.ok(!saved.includes("C#m"));
  assert.equal(saved.length, 12);
  assert.ok(all(keyChoices({ songKey: "Am" })).includes("C#m"));
  // a published key saved under its other name stays in the published group
  assert.deepEqual(keyChoices({ songKey: "C#m" }, "Dbm").published, ["Dbm"]);
  assert.equal(all(keyChoices({ songKey: "Abm" }, "Abm")).length, 12);
});

test("a score's own staff names label its parts; an unnamed hymn score is named by position", () => {
  const drawn = 'X:1\nT:My Song\nK:G\nV:1 treble nm="Voice" snm="V."\nV:2 treble nm="Piano"\nV:3 bass\n[V:1] G4|\nw: la|\n[V:2] B4|\n[V:3] G,4|\n';
  assert.deepEqual(partNames(drawn), ["Voice", "Piano", "Piano 2"]);
  const alone = soloVoice(drawn, "1");
  assert.match(alone, /\[V:1\] G4\|\nw: la\|/);
  assert.ok(!/\[V:[23]\]|nm="Piano"/.test(alone));
  assert.deepEqual(partNames("X:1\nK:G\nV: 1 clef=treble\nV: 2 clef=treble\nV: 3 clef=bass\nV: 4 clef=bass\n"), ["Soprano", "Alto", "Tenor", "Bass"]);
});
