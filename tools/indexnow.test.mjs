// node --test tools/indexnow.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { sitemapEntries, changedUrls, payload } from "./indexnow.mjs";
import { sitemapXml, INDEXNOW_KEY } from "./prerender.mjs";

globalThis.fetch = async (url) => { throw new Error(`unexpected network call: ${url}`); };

const SONGS = [
  { id: "OldHymn0001", title: "Old Hymn", writer: "A. Writer", license: "PD", publishedAt: "2024-01-01T00:00:00.000Z" },
  { id: "NewSong0001", title: "New Song", writer: "B. Writer", license: "WC", publishedAt: "2026-12-10T00:00:00.000Z" }
];

test("only recently changed sitemap URLs are pinged unless --all", () => {
  const entries = sitemapEntries(sitemapXml(SONGS, "https://example.test"));
  const now = Date.parse("2026-12-12T00:00:00Z");
  assert.deepEqual(changedUrls(entries, { now }), ["https://example.test/no-ccli/", "https://example.test/songs/a-z/", "https://example.test/songs/a-z/n/", "https://example.test/songs/new-song-NewSong0001/"]);
  const all = changedUrls(entries, { all: true, now });
  assert.ok(all.includes("https://example.test/"));
  assert.ok(all.includes("https://example.test/songs/old-hymn-OldHymn0001/"));
});

test("payload names the host and the served key file", () => {
  const body = payload("https://example.test", ["https://example.test/a/"]);
  assert.equal(body.host, "example.test");
  assert.equal(body.keyLocation, `https://example.test/${INDEXNOW_KEY}.txt`);
  assert.match(INDEXNOW_KEY, /^[a-f0-9]{32}$/);
});
