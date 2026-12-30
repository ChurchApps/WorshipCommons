// Post-build prerender: stamps out static, crawlable HTML for the homepage,
// every song page, every writer page, the public SPA routes (/songs, /mission,
// /license, /terms, /upload, /new, /call-for-songs, /report), noindex shells
// for account routes, sitemap.xml, robots.txt, llms.txt, and feed.xml.
// Each route is written as build/<route>/index.html so S3 website hosting
// serves both /route/ (200) and /route (302 → /route/). React replaces the
// static content on load (createRoot, not hydrate), so markup only needs to
// be good for crawlers and no-JS readers. Unprerendered deep links (/songs/:id
// not in this build, /login, /writers/:name, …) still need the CloudFront
// 403/404 → /index.html 200 fallback (tools/ensure-spa-fallback.mjs).
// The page/sitemap/llms builders are exported so tools/prerender.test.mjs can
// assert on the emitted markup without touching the network.
// Usage: node tools/prerender.mjs [apiBase] [siteBase]
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import sharp from "sharp";
import { coverSvg } from "../src/cover.mjs";
import { songPath, writerPath } from "../src/slug.mjs";
import { catalogPersons, creditParts, parseCredit, personId } from "../src/credits.mjs";
import { BROWSE_PATH, browseIndex } from "../src/browse.mjs";
import { COLLECTIONS, collectionSongs, freeForWorship, groupByLanguage } from "../src/collections.mjs";

const BUILD = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "build");
const DEFAULT_SITE = "https://worshipcommons.org";
// IndexNow (Bing, which ChatGPT search reads, plus Yandex and others): the key is public by design,
// served at /<key>.txt to prove the site owns the pings tools/indexnow.mjs sends.
export const INDEXNOW_KEY = "f7aecbc50a3c8ead2099ee95ebf7e3c4";

// song language name → BCP 47. The UI LANGS map covers the nine catalog
// languages; the rest are one-off hymns. Unknown names return "" so hreflang
// is omitted instead of guessing (Swedish is not "sw").
const LANG_ISO = {
  English: "en",
  Spanish: "es",
  German: "de",
  French: "fr",
  Portuguese: "pt",
  Russian: "ru",
  Hungarian: "hu",
  Albanian: "sq",
  Malayalam: "ml",
  Dutch: "nl",
  Italian: "it",
  Zulu: "zu",
  Swedish: "sv",
  Latin: "la",
  Afrikaans: "af",
  Romanian: "ro",
  Chinese: "zh",
  Slovak: "sk",
  Maltese: "mt",
  Hebrew: "he"
};
export const langIso = (name) => LANG_ISO[name] || "";

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const stripChords = (chordPro) => (chordPro || "").replace(/\[[^\]]*\]/g, "");

// ChordPro directives ({c: …}, {soc}, {title: …}) are layout, not words to sing
const isDirective = (line) => /^\{[^}]*\}$/.test(line);

// stanzas keep their chords; callers strip them for plain lyrics
function stanzas(chordPro) {
  return (chordPro || "").split(/\n\s*\n/).map(block => {
    const lines = block.split("\n").map(l => l.trim()).filter(l => l && !isDirective(l));
    return { label: stripChords(lines[0] || ""), lines: lines.slice(1) };
  }).filter(s => s.lines.length > 0);
}

// "[G]Amazing grace! how [C]sweet" → chord line over lyric line, as a printed chart reads
export function chordOverLyric(line) {
  let chords = "";
  let lyric = "";
  for (const part of line.split(/(\[[^\]]*\])/)) {
    const m = part.match(/^\[([^\]]*)\]$/);
    if (!m) { lyric += part; continue; }
    if (chords.length > lyric.length) lyric = lyric.padEnd(chords.length, " ");
    chords = chords.padEnd(lyric.length, " ") + m[1] + " ";
  }
  chords = chords.trimEnd();
  return chords ? `${chords}\n${lyric.trimEnd()}` : lyric;
}

// License label and deed URL as the song page shows them. src/licenses.json is the registry; a song's own licenseUrl
// (a CC BY 3.0 grant) wins over the registry's.
const LICENSES = new Map(JSON.parse(fs.readFileSync(new URL("../src/licenses.json", import.meta.url), "utf8")).licenses.map(l => [l.id, l]));
const isCreativeCommons = (song) => /^CC-/i.test(String(song.license || ""));
const licenseLabel = (song) => LICENSES.get(song.license)?.label || String(song.license || "").replace(/^CC-/i, "CC ");
function licenseHref(song, site) {
  if (song.license === "PD") return "https://creativecommons.org/publicdomain/mark/1.0/";
  if (song.licenseUrl) return song.licenseUrl;
  const row = LICENSES.get(song.license);
  if (row && row.id !== "WC") return row.deedUrl;
  if (isCreativeCommons(song)) return `https://creativecommons.org/licenses/${song.license.slice(3).toLowerCase()}/4.0/`;
  return `${site}/license/`;
}

const songUrl = (site, song) => `${site}${songPath(song)}/`;

// catalogPersons walks every credit in the catalog; song pages ask once per song
const personCache = new WeakMap();
export function personsOf(songs) {
  if (!Array.isArray(songs)) return [];
  if (!personCache.has(songs)) personCache.set(songs, catalogPersons(songs));
  return personCache.get(songs);
}

// the credit as written, with each person linked to their writer page
export function creditHtml(song, persons) {
  const parts = creditParts(song.writer, persons);
  if (!parts.some(p => p.person)) {
    const legacy = song.authorId || song.writerId;
    return legacy ? `<a href="${writerPath(legacy, song.writer)}/">${esc(song.writer)}</a>` : esc(song.writer);
  }
  return parts.map(p => p.person ? `<a href="${p.person.path}/">${esc(p.text)}</a>` : esc(p.text)).join("");
}

const lastmod = (song) => {
  const t = Date.parse(song.publishedAt || song.createdAt || "");
  return Number.isNaN(t) ? "" : new Date(t).toISOString().slice(0, 10);
};

