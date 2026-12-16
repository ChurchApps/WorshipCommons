import { test, expect } from "@playwright/test";
import { WC_API } from "./helpers/api";

interface Row {
  id: string;
  title: string;
  writer: string;
  license: string;
  confidence?: string;
  firstLine?: string | null;
  videoUrl?: string;
  hasScore?: boolean;
  hasTiming?: boolean;
  fileUrls?: Record<string, string>;
}

let rows: Row[] = [];

test.beforeAll(async ({ request }) => {
  rows = await (await request.get(`${WC_API}/songs`)).json();
});

const pdWithFirstLine = () => rows.find(s => s.license === "PD" && s.firstLine && s.fileUrls?.midi) || rows.find(s => s.license === "PD" && s.firstLine);
const confOf = (s: Row) => s.confidence === "proofread-score" || s.confidence === "converted-from-abc" ? "score" : s.confidence;
const byConfidence = (c: string) => rows.filter(s => confOf(s) === c);

test.describe("song page: hero, modes, rights", () => {
  test("hero shows the first line and license on a public-domain song", async ({ page, request }) => {
    const song = pdWithFirstLine();
    test.skip(!song, "no seeded public-domain song carries a first line");
    const detail = await (await request.get(`${WC_API}/songs/${song!.id}`)).json();
    await page.goto(`/songs/${song!.id}`);

    const hero = page.getByTestId("song-hero");
    await expect(hero).toBeVisible();
    await expect(hero.getByTestId("first-line")).toHaveText(song!.firstLine as string);
    await expect(hero.getByTestId("license-badge")).toHaveAttribute("data-license", "PD");
    await expect(hero.getByTestId("license-badge")).toHaveText("Public domain");
    await expect(page.getByTestId("confidence-badge")).toHaveCount(0);
    if (detail.ccli) await expect(page.getByTestId("ccli-badge")).toHaveText(`CCLI ${detail.ccli}`);
    else await expect(page.getByTestId("ccli-badge")).toHaveCount(0);
    await expect(page.getByTestId("add-to-setlist")).toBeVisible();
  });

  test("copy attribution writes the package attribution (or the license notice) to the clipboard", async ({ page, context, request }) => {
    const song = pdWithFirstLine() || rows.find(s => s.license === "PD");
    test.skip(!song, "no seeded public-domain song");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const detail = await (await request.get(`${WC_API}/songs/${song!.id}`)).json();
    const expected = (detail.attribution || "").trim() || "Public domain. Free for every use, including commercial.";

    await page.goto(`/songs/${song!.id}`);
    await page.getByTestId("tab-about").click();
    const btn = page.getByTestId("rights-copy-attribution");
    await expect(btn).toHaveText("Copy attribution");
    await btn.click();
    await expect(btn).toHaveText("Copied");
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    const normalized = clip.replace(/\r\n?/g, "\n").split("\n").map(x => x.trimEnd()).join("\n").trim(); // Windows clipboard adds CRs
    expect(normalized).toBe(expected);
  });

  test("a song without media gets no preview, tempo, or Lead worship, but still the chart and the Project card", async ({ page, request }) => {
    // summary rows may omit videoUrl, so confirm on the detail that the candidate really has no Listen asset
    let bare: Row | undefined;
    for (const s of rows.filter(r => !r.fileUrls?.midi && !r.fileUrls?.timing && !r.fileUrls?.stemsZip && !r.fileUrls?.sheetPdf && !r.fileUrls?.demoAudio).slice(0, 8)) {
      const detail = await (await request.get(`${WC_API}/songs/${s.id}`)).json();
      if (!detail.videoUrl && !detail.fileUrls?.midi && !detail.fileUrls?.demoAudio) { bare = s; break; }
    }
    test.skip(!bare, "no seeded song without media");
    await page.goto(`/songs/${bare!.id}`);

    // no midi, no stems, no PDF: nothing to preview, no tempo, no Sheet music tab
    await expect(page.getByTestId("tab-sheet")).toHaveCount(0);
    await expect(page.getByTestId("panel-charts")).toBeVisible();
    await expect(page.getByTestId("hero-play")).toHaveCount(0);
    await expect(page.locator("#tempo")).toHaveCount(0);
    await expect(page.getByTestId("sheet-pdf-card")).toHaveCount(0);
    await expect(page.getByTestId("lead-worship")).toHaveCount(0);
    await expect(page.getByTestId("project-panel")).toBeVisible();
  });

  test("a timed hymn previews from the hero, practices from the sidebar, and links Lead worship in the chosen key", async ({ page }) => {
    const timed = rows.find(s => s.fileUrls?.midi && s.fileUrls?.timing && !s.fileUrls?.demoAudio && !s.fileUrls?.song);
    test.skip(!timed, "no seeded song with timing and a melody file");
    await page.goto(`/songs/${timed!.id}`);
    await expect(page.getByTestId("hero-play")).toHaveAttribute("aria-label", "Preview (synthesized)");
    await expect(page.locator(".player-meta")).toContainText("Piano preview");
    await expect(page.getByTestId("practice-card").locator("#tempo")).toBeVisible();

    const lead = page.getByTestId("lead-worship");
    await expect(lead).toBeVisible();
    expect(await lead.getAttribute("href")).toMatch(new RegExp(`/songs/[a-z0-9-]+-${timed!.id}/lead\\?key=`));
  });

  test("the piano preview credits the Salamander Grand Piano and plays it", async ({ page, request }) => {
    // summary rows may omit fileUrls, so confirm the melody file and the absence of a recording on the detail
    let midiOnly: Row | undefined;
    for (const s of rows.filter(r => r.hasScore || r.hasTiming || r.fileUrls?.midi).slice(0, 8)) {
      const detail = await (await request.get(`${WC_API}/songs/${s.id}`)).json();
      const urls = detail.fileUrls || {};
      if (urls.midi && !urls.demoAudio && !urls.master && !/\.(mp3|wav|m4a|ogg|flac)(\?|#|$)/i.test(urls.song || "")) { midiOnly = s; break; }
    }
    test.skip(!midiOnly, "no seeded song with only a melody file");
    const errors: string[] = [];
    page.on("console", m => { if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) errors.push(m.text()); });
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(`/songs/${midiOnly!.id}`);
    const credit = page.getByTestId("piano-credit");
    await expect(credit).toBeVisible();
    await expect(credit).toContainText("Salamander Grand Piano");
    await expect(credit).toContainText("Alexander Holm");
    await expect(credit.getByRole("link", { name: "Salamander Grand Piano" })).toHaveAttribute("href", "https://github.com/sfzinstruments/SalamanderGrandPiano");
    await expect(credit.getByRole("link", { name: "CC BY 3.0" })).toHaveAttribute("href", "https://creativecommons.org/licenses/by/3.0/");

    const soundfont = page.waitForResponse(r => r.url().endsWith("/soundfonts/acoustic_grand_piano-mp3.js"));
    await page.getByTestId("hero-play").click();
    expect((await soundfont).status()).toBe(200);
    await expect(page.locator(".player.playing")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("the vendored piano soundfont is the Salamander build: 88 keys, under 4 MB", async ({ request }) => {
    const res = await request.get("/soundfonts/acoustic_grand_piano-mp3.js");
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body.length).toBeLessThan(4 * 1024 * 1024);
    expect(body.includes("Salamander Grand Piano by Alexander Holm, CC BY 3.0"), "Salamander credit header").toBe(true);
    const names = "C Db D Eb E F Gb G Ab A Bb B".split(" ");
    const keys = Array.from({ length: 88 }, (_, i) => names[(i + 21) % 12] + (Math.floor((i + 21) / 12) - 1));
    expect(keys.filter(k => !body.includes(`"${k}": "data:audio/mp3;base64,`))).toEqual([]);
  });

  test("a writer recording plays in the hero instead of the synthesized midi", async ({ page }) => {
    // every package registers its song.json under the "song" role, so only an audio one is a recording —
    // the same test songFromApi applies before it promotes urls.song to demoAudioUrl
    const rec = rows.find(s => s.fileUrls?.demoAudio || /\.(mp3|wav|m4a|ogg|flac)(\?|#|$)/i.test(s.fileUrls?.song || ""));
    test.skip(!rec, "no seeded song with a demo recording");
    await page.goto(`/songs/${rec!.id}`);
    await expect(page.getByTestId("hero-play")).toHaveAttribute("aria-label", "Play");
    await expect(page.locator(".player-meta")).toContainText("Demo recording");
    await expect(page.locator(".player-meta")).not.toContainText("Synthesized preview");
    await expect(page.locator(".player-meta")).not.toContainText("Piano preview");
    await expect(page.getByTestId("piano-credit")).toHaveCount(0);
  });

  test("a hymn with a melody file and lyrics links Lead worship even without timing.json", async ({ page, request }) => {
    const row = rows.find(s => s.fileUrls?.midi && !s.fileUrls?.timing);
    test.skip(!row, "no seeded song with midi and no timing.json");
    const detail = await (await request.get(`${WC_API}/songs/${row!.id}`)).json();
    test.skip(!detail.chordPro, "candidate has no ChordPro to spread across the tune");
    await page.goto(`/songs/${row!.id}`);
    const lead = page.getByTestId("lead-worship");
    await expect(lead).toBeVisible();
    expect(await lead.getAttribute("href")).toMatch(/\/lead\?key=/);
    await lead.click();
    await expect(page.getByTestId("lead-worship")).toBeVisible();
    await expect(page.getByTestId("lead-play")).toBeEnabled({ timeout: 30000 });
    await expect(page.getByTestId("lead-line")).not.toBeEmpty();
  });

  test("Listen offers Watch a performance as a plain external link — no iframe", async ({ page }) => {
    const withVideo = rows.find(s => s.videoUrl && s.fileUrls?.midi) || rows.find(s => s.videoUrl);
    test.skip(!withVideo, "no seeded song with a YouTube link");
    await page.goto(`/songs/${withVideo!.id}`);

    const panel = page.getByTestId("recordings-card");
    await expect(panel).toBeVisible();
    const watch = panel.getByTestId("watch-link");
    await expect(watch).toContainText("Watch a performance");
    await expect(watch).toHaveAttribute("href", withVideo!.videoUrl as string);
    await expect(watch).toHaveAttribute("target", "_blank");
    await expect(panel.locator("iframe")).toHaveCount(0);
    await expect(page.locator(".yt-embed")).toHaveCount(0);
  });

  test("About shows the rights matrix with five uses; project is allowed on a public-domain song", async ({ page }) => {
    const song = rows.find(s => s.license === "PD");
    test.skip(!song, "no seeded public-domain song");
    await page.goto(`/songs/${song!.id}`);
    await page.getByTestId("tab-about").click();

    const matrix = page.getByTestId("rights-matrix");
    await expect(matrix).toBeVisible();
    await expect(matrix.locator("tbody tr")).toHaveCount(5);
    for (const use of ["project", "print", "stream", "arrange", "record"]) {
      await expect(page.getByTestId(`rights-${use}`)).toBeVisible();
    }
    await expect(page.getByTestId("rights-project")).toHaveAttribute("data-allowed", "true");
    await expect(page.getByTestId("rights-project")).toContainText("You may");
    await expect(page.getByTestId("rights-project")).not.toContainText("You may not");
    // the deed lists stay with the matrix, and the pasteable attribution is right there
    await expect(page.getByTestId("you-may")).toContainText("Sell your own arrangement or recording");
    await expect(page.getByTestId("attribution-text")).not.toBeEmpty();
  });

  test("no proofread caveat on the song or sheet page, whatever the confidence", async ({ page }) => {
    const derived = byConfidence("score").find(s => s.fileUrls?.abc) || byConfidence("score")[0];
    test.skip(!derived, "seed lacks a scored song");

    await page.goto(`/songs/${derived.id}`);
    await expect(page.getByTestId("song-hero")).toBeVisible();
    // a bare id lands on the slugged canonical URL
    await expect(page).toHaveURL(new RegExp(`/songs/[a-z0-9-]+-${derived.id}$`));
    await expect(page.getByTestId("derived-banner")).toHaveCount(0);
    await expect(page.getByTestId("confidence-badge")).toHaveCount(0);

    await page.goto(`/songs/${derived.id}/sheet`);
    await expect(page.getByTestId("sheet-footer")).toBeVisible();
    await expect(page.getByTestId("derived-banner")).toHaveCount(0);
    await expect(page.getByTestId("sheet-footer")).not.toContainText("not yet proofread");
    await expect(page.getByTestId("sheet-footer")).not.toContainText("Free for churches");
  });

  test("the print page adds a large-print size and keeps the attribution in the footer", async ({ page }) => {
    const song = rows.find(s => s.license === "PD");
    test.skip(!song, "no seeded public-domain song");
    await page.goto(`/songs/${song!.id}/print`);
    await expect(page.getByRole("heading", { name: song!.title })).toBeVisible();

    const large = page.getByTestId("print-large");
    await expect(page.getByLabel("Large print")).toBeVisible();
    await large.check();
    await expect(large).toBeChecked();
    const size = await page.locator("main").evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeGreaterThanOrEqual(22);
    // section labels stay, and the footer carries the attribution
    await expect(page.locator(".print-stanza p").first()).toBeVisible();
    await expect(page.getByTestId("print-footer")).toContainText("Public domain");
    // the Print button is still the only button called Print
    await expect(page.getByRole("button", { name: "Print" })).toBeVisible();
  });
});
