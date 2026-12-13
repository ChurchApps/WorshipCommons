// After a prod deploy: tell IndexNow (Bing, Yandex, Seznam, Naver) which pages changed.
// ChatGPT search reads Bing's index, so a new song can be found there in days instead of weeks.
// Sends the sitemap URLs whose lastmod is within --days (default 14), or every URL with --all.
// Never fails the deploy: a rejected or unreachable ping is logged and the process exits 0.
// Usage: node tools/indexnow.mjs [buildDir] [siteBase] [--days N | --all] [--dry-run]
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { INDEXNOW_KEY } from "./prerender.mjs";

const ENDPOINT = "https://api.indexnow.org/indexnow";
const BATCH = 10000;

/** @returns {{ loc: string, lastmod: string }[]} */
export function sitemapEntries(xml) {
  return [...xml.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?<\/url>/g)]
    .map(m => ({ loc: m[1].replace(/&amp;/g, "&"), lastmod: m[2] || "" }));
}

export function changedUrls(entries, { all = false, days = 14, now = Date.now() } = {}) {
  if (all) return entries.map(e => e.loc);
  const since = new Date(now - days * 86400000).toISOString().slice(0, 10);
  return entries.filter(e => e.lastmod && e.lastmod >= since).map(e => e.loc);
}

export function payload(site, urls) {
  const host = new URL(site).host;
  return { host, key: INDEXNOW_KEY, keyLocation: `${site}/${INDEXNOW_KEY}.txt`, urlList: urls };
}

async function run() {
  const args = process.argv.slice(2);
  const flags = new Set(args.filter(a => a.startsWith("--")));
  const positional = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--days");
  const build = positional[0] || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "build");
  const site = (positional[1] || "https://worshipcommons.org").replace(/\/$/, "");
  const daysAt = args.indexOf("--days");
  const days = daysAt >= 0 ? Number(args[daysAt + 1]) || 14 : 14;

  const xml = fs.readFileSync(path.join(build, "sitemap.xml"), "utf8");
  const urls = changedUrls(sitemapEntries(xml), { all: flags.has("--all"), days });
  if (!urls.length) { console.log("IndexNow: no changed URLs"); return; }
  if (flags.has("--dry-run")) { console.log(`IndexNow (dry run): ${urls.length} URLs`, urls.slice(0, 5)); return; }

  for (let i = 0; i < urls.length; i += BATCH) {
    const body = payload(site, urls.slice(i, i + BATCH));
    try {
      const res = await fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(body) });
      console.log(`IndexNow: ${body.urlList.length} URLs → ${res.status}`);
    } catch (err) {
      console.log(`IndexNow: ping failed (${err.message || err}); deploy continues`);
    }
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch(err => { console.log(`IndexNow skipped: ${err.message || err}`); });
}