export function page(shell, { title, description, canonical, ogImage, ogImageAlt, ogType, ogDescription, jsonLd, body, alternates = [], robots, site = DEFAULT_SITE }) {
  const social = ogDescription || description;
  let html = shell
    .split(`${DEFAULT_SITE}/og/`).join(`${site}/og/`)
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
    .replace(/(<meta name="description" content=")[^"]*(">)/, `$1${esc(description)}$2`)
    .replace(/(<meta property="og:title" content=")[^"]*(">)/, `$1${esc(title)}$2`)
    .replace(/(<meta property="og:description" content=")[^"]*(">)/, `$1${esc(social)}$2`);
  if (ogType) html = html.replace(/(<meta property="og:type" content=")[^"]*(">)/, `$1${esc(ogType)}$2`);
  if (ogImage) html = html.replace(/(<meta property="og:image" content=")[^"]*(">)/, `$1${ogImage}$2`);
  html = html.replace(/<link rel="canonical" href="[^"]*">\n?/g, "").replace(/<meta property="og:url" content="[^"]*">\n?/g, "");
  let head = `<link rel="canonical" href="${canonical}">\n<meta property="og:url" content="${canonical}">\n`;
  for (const alt of alternates) head += `<link rel="alternate" hreflang="${esc(alt.hreflang)}" href="${alt.href}">\n`;
  if (ogImage) {
    head += `<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n`;
    head += `<meta property="og:image:alt" content="${esc(ogImageAlt || title)}">\n<meta name="twitter:image" content="${ogImage}">\n`;
  }
  head += `<meta name="twitter:title" content="${esc(title)}">\n<meta name="twitter:description" content="${esc(social)}">\n`;
  if (robots) head += `<meta name="robots" content="${esc(robots)}">\n`;
  const blocks = !jsonLd ? [] : Array.isArray(jsonLd) ? jsonLd : [jsonLd];
  for (const block of blocks) head += `<script type="application/ld+json">${JSON.stringify(block).replace(/</g, "\\u003c")}</script>\n`;
  return html
    .replace("</head>", head + "</head>")
    .replace('<div id="root"></div>', `<div id="root">${body}</div>`);
}

const byRank = (a, b) => (Number(b.rank) || 0) - (Number(a.rank) || 0) || String(a.title).localeCompare(String(b.title));
const songLinks = (list) => list.map(s => `<a href="${songPath(s)}/">${esc(s.title)}</a>`).join(" · ");

// The plain question a worship leader (or an assistant answering one) asks about a song.
// Only songs the no-CCLI collection already vouches for get a yes.
export function usageAnswer(song) {
  if (song.license === "PD") {
    return `Can my church use ${song.title} without a CCLI license? Yes. ${song.title}${song.year ? ` (${song.year})` : ""} is in the public domain in the United States, so a church may sing, print, project, record, and stream it with no license, fee, or CCLI report. Other countries may differ.`;
  }
  if (isCreativeCommons(song) && freeForWorship(song)) {
    return `Can my church use ${song.title} without a CCLI license? Yes. ${song.writer} shares it under ${licenseLabel(song)}, so a church may sing, print, project, and stream it with no fee or CCLI report, as long as the writer is credited. The license linked on this page gives the full terms.`;
  }
  if (freeForWorship(song)) {
    return `Can my church use ${song.title} without a CCLI license? Yes, for worship. ${song.writer} shares it through WorshipCommons, so a church may sing, print, project, and stream it in its services with no fee or CCLI report. The writer keeps commercial rights; the license named on this page gives the full terms.`;
  }
  return "";
}

// Links a crawler can follow from one song to the next: the same song in other languages,
// more by the same writer, the collections it belongs to, and songs on the same theme.
export function relatedSongs(song, songs = [], persons = []) {
  if (!songs.length) return { family: [], byWriter: [], collections: [], theme: [] };
  const familyId = song.parentSongId || song.id;
  const family = songs.filter(s => s.id !== song.id && (s.parentSongId || s.id) === familyId).sort((a, b) => String(a.language).localeCompare(String(b.language)));
  const seen = new Set([song.id, ...family.map(s => s.id)]);
  const credited = new Set(parseCredit(song.writer).map(c => personId(c.name)));
  const byWriter = persons.filter(p => credited.has(p.id)).flatMap(p => p.songs.map(x => x.song))
    .filter(s => !seen.has(s.id) && seen.add(s.id)).sort(byRank).slice(0, 8);
  const collections = COLLECTIONS.filter(c => collectionSongs(c, songs).some(s => s.id === song.id));
  const firstTheme = String(song.themes || "").split(/[,;]/)[0].trim();
  const theme = !firstTheme ? [] : songs
    .filter(s => !seen.has(s.id) && s.language === song.language && String(s.themes || "").split(/[,;]/).map(t => t.trim()).includes(firstTheme))
    .sort(byRank).slice(0, 8);
  return { family, byWriter, collections, theme, firstTheme };
}

export function songBody(song, persons = [], songs = [], site = DEFAULT_SITE) {
  const facts = [song.songKey && `Key of ${song.songKey}`, song.bpm && `${song.bpm} BPM`, song.timeSignature, song.themes, song.scripture].filter(Boolean);
  const parts = [
    `<main style="max-width:700px;margin:0 auto;padding:40px 24px;font-family:Georgia,serif">`,
    `<p><a href="/songs/">← All songs</a></p>`,
    `<h1>${esc(song.title)}</h1>`,
    `<p>By ${creditHtml(song, persons)}${song.year ? ` · ${esc(song.year)}` : ""}</p>`,
    ...(facts.length ? [`<p>${facts.map(esc).join(" · ")}</p>`] : [])
  ];
  const sts = stanzas(song.chordPro);
  if (sts.some(st => st.lines.some(l => /\[[^\]]+\]/.test(l)))) parts.push(`<p>${song.songKey ? `Chord chart in the key of ${esc(song.songKey)}. ` : ""}Open the song to transpose it, print it, or put the lyrics on a screen.</p>`);
  for (const st of sts) {
    parts.push(`<section><h2 style="font-size:14px;text-transform:uppercase">${esc(st.label)}</h2>`);
    parts.push(st.lines.some(l => /\[[^\]]+\]/.test(l))
      ? `<pre style="font-family:monospace;white-space:pre-wrap">${esc(st.lines.map(chordOverLyric).join("\n"))}</pre></section>`
      : `<p>${st.lines.map(stripChords).map(esc).join("<br>")}</p></section>`);
  }
  parts.push(song.license === "PD"
    ? `<p>${esc("Public domain in the United States (best-effort). Free for every use, including commercial — no license needed. Other countries may differ.")}</p>`
    : `<p>© ${song.year ? `${esc(song.year)} ` : ""}${esc(song.writer)} · ${song.license === "WC" ? "Shared through WorshipCommons — free for worship everywhere, always." : `License: <a href="${esc(licenseHref(song, site))}">${esc(licenseLabel(song))}</a>`}</p>`);
  const answer = usageAnswer(song);
  if (answer) parts.push(`<p>${esc(answer)}</p>`);
  const rel = relatedSongs(song, songs, persons);
  if (rel.family.length) parts.push(`<p>In other languages: ${rel.family.map(s => `<a href="${songPath(s)}/">${esc(s.title)}</a> (${esc(s.language)})`).join(" · ")}</p>`);
  if (rel.byWriter.length) parts.push(`<p>More by these writers: ${songLinks(rel.byWriter)}</p>`);
  if (rel.theme.length) parts.push(`<p>More ${esc(rel.firstTheme.toLowerCase())} songs: ${songLinks(rel.theme)}</p>`);
  if (rel.collections.length) parts.push(`<p>Found in: ${rel.collections.map(c => `<a href="${c.path}/">${esc(c.h1)}</a>`).join(" · ")}</p>`);
  parts.push(`</main>`);
  return parts.join("\n");
}

// every song sharing a family root (the original, or the song a translation points at)
// gets an hreflang alternate; x-default sends crawlers to the original
export function songAlternates(song, songs, site = DEFAULT_SITE) {
  const familyId = song.parentSongId || song.id;
  const family = songs.filter(s => (s.parentSongId || s.id) === familyId);
  if (family.length < 2) return [];
  const root = family.find(s => s.id === familyId) || family[0];
  // one URL per language; a second English arrangement must not emit a second en
  const byLang = new Map();
  for (const member of family) {
    const code = langIso(member.language);
    if (!code) continue;
    if (!byLang.has(code) || member.id === root.id) byLang.set(code, member);
  }
  if (byLang.size < 2) return [];
  return [
    ...[...byLang.entries()].map(([hreflang, member]) => ({ hreflang, href: songUrl(site, member) })),
    { hreflang: "x-default", href: songUrl(site, root) }
  ];
}

// schema.org Person per credited person, linked to their writer page
export function creditJsonLd(song, persons, site = DEFAULT_SITE) {
  const byId = new Map(persons.map(p => [p.id, p]));
  const people = parseCredit(song.writer).map(c => {
    const person = byId.get(personId(c.name));
    return { role: c.role, node: person ? { "@type": "Person", "@id": `${site}${person.path}/#person`, name: person.name, url: `${site}${person.path}/` } : { "@type": "Person", name: c.name } };
  });
  const of = (role) => people.filter(p => p.role === role).map(p => p.node);
  const out = {};
  const writers = of("writer");
  if (writers.length) out.composer = writers.length === 1 ? writers[0] : writers;
  const translators = of("translator");
  if (translators.length) out.translator = translators.length === 1 ? translators[0] : translators;
  if (!writers.length) out.creditText = song.writer;
  return out;
}

export function songPage(shell, song, songs, site = DEFAULT_SITE) {
  const persons = personsOf(songs);
  const url = songUrl(site, song);
  const parent = song.parentSongId ? songs.find(s => s.id === song.parentSongId) : null;
  const translations = songs.filter(s => s.parentSongId === song.id);
  const work = (s) => ({ "@type": "MusicComposition", name: s.title, url: songUrl(site, s), inLanguage: langIso(s.language) || s.language });
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "MusicComposition",
    name: song.title,
    url,
    ...creditJsonLd(song, persons, site),
    ...(song.year ? { copyrightYear: song.year } : {}),
    inLanguage: langIso(song.language) || song.language,
    ...(song.songKey ? { musicalKey: song.songKey } : {}),
    keywords: song.themes,
    isAccessibleForFree: true,
    license: licenseHref(song, site),
    lyrics: { "@type": "CreativeWork", text: stripChords(song.chordPro).split("\n").filter(l => !isDirective(l.trim())).join("\n") }
  };
  if (parent) jsonLd.translationOfWork = work(parent);
  if (translations.length) jsonLd.workTranslation = translations.map(work);
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "WorshipCommons", item: `${site}/` },
      { "@type": "ListItem", position: 2, name: "Song library", item: `${site}/songs/` },
      { "@type": "ListItem", position: 3, name: song.title, item: url }
    ]
  };
  return page(shell, {
    title: `${song.title} — free chords and lyrics | WorshipCommons`,
    description: `Free chord chart, lyrics, and melody for ${song.title} (${[song.writer, song.year].filter(Boolean).join(", ")}). Transpose to any key, print it, project it, and sing it in worship.`,
    canonical: url,
    ogImage: `${site}/og/${song.id}.png`,
    ogImageAlt: `${song.title} — ${song.writer}`,
    ogType: "music.song",
    jsonLd: [jsonLd, breadcrumb],
    body: songBody(song, persons, songs, site),
    alternates: songAlternates(song, songs, site),
    site
  });
}

// a writer page changes when a song of theirs does
const newest = (songs) => songs.map(lastmod).filter(Boolean).sort().pop() || "";

export function sitemapXml(songs, site = DEFAULT_SITE) {
  const entries = [
    { loc: `${site}/` },
    { loc: `${site}/songs/` },
    { loc: `${site}/new/` },
    { loc: `${site}/call-for-songs/` },
    { loc: `${site}/mission/` },
    { loc: `${site}/license/` },
    { loc: `${site}/terms/` },
    { loc: `${site}/upload/` },
    { loc: `${site}/report/` },
    ...COLLECTIONS.filter(c => collectionSongs(c, songs).length).map(c => ({ loc: `${site}${c.path}/`, lastmod: newest(collectionSongs(c, songs)) })),
    ...browsePages(songs, site).map(p => ({ loc: p.canonical, lastmod: newest(p.songs) })),
    ...songs.map(s => ({ loc: songUrl(site, s), lastmod: lastmod(s) })),
    // one page per person; single-song and collective credits are noindex and stay out
    ...personsOf(songs).filter(p => p.indexable).map(p => ({ loc: `${site}${p.path}/`, lastmod: newest(p.songs.map(x => x.song)) }))
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    entries.map(e => `  <url><loc>${esc(encodeURI(e.loc))}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ""}</url>`).join("\n") +
    `\n</urlset>\n`;
}

export function llmsTxt(songs, site = DEFAULT_SITE, hasFeed = false) {
  return [
    `# WorshipCommons`,
    ``,
    `> An open library of worship music your church can sing free — public domain hymns and writer-shared songs with chord charts, lyrics, transposition, and audio. Every song may be sung, printed, projected, and recorded without a subscription or a reporting license.`,
    ``,
    `Songs marked PD are in the public domain and carry no restrictions. Most other songs are shared by their writers under the WorshipCommons License: free for worship use, with every commercial right kept by the writer. Crediting the writer is appreciated, not required. A few songs carry a Creative Commons license instead; every song page names its license. Full terms: ${site}/license`,
    ``,
    `## Links`,
    ``,
    `- [Song library](${site}/songs/)`,
    `- [Mission](${site}/mission/)`,
    `- [License](${site}/license/)`,
    ...COLLECTIONS.map(c => `- [${c.h1}](${site}${c.path}/)`),
    ...(hasFeed ? [`- [Feed](${site}/feed.xml)`] : []),
    ``,
    `## Songs`,
    ``,
    ...songs.map(s => `- [${s.title} by ${s.writer}](${songUrl(site, s)})`),
    ``
  ].join("\n");
}

export function robotsTxt(site = DEFAULT_SITE) {
  const agents = ["*", "GPTBot", "ClaudeBot", "CCBot", "Google-Extended", "PerplexityBot"];
  return agents.map(a => `User-agent: ${a}\nAllow: /\n`).join("\n") + `\nSitemap: ${site}/sitemap.xml\n`;
}

const wrap = (inner) => `<main style="max-width:700px;margin:0 auto;padding:40px 24px">${inner}</main>`;

function callForSongsBody() {
  return wrap(`
<h1>Write a song the church can actually sing.</h1>
<p>This is for a song you already mean to release. Churches anywhere can sing it free. Every commercial right stays yours. Worship use cannot be taken back.</p>
<p><b>If you are ready to give churches this song forever.</b> A publishing deal does not unwind worship use. Asking us to take the song off the site does not either. Copies churches already have keep the grant. You must be 18 or older and own the song.</p>
<h2>What WorshipCommons is</h2>
<ul><li>Free — no subscription, no reporting, no per-song fee.</li><li>Legally clear — one page you can read out loud to your team.</li><li>Remixable — new keys, new arrangements, new translations.</li><li>Permanent — worship use stays with every copy, even if we stop hosting.</li></ul>
<h2>You keep</h2>
<ul><li>Album sales &amp; streaming royalties</li><li>Sync — film, TV, and advertising</li><li>Radio &amp; broadcast royalties</li><li>Ticketed concerts &amp; tours</li><li>Sheet music &amp; songbook sales</li><li>Full ownership of your song</li></ul>
<h2>How it works</h2>
<ol><li>The song — title, key, tempo, themes, and the words and chords.</li><li>The files — a chord chart, a demo recording, stems if you have them.</li><li>What you are giving — worship use, forever.</li><li>Your word — you are 18, you wrote it, every co-writer agreed, and copies already out keep the grant.</li></ol>
<p><a href="/upload">Share your song</a> · <a href="/license">Read the license</a></p>`);
}

function missionBody() {
  return wrap(`
<h1>Worship music does not belong on an invoice.</h1>
<p>We exist to take worship songs out of the marketplace — and to put in every church’s hands the songs, charts, slides, and audio they actually need on Sunday morning.</p>
<p>A song is for singing. A church is for gathering. Sunday morning should not be for sale.</p>
<p>The people who write the songs should make a living — from everything except the congregation’s own voice. The singing itself should not be a product. We are here to decommercialize worship music, without asking writers to give their careers away.</p>
<h2>Two jobs. One library.</h2>
<p><b>Quality songs a church can actually use.</b> Public-domain hymns done properly. Originals whose writers certified a free-use grant.</p>
<p><b>Everything required to use them on Sunday.</b> Hear it. Change the key. Print the chart. Put lyrics on a screen. Lead worship from a browser tab.</p>
<p>The license is how we keep the first job honest. It is not the mission. The mission is a church that sings more.</p>
<p><a href="/songs">Find a song</a> · <a href="/license">Read the license</a></p>`);
}

function licenseBody() {
  return wrap(`
<h1>The WorshipCommons License</h1>
<p>Most music licensing is a subscription, a spreadsheet, and a lawyer. This is a page you can read out loud to your worship team.</p>
<p><strong>If it happens in worship, it’s free, forever.</strong> Albums, films, and ticketed concerts stay with the writer.</p>
<h2>The license — Version 1.0</h2>
<p><b>1 · Worship Use.</b> Using this song in worship — a service, camp, home, or any gathering held for worship, anywhere — and everything done to prepare for and share it: rehearsing, projecting, printing, arranging, translating, recording or streaming the gathering.</p>
<p><b>2 · The grant.</b> Free, worldwide, forever. You don’t ask, register, report, or pay. This is the writer’s own permission, not a church exemption.</p>
<p><b>3 · Everything else stays with the writer.</b> Selling recordings or sheet music, standalone releases, sync, and ticketed concerts need the writer. Skip a verse or translate it; don’t change what the song means.</p>
<p>These three paragraphs are a summary. The legal code is the license. If they disagree, the legal code controls.</p>
<h2 id="legal">WorshipCommons License, Version 1.0 — Legal Code</h2>
<p>This is the license. The page at worshipcommons.org/license is a summary. If the summary and this text disagree, this text controls.</p>
<h3>1. Definitions</h3>
<p>Song means the words and music of the work this license is applied to, plus every recording and file the Writer shared with it and marked with this license.</p>
<p>Writer means each person or entity that owns rights in the Song and applies this license.</p>
<p>Worship Gathering means a gathering held for worship — including a service, camp, youth gathering, household or personal devotion, wedding, funeral, chapel, retreat, hospital or prison visit, or similar assembly — wherever it happens, in person or online.</p>
<p>Worship Use means singing, playing, or performing the Song at a Worship Gathering, and everything done to prepare for or share that gathering: rehearsing; projecting, printing, copying, and giving words or music to the people gathered without selling them as a product; transposing and arranging; translating; and recording or streaming that gathering, live or later.</p>
<h3>2. Grant</h3>
<p>The Writer grants everyone a free, worldwide, non-exclusive, perpetual, irrevocable license to use the Song for Worship Use.</p>
<p>You do not need to ask, register, report, or pay. You do not need to pass this permission along. Everyone already has it from the Writer.</p>
<h3>3. What is not granted</h3>
<p>Everything that is not Worship Use stays with the Writer and needs the Writer’s permission. That includes: selling recordings or sheet music; releasing a standalone track, album, or music video; using the Song in film, television, advertising, a podcast, a game, or another production; radio or television broadcast of the Song apart from sharing a Worship Gathering; and a ticketed concert where the performance is the product.</p>
<h3>4. Changes</h3>
<p>You may skip a verse, repeat a part, translate the Song, or change a word so it sings, as long as you do not change what the Song means or present a changed version as the original. Other lyric changes need the Writer’s permission.</p>
<h3>5. If local law gets in the way</h3>
<p>This license is meant to work in every country. Where local law will not carry all of it, the Writer grants as much as that law allows and promises not to sue anyone for Worship Use.</p>
<h3>6. Credit, warranties, version</h3>
<p>Crediting the Writer is appreciated and is not a condition of this license, except where the law requires credit. The Song is provided as-is, with no warranties, as far as the law allows. This license covers only rights the Writer actually holds.</p>
<p>Each Song carries the license version in effect on the day it was shared. Only someone who owns the Song can apply this license.</p>
<h2 id="apps">Building an app?</h2>
<p>You may include songs from this library in an app that churches use for worship. Each song carries its own license, so your app must check and follow the license of every song it includes.</p>
<p>Keep the writer’s name and the license with each song. Do not sell a song or charge for access to it unless its license allows that. If a song’s license does not cover what you plan, ask the writer.</p>
<p>Including songs does not make your app a partner of WorshipCommons or ChurchApps, and we do not endorse apps. Please do not suggest that we do.</p>
<p><a href="/upload">Share your song</a> · <a href="/terms">Site terms</a></p>`);
}

function termsBody() {
  return wrap(`
<h1>How this site works</h1>
<p>Short terms for using WorshipCommons. The license on a song is the grant — these terms don’t replace it.</p>
<h2>Account</h2>
<p>Accounts are provided by ChurchApps. One free account lets you share songs, save a library, and track submissions.</p>
<h2>The license is the grant</h2>
<p>When you share a song, the license you choose is the legal grant. Read it on the <a href="/license">license page</a>.</p>
<h2 id="copyright">Copyright / DMCA</h2>
<p>If a song here infringes your copyright, send a takedown notice. The fastest route is the <a href="/report">report form</a>. You can also write to our designated copyright agent: Micheal Byrd, LIVE CHURCH SOLUTIONS INC, PO Box 1553, Broken Arrow, OK 74013, 918-994-2638, <a href="mailto:micheal@livechurchsolutions.org">micheal@livechurchsolutions.org</a>. The designated-agent registration is DMCA-1080721, under LIVE CHURCH SOLUTIONS INC.</p>
<p>Accounts that repeatedly share songs they do not have the right to share are closed.</p>
<h2>No warranty</h2>
<p>WorshipCommons is provided as-is. The songs belong to their writers; we host what they shared.</p>`);
}

function uploadBody() {
  return wrap(`
<h1>Give the church something to sing</h1>
<p>Share a song under the WorshipCommons License so churches anywhere can sing it free, while every commercial right stays yours.</p>
<p><a href="/login?next=/upload">Sign in to share your song</a> · <a href="/license">Read the license</a></p>`);
}

function newBody(songs) {
  const stamp = (s) => {
    const t = Date.parse(s.publishedAt || s.createdAt || "");
    return Number.isNaN(t) ? null : t;
  };
  const recent = songs.filter(stamp).sort((a, b) => stamp(b) - stamp(a)).slice(0, 100);
  const items = recent.map(s => `<li><a href="${songPath(s)}/">${esc(s.title)}</a> — ${esc(s.writer)}</li>`).join("");
  return wrap(`<h1>New songs</h1><p>Every song added to the commons, newest first.</p><ul>${items}</ul><p><a href="/songs/">Browse all songs</a></p>`);
}

function reportBody() {
  return wrap(`
<h1>Report a song</h1>
<p>The commons runs on the promise that whoever shares a song actually owns it. If a song wasn’t theirs to share — especially if it’s yours — tell us.</p>
<p>Open the site to send a report, or write to <a href="mailto:support@churchapps.org">support@churchapps.org</a>.</p>`);
}

export function staticPages(songs, site = DEFAULT_SITE) {
  return [
    { slug: "mission", title: "Our mission — WorshipCommons", description: "Take worship music out of the marketplace. Equip churches with quality songs and everything they need to use them on Sunday morning.", canonical: `${site}/mission/`, body: missionBody() },
    { slug: "license", title: "The WorshipCommons License — WorshipCommons", description: "The WorshipCommons License, Version 1.0: free for worship everywhere, forever. Legal code and a one-page summary.", canonical: `${site}/license/`, body: licenseBody() },
    { slug: "terms", title: "Terms — WorshipCommons", description: "Short terms for using WorshipCommons, including the copyright / DMCA contact.", canonical: `${site}/terms/`, body: termsBody() },
    { slug: "upload", title: "Share your song — WorshipCommons", description: "Share a song under the WorshipCommons License so churches anywhere can sing it free.", canonical: `${site}/upload/`, body: uploadBody() },
    { slug: "new", title: "New songs — WorshipCommons", description: "Every song added to the commons, newest first.", canonical: `${site}/new/`, body: newBody(songs) },
    { slug: "call-for-songs", title: "Call for songs — WorshipCommons", description: "Release a song you already mean to publish under the WorshipCommons License: churches anywhere can sing it free, you keep every commercial right, and worship use cannot be taken back.", canonical: `${site}/call-for-songs/`, body: callForSongsBody() },
    { slug: "report", title: "Report a song — WorshipCommons", description: "Report a song that wasn’t the uploader’s to share.", canonical: `${site}/report/`, body: reportBody() }
  ];
}

export function writeRoute(root, slug, html) {
  const dir = path.join(root, slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), html);
}

export function writeStaticPages(root, shell, songs, site = DEFAULT_SITE) {
  for (const p of staticPages(songs, site)) {
    writeRoute(root, p.slug, page(shell, { title: p.title, description: p.description, canonical: p.canonical, body: p.body, site }));
  }
}

async function fetchJson(url) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`${url} → ${resp.status}`);
  return resp.json();
}

// real cover art makes a far better share card than the generated plate; fall back to it
async function writeOgImage(song, dest) {
  const art = song.fileUrls?.art || song.artUrl;
  if (art) {
    try {
      const resp = await fetch(art);
      if (!resp.ok) throw new Error(`${art} → ${resp.status}`);
      await sharp(Buffer.from(await resp.arrayBuffer())).resize(1200, 630, { fit: "cover" }).png().toFile(dest);
      return;
    } catch (err) {
      console.warn(`  og art fallback for ${song.id}: ${err.message || err}`);
    }
  }
  await sharp(Buffer.from(coverSvg(song, 1200, 630))).png().toFile(dest);
}

// Atom changelog of the newest songs, mirroring the /new page. Exported so
// tools/feed.test.mjs can assert on it without touching the network.
export function feedXml(songs, site, limit = 50) {
  const stamp = (s) => {
    const t = Date.parse(s.publishedAt || s.createdAt || "");
    return Number.isNaN(t) ? null : new Date(t).toISOString();
  };
  const recent = songs.filter(stamp).sort((a, b) => stamp(b).localeCompare(stamp(a))).slice(0, limit);
  const entries = recent.map(s => [
    `  <entry>`,
    `    <title>${esc(s.title)}</title>`,
    `    <link href="${songUrl(site, s)}"/>`,
    `    <id>${songUrl(site, s)}</id>`,
    `    <updated>${stamp(s)}</updated>`,
    `    <author><name>${esc(s.writer)}</name></author>`,
    `    <summary>${esc(`${s.title} by ${s.writer} — ${s.license === "PD" ? "public domain" : "free for worship"}${s.songKey ? `, key of ${s.songKey}` : ""}.`)}</summary>`,
    `  </entry>`
  ].join("\n")).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom">\n` +
    `  <title>WorshipCommons — new songs</title>\n` +
    `  <subtitle>Songs newly added to the commons.</subtitle>\n` +
    `  <id>${site}/feed.xml</id>\n` +
    `  <link rel="self" href="${site}/feed.xml"/>\n` +
    `  <link href="${site}/new/"/>\n` +
    `  <updated>${recent.length ? stamp(recent[0]) : new Date(0).toISOString()}</updated>\n` +
    (entries ? entries + `\n` : "") + `</feed>\n`;
}

// Same sentences as index.html. Social cards keep a shorter og:description;
// the visible homepage copy is only mirrored into the crawler body below.
const HOME_TITLE = "Free Worship Songs, Hymns & Chord Charts | WorshipCommons";
const HOME_DESCRIPTION = "An open library of worship music your church can sing free — public domain hymns and writer-shared songs with chord charts, lyrics, transposition, and audio.";
const HOME_SOCIAL = "Free worship songs for your church: chord charts, lyrics, any key. Public domain hymns and writer-shared songs.";

export function homeBody(songs = []) {
  const popular = songs.filter(s => !s.demoted).sort(byRank).slice(0, 24);
  const newest = songs.filter(s => !s.demoted && lastmod(s)).sort((a, b) => lastmod(b).localeCompare(lastmod(a)) || byRank(a, b)).slice(0, 12);
  return `<main style="max-width:700px;margin:0 auto;padding:40px 24px">
<p>Freely given. Freely shared.</p>
<h1>Worship music, set free.</h1>
<p>Find a song for Sunday, change the key, print the chart and share slides with your team. Free for your church.</p>
<p><a href="/songs/">Find your next song →</a> · <a href="/mission/">Our Mission</a></p>
<form action="/songs/" method="get" role="search"><input type="search" name="q" aria-label="Search songs"> <button type="submit">Search</button></form>
<p><a href="/songs/">All Songs</a> · <a href="/songs/?start=1">Start here</a> · <a href="/hymns/">Timeless Hymns</a> · <a href="/songs/?era=modern">Modern Worship</a> · <a href="/songs/?guitar=1">Acoustic</a> · <a href="/songs/?sort=new">New Releases</a> · <a href="/songs/?theme=Kids">Kids &amp; VBS</a></p>
<p>${COLLECTIONS.map(c => `<a href="${c.path}/">${esc(c.h1)}</a>`).join(" · ")}</p>
<h2>Find your next Sunday set.</h2>
<h2>Everything you need to lead the song.</h2>
<ul><li>Chord charts in your key</li><li>Sheet music &amp; lyrics</li><li>Tracks for rehearsal &amp; worship</li></ul>
<p>A growing library of freely shared worship music. Writers keep every commercial right.</p>
${popular.length ? `<h2>Popular songs</h2><p>${songLinks(popular)}</p>` : ""}
${newest.length ? `<h2>Just added</h2><p>${songLinks(newest)}</p>` : ""}
<p><a href="/mission/">Meet WorshipCommons →</a> · <a href="/call-for-songs/">Release a song →</a> · <a href="/songs/">Explore the library →</a></p>
<p><a href="https://churchapps.org/">A service of ChurchApps</a></p>
</main>`;
}

export function homePage(shell, site = DEFAULT_SITE, songs = []) {
  const canonical = `${site}/`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${site}/#website`,
        url: canonical,
        name: "WorshipCommons",
        description: HOME_DESCRIPTION,
        publisher: { "@id": `${site}/#organization` },
        potentialAction: {
          "@type": "SearchAction",
          target: { "@type": "EntryPoint", urlTemplate: `${site}/songs/?q={search_term_string}` },
          "query-input": "required name=search_term_string"
        }
      },
      {
        "@type": "Organization",
        "@id": `${site}/#organization`,
        name: "WorshipCommons",
        url: canonical,
        parentOrganization: { "@type": "Organization", name: "ChurchApps", url: "https://churchapps.org/" }
      }
    ]
  };
  return page(shell, {
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    ogDescription: HOME_SOCIAL,
    canonical,
    ogImage: `${site}/og/site.png`,
    ogImageAlt: HOME_TITLE,
    jsonLd,
    body: homeBody(songs),
    site
  });
}

// Legacy writer pages: one per credit string (authorId), e.g. "Fanny Crosby & John Sweney".
// They stay reachable for old links but are noindex; person pages replace them.
export function writerGroups(songs) {
  const groups = new Map();
  for (const song of songs) {
    const id = song.authorId || song.writerId;
    if (!id || !song.writer) continue;
    let group = groups.get(id);
    if (!group) {
      group = { id, name: song.writer, songs: [] };
      groups.set(id, group);
    }
    group.songs.push(song);
  }
  for (const group of groups.values()) group.songs.sort((a, b) => String(a.title).localeCompare(String(b.title)));
  return [...groups.values()];
}

// A static redirect for S3: an instant meta refresh is read by Google as a permanent redirect,
// the canonical says the same, and the script keeps ?query and #hash for people.
export function redirectPage(target, title = "Moved — WorshipCommons") {
  const href = esc(target);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<link rel="canonical" href="${href}">
<meta http-equiv="refresh" content="0; url=${href}">
<script>location.replace(${JSON.stringify(target).replace(/</g, "\\u003c")} + location.search + location.hash);</script>
</head>
<body><p>This page has moved to <a href="${href}">${href}</a>.</p></body>
</html>
`;
}

// bio of a person: the writerBio sent with a song they wrote alone (a co-written credit's bio may be about someone else)
export function personBio(person) {
  const bios = new Map();
  for (const { song, role } of person.songs) {
    if (role !== "writer" || !song.writerBio) continue;
    const solo = parseCredit(song.writer).filter(c => c.role === "writer");
    if (solo.length !== 1) continue;
    const bio = String(song.writerBio).trim();
    bios.set(bio, (bios.get(bio) || 0) + 1);
  }
  return [...bios.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0]?.[0] || "";
}

const ROLE_LABEL = { writer: "Songs", translator: "Translations", arranger: "Arrangements" };

export function writerPage(shell, person, persons, site = DEFAULT_SITE) {
  const url = `${site}${person.path}/`;
  const bio = personBio(person);
  const count = person.songs.length;
  const titles = person.songs.slice(0, 3).map(x => x.song.title);
  const description = `${person.name}: ${count} ${count === 1 ? "song" : "songs"} in WorshipCommons with free chord charts and lyrics — ${titles.join(", ")}${count > 3 ? ", and more" : ""}.`;
  const byRole = new Map();
  for (const x of person.songs) {
    if (!byRole.has(x.role)) byRole.set(x.role, []);
    byRole.get(x.role).push(x.song);
  }
  const coIds = new Set();
  for (const { song } of person.songs) for (const p of creditParts(song.writer, persons)) if (p.person && p.person.id !== person.id) coIds.add(p.person.id);
  const co = persons.filter(p => coIds.has(p.id));
  const sections = [...byRole.entries()].map(([role, songs]) =>
    `<h2>${ROLE_LABEL[role] || "Songs"}</h2><ul>${songs.map(s => `<li><a href="${songPath(s)}/">${esc(s.title)}</a>${s.language && s.language !== "English" ? ` (${esc(s.language)})` : ""}${s.year ? ` · ${esc(s.year)}` : ""}</li>`).join("")}</ul>`).join("");
  const body = `<main style="max-width:700px;margin:0 auto;padding:40px 24px"><p><a href="/songs/">← All songs</a></p><p>Writer</p><h1>${esc(person.name)}</h1>` +
    (bio ? bio.split(/\n\s*\n/).map(p => `<p>${esc(p.trim())}</p>`).join("") + "<p><small>Bio via Wikipedia (CC BY-SA).</small></p>" : "") +
    `<p>${esc(description)}</p>` + sections +
    (co.length ? `<h2>Wrote with</h2><p>${co.map(p => `<a href="${p.path}/">${esc(p.name)}</a>`).join(" · ")}</p>` : "") +
    `</main>`;
  const personNode = { "@type": "Person", "@id": `${url}#person`, name: person.name, url };
  if (bio) personNode.description = bio.split(/\n/)[0].slice(0, 500);
  return page(shell, {
    title: `${person.name} — songs, chords and lyrics | WorshipCommons`,
    description,
    canonical: url,
    robots: person.indexable ? undefined : "noindex, follow",
    jsonLd: [
      { "@context": "https://schema.org", "@type": "ProfilePage", url, name: person.name, mainEntity: personNode },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "WorshipCommons", item: `${site}/` },
          { "@type": "ListItem", position: 2, name: "Song library", item: `${site}/songs/` },
          { "@type": "ListItem", position: 3, name: person.name, item: url }
        ]
      }
    ],
    body,
    site
  });
}

// a credit shared by several people, or a collective one ("Traditional"): list its songs and link each person
export function creditPage(shell, group, persons, site = DEFAULT_SITE) {
  const people = creditParts(group.name, persons).filter(p => p.person).map(p => p.person);
  const items = group.songs.map(s => `<li><a href="${songPath(s)}/">${esc(s.title)}</a></li>`).join("");
  const body = `<main style="max-width:700px;margin:0 auto;padding:40px 24px"><p>Writers</p><h1>${esc(group.name)}</h1>` +
    (people.length ? `<p>${people.map(p => `<a href="${p.path}/">${esc(p.name)}</a>`).join(" · ")}</p>` : "") +
    `<ul>${items}</ul></main>`;
  return page(shell, {
    title: `${group.name} — WorshipCommons`,
    description: `Songs credited to ${group.name} in WorshipCommons.`,
    canonical: `${site}${writerPath(group.id, group.name)}/`,
    robots: "noindex, follow",
    body,
    site
  });
}

/** Where an old credit URL should go: the person page when the credit is one person, else null. */
export function creditTarget(group, persons) {
  const people = creditParts(group.name, persons).filter(p => p.person);
  const ids = new Set(people.map(p => p.person.id));
  return ids.size === 1 ? people[0].person : null;
}

export function writeWriterPages(root, shell, songs, site = DEFAULT_SITE) {
  const persons = personsOf(songs);
  const write = (urlPath, html) => {
    const dir = path.join(root, urlPath.replace(/^\//, ""));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), html);
  };
  for (const person of persons) write(person.path, writerPage(shell, person, persons, site));
  for (const group of writerGroups(songs)) {
    const target = creditTarget(group, persons);
    const legacy = writerPath(group.id, group.name);
    const html = target ? redirectPage(`${site}${target.path}/`, `${target.name} — WorshipCommons`) : creditPage(shell, group, persons, site);
    // the slugged credit URL and the bare-id one Google saw before slugs
    if (legacy !== target?.path) write(legacy, html);
    write(`/writers/${group.id}`, target ? html : redirectPage(`${site}${legacy}/`, `${group.name} — WorshipCommons`));
  }
}

// /songs/<id>/ is what Google indexed before slugs; send it to /songs/<slug>-<id>/
export function writeLegacySongRedirects(root, songs, site = DEFAULT_SITE) {
  for (const song of songs) {
    const dir = path.join(root, "songs", song.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), redirectPage(songUrl(site, song), `${song.title} — WorshipCommons`));
  }
}

export function collectionBody(collection, songs) {
  const hits = collectionSongs(collection, songs);
  const list = collection.limit
    ? `<ul>${hits.map(s => `<li><a href="${songPath(s)}/">${esc(s.title)}</a> — ${esc(s.writer)}</li>`).join("")}</ul>`
    : groupByLanguage(hits).map(([lang, list], _i, all) =>
      `${all.length > 1 ? `<h2>${esc(lang)}</h2>` : ""}<ul>${list.map(s => `<li><a href="${songPath(s)}/">${esc(s.title)}</a> — ${esc(s.writer)}${s.year ? `, ${esc(s.year)}` : ""}</li>`).join("")}</ul>`).join("");
  const faq = (collection.faq || []).map(([q, a]) => `<h2>${esc(q)}</h2><p>${esc(a)}</p>`).join("");
  const others = COLLECTIONS.filter(c => c.slug !== collection.slug).map(c => `<a href="${c.path}/">${esc(c.h1)}</a>`).join(" · ");
  return wrap(`<p><a href="/songs/">← All songs</a></p><h1>${esc(collection.h1)}</h1>` +
    collection.intro.map(p => `<p>${esc(p)}</p>`).join("") + faq +
    `<h2>${hits.length} ${hits.length === 1 ? "song" : "songs"}</h2>${list}<p>More: ${others}</p>`);
}

function songListSchema(url, name, description, songs, site) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    url,
    name,
    description,
    isPartOf: { "@id": `${site}/#website` },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: songs.length,
      itemListElement: songs.slice(0, 100).map((s, i) => ({ "@type": "ListItem", position: i + 1, url: songUrl(site, s), name: s.title }))
    }
  };
}

export function collectionPage(shell, collection, songs, site = DEFAULT_SITE) {
  const url = `${site}${collection.path}/`;
  const hits = collectionSongs(collection, songs);
  const jsonLd = [songListSchema(url, collection.h1, collection.description, hits, site)];
  if (collection.faq) {
    jsonLd.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: collection.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } }))
    });
  }
  return page(shell, { title: collection.title, description: collection.description, canonical: url, jsonLd, body: collectionBody(collection, songs), site });
}

export function writeCollectionPages(root, shell, songs, site = DEFAULT_SITE) {
  for (const c of COLLECTIONS) {
    if (!collectionSongs(c, songs).length) continue;
    writeRoute(root, c.path.replace(/^\//, ""), collectionPage(shell, c, songs, site));
  }
}

// The A–Z index and its letter and language pages (src/browse.mjs): every song within three clicks of the homepage.
export function browsePages(songs, site = DEFAULT_SITE) {
  const { letters, languages, others } = browseIndex(songs);
  const label = (p) => (p.name === "#" ? "0–9" : p.name);
  const links = (rows) => rows.map(p => `<a href="${p.path}/">${esc(label(p))}</a>`).join(" · ");
  const list = (rows) => `<ul>${rows.map(s => `<li><a href="${songPath(s)}/">${esc(s.title)}</a> — ${esc(s.writer)}</li>`).join("")}</ul>`;
  const nav = `<p>English titles: ${links(letters)}</p><p>Other languages: ${links(languages)}</p>`;
  const top = `<p><a href="/songs/">← All songs</a></p>`;
  const hub = {
    path: BROWSE_PATH,
    title: "Worship songs A–Z — WorshipCommons",
    description: `All ${songs.length} songs in WorshipCommons, by first letter and by language. Free chord charts and lyrics.`,
    body: wrap(`${top}<h1>Songs A–Z</h1>${nav}${others.length ? `<h2>Songs in more languages</h2>${list(others)}` : ""}`),
    songs
  };
  return [
    hub, ...[...letters, ...languages].map(p => {
      const h1 = p.kind === "letter" ? `Songs starting with ${label(p)}` : `Songs in ${p.name}`;
      return {
        path: p.path,
        title: `${h1} — chords and lyrics | WorshipCommons`,
        description: `${p.songs.length} worship ${p.songs.length === 1 ? "song" : "songs"} ${p.kind === "letter" ? `with titles starting with ${label(p)}` : `in ${p.name}`}. Free chord charts and lyrics for your church.`,
        body: wrap(`${top}<h1>${esc(h1)}</h1>${list(p.songs)}${nav}`),
        songs: p.songs
      };
    })
  ].map(p => ({ ...p, canonical: `${site}${p.path}/` }));
}

export function writeBrowsePages(root, shell, songs, site = DEFAULT_SITE) {
  for (const p of browsePages(songs, site)) {
    // The A–Z hub links to indexes, while each child lists individual songs.
    const jsonLd = p.path === BROWSE_PATH ? undefined : songListSchema(p.canonical, p.title, p.description, p.songs, site);
    writeRoute(root, p.path.replace(/^\//, ""), page(shell, { ...p, jsonLd, site }));
  }
}

// CloudFront answers paths with no prerendered file with this document (tools/ensure-spa-fallback.mjs).
// It still boots the SPA, which sets its own robots tag after render, but a crawler that does not
// run JS sees noindex and no canonical instead of a copy of the homepage.
export function spaFallbackPage(shell) {
  return shell
    .replace(/<link rel="canonical" href="[^"]*">\n?/g, "")
    .replace(/<meta property="og:url" content="[^"]*">\n?/g, "")
    .replace("</head>", `<meta name="robots" content="noindex">\n</head>`);
}

// Account routes. noindex, and a real document so CloudFront does not answer
// them with the homepage. Wording is the page's own heading and lede.
export function gatedPages(site = DEFAULT_SITE) {
  const rows = [
    ["login", "Sign in — WorshipCommons", "Sign in to share a song or track submissions.", "<h1>Welcome back</h1><p>Sign in to share a song or track submissions.</p>"],
    ["library", "Saved songs — WorshipCommons", "Saved to your account — on every device you sign in from.", "<h1>Songs you’ve saved</h1><p>Saved to your account — on every device you sign in from.</p>"],
    ["my-songs", "My songs — WorshipCommons", "Every song you’ve submitted and where it stands.", "<h1>What you’ve shared</h1><p>Every song you’ve submitted and where it stands.</p>"],
    ["profile", "Writer profile — WorshipCommons", "This is what churches see when they follow your name from one of your songs.", "<h1>Your writer page</h1><p>This is what churches see when they follow your name from one of your songs.</p>"],
    ["setlists", "Service plans — WorshipCommons", "Order the songs, pick a key and the verses for each, and share one link with the band — no account needed to open it.", "<h1>Your service plans</h1><p>Order the songs, pick a key and the verses for each, and share one link with the band — no account needed to open it.</p>"]
  ];
  return rows.map(([slug, title, description, inner]) => ({
    slug,
    title,
    description,
    canonical: `${site}/${slug}/`,
    robots: "noindex, follow",
    body: wrap(inner)
  }));
}

export function writeGatedPages(root, shell, site = DEFAULT_SITE) {
  for (const p of gatedPages(site)) writeRoute(root, p.slug, page(shell, { ...p, site }));
}

export function writeHomePage(root, shell, site = DEFAULT_SITE, songs = []) {
  fs.writeFileSync(path.join(root, "index.html"), homePage(shell, site, songs));
}

async function run() {
  const API = (process.argv[2] || "http://localhost:8084").replace(/\/$/, "") + "/commons";
  const SITE = (process.argv[3] || DEFAULT_SITE).replace(/\/$/, "");
  const shell = fs.readFileSync(path.join(BUILD, "index.html"), "utf8");
  const summaries = await fetchJson(`${API}/songs`);

  const songs = [];
  for (let i = 0; i < summaries.length; i += 8) {
    songs.push(...await Promise.all(summaries.slice(i, i + 8).map(async s => ({ ...s, ...await fetchJson(`${API}/songs/${s.id}`) }))));
  }

  const ogDir = path.join(BUILD, "og");
  fs.mkdirSync(ogDir, { recursive: true });
  await sharp(Buffer.from(coverSvg({ id: "worshipcommons", title: "Worship music, set free", themes: "Hope", songKey: "C", bpm: 88 }, 1200, 630)))
    .png().toFile(path.join(ogDir, "site.png"));

  for (const song of songs) {
    await writeOgImage(song, path.join(ogDir, `${song.id}.png`));
    const dir = path.join(BUILD, songPath(song));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), songPage(shell, song, songs, SITE));
  }

  const listBody = `<main style="max-width:700px;margin:0 auto;padding:40px 24px"><h1>Song library</h1>` +
    `<p>${COLLECTIONS.map(c => `<a href="${c.path}/">${esc(c.h1)}</a>`).join(" · ")} · <a href="${BROWSE_PATH}/">Songs A–Z</a></p><ul>` +
    songs.map(s => `<li><a href="${songPath(s)}/">${esc(s.title)}</a> — ${esc(s.writer)}${s.year ? `, ${esc(s.year)}` : ""}</li>`).join("") +
    `</ul></main>`;
  const libraryUrl = `${SITE}/songs/`;
  const libraryDescription = "Search free worship songs by theme, scripture, key, tempo, or language. Chord charts and lyrics in any key.";
  writeRoute(BUILD, "songs", page(shell, {
    title: "Worship Song Library | Free Chords and Lyrics | WorshipCommons",
    description: libraryDescription,
    canonical: libraryUrl,
    jsonLd: songListSchema(libraryUrl, "Song library", libraryDescription, songs, SITE),
    body: listBody,
    site: SITE
  }));

  writeStaticPages(BUILD, shell, songs, SITE);
  writeCollectionPages(BUILD, shell, songs, SITE);
  writeBrowsePages(BUILD, shell, songs, SITE);
  writeWriterPages(BUILD, shell, songs, SITE);
  writeLegacySongRedirects(BUILD, songs, SITE);
  fs.writeFileSync(path.join(BUILD, "spa.html"), spaFallbackPage(shell));
  writeGatedPages(BUILD, shell, SITE);
  // last: index.html is both the homepage and the SPA fallback shell the other pages were stamped from
  writeHomePage(BUILD, shell, SITE, songs);

  fs.writeFileSync(path.join(BUILD, "sitemap.xml"), sitemapXml(songs, SITE));
  fs.writeFileSync(path.join(BUILD, "robots.txt"), robotsTxt(SITE));
  fs.writeFileSync(path.join(BUILD, "feed.xml"), feedXml(songs, SITE));
  fs.writeFileSync(path.join(BUILD, "llms.txt"), llmsTxt(songs, SITE, true));
  fs.writeFileSync(path.join(BUILD, `${INDEXNOW_KEY}.txt`), INDEXNOW_KEY);

  const persons = personsOf(songs);
  console.log(`Prerendered homepage, ${songs.length} song pages (+ id redirects), ${persons.length} writer pages (${persons.filter(p => p.indexable).length} indexed), ${writerGroups(songs).length} legacy credit URLs, ${COLLECTIONS.length} collections, account shells, /songs, /mission, /license, /terms, /upload, /new, /call-for-songs, /report, spa.html, sitemap.xml, feed.xml, robots.txt, llms.txt (${SITE})`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch(err => { console.error("Prerender failed:", err.message || err); process.exit(1); });
}
