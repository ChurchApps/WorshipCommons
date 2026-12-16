import { test, expect } from "@playwright/test";
import { WC_API, songIdByTitle } from "./helpers/api";

let AMAZING_GRACE = "";
let SILENT_NIGHT = "";
let ABIDE = "";
let BARE_SONG = "";

test.beforeAll(async ({ request }) => {
  AMAZING_GRACE = `/songs/${await songIdByTitle(request, "Amazing Grace")}`;
  SILENT_NIGHT = `/songs/${await songIdByTitle(request, "Silent Night")}`;
  ABIDE = `/songs/${await songIdByTitle(request, "Abide, O Dearest Jesus")}`;
  const list = await (await request.get(`${WC_API}/songs`)).json();
  const bare = list.find((s: { hasMidi?: boolean; hasDemo?: boolean; hasStems?: boolean; hasAccompaniment?: boolean }) =>
    !s.hasMidi && !s.hasDemo && !s.hasStems && !s.hasAccompaniment);
  if (!bare) throw new Error("No seeded song without media found");
  BARE_SONG = `/songs/${bare.id}`;
});

test.describe("song page", () => {
  test("renders the chart with stanzas and metadata", async ({ page }) => {
    await page.goto(AMAZING_GRACE + "");
    await expect(page.getByRole("heading", { name: "Amazing Grace" })).toBeVisible();
    await expect(page.locator(".byline")).toContainText("John Newton · 1779");
    for (const label of ["Verse 1", "Verse 2"]) {
      await expect(page.locator(".stanza-label", { hasText: label })).toBeVisible();
    }
    await expect(page.locator("#key-label")).toHaveText("G");
    await expect(page.locator(".sheet .pd-badge")).toContainText("Public domain");
    // the license note and the rights matrix live in the About mode
    await expect(page.locator(".license-note")).toContainText("Public domain");
    await expect(page.locator(".license-note")).toContainText("including commercial");
    await expect(page.locator(".license-note")).not.toContainText("anywhere");
    await expect(page.locator(".license-note")).not.toContainText("worldwide");
  });

  test("transposes chords to any key", async ({ page }) => {
    await page.goto(AMAZING_GRACE + "");
    const firstChord = page.locator(".stanza .seg .c").first();
    await expect(firstChord).toHaveText("G");

    await page.selectOption("#transpose", "A");
    await expect(firstChord).toHaveText("A");
    await expect(page.locator("#key-label")).toHaveText("A");
    // Em (relative minor) moves with the key: G->A means Em->F#m
    await expect(page.locator(".stanza .seg .c", { hasText: "F#m" }).first()).toBeVisible();

    await page.selectOption("#transpose", "Bb");
    await expect(firstChord).toHaveText("Bb");
  });

  test("show-chords toggle hides the chord line", async ({ page }) => {
    await page.goto(AMAZING_GRACE + "");
    const firstChord = page.locator(".stanza .seg .c").first();
    await expect(firstChord).toBeVisible();
    await page.uncheck("#chords-toggle");
    await expect(firstChord).toBeHidden();
    await page.check("#chords-toggle");
    await expect(firstChord).toBeVisible();
  });

  test("chordpro and lyrics downloads carry real content", async ({ page }) => {
    const cho = await page.request.get(`${WC_API}${AMAZING_GRACE}/chordpro`);
    expect(cho.ok()).toBeTruthy();
    const choText = await cho.text();
    expect(choText).toContain("{title: Amazing Grace}");
    expect(choText).toContain("[G]Amazing grace! how [C]sweet the [G]sound,");

    const lyr = await page.request.get(`${WC_API}${AMAZING_GRACE}/lyrics`);
    const lyrText = await lyr.text();
    expect(lyrText).toContain("Amazing grace! how sweet the sound,");
    expect(lyrText).not.toContain("[");
  });

  test("real translations link both ways through the commons", async ({ page }) => {
    await page.goto(SILENT_NIGHT + "");
    await expect(page.getByTestId("demo-audio")).toHaveCount(0);
    await expect(page.locator(".mt-zip")).toHaveCount(0);
    await expect(page.locator(".rel-list a", { hasText: "Stille Nacht" })).toBeVisible();
    await expect(page.locator(".rel-list a", { hasText: "Noche de Paz" })).toBeVisible();

    await page.locator(".rel-list a", { hasText: "Stille Nacht" }).click();
    await expect(page.getByRole("heading", { name: "Stille Nacht" })).toBeVisible();
    await expect(page.locator(".rel-list a", { hasText: "Silent Night" })).toBeVisible();
  });

  test("a seeded hymn renders with real lyrics and flat-key transposition", async ({ page }) => {
    await page.goto(SILENT_NIGHT + "");
    await expect(page.getByRole("heading", { name: "Silent Night" })).toBeVisible();
    await expect(page.getByText("all is calm,")).toBeVisible();
    const firstChord = page.locator(".stanza .seg .c").first();
    await expect(firstChord).toHaveText("Bb");
    await page.selectOption("#transpose", "C");
    await expect(firstChord).toHaveText("C");

    // the composition pack carries the real PD melody MIDI from the Open Hymnal import
    const packLink = page.getByRole("link", { name: "Composition pack" });
    await expect(packLink).toBeVisible();
    const pack = await page.request.get(await packLink.getAttribute("href"));
    expect(pack.ok()).toBeTruthy();
    expect((await pack.body()).subarray(0, 2).toString()).toBe("PK");
  });

  test("tempo control and the Lead worship link on a timed hymn", async ({ page }) => {
    await page.goto(ABIDE + "");
    await expect(page.locator("#tempo")).toBeVisible();
    await expect(page.locator(".tempo-val").first()).toContainText("BPM");

    // the sing-along overlay is gone from this page: Lead worship is its own route, linked from the hero in the chosen key
    await expect(page.getByTestId("sing-along")).toHaveCount(0);
    const lead = page.getByTestId("lead-worship");
    await expect(lead).toBeVisible();
    expect(await lead.getAttribute("href")).toMatch(new RegExp(`/songs/[a-z0-9-]+-${ABIDE.slice(-11)}/lead\\?key=`));
  });

  test("voice parts are detected from the midi and selectable", async ({ page }) => {
    await page.goto(ABIDE + "");
    const parts = page.getByTestId("parts");
    await expect(parts).toBeVisible();
    await expect(parts.locator(".part-btn")).toHaveText(["All", "Soprano", "Alto", "Tenor", "Bass"]);
    await expect(parts.locator(".part-btn.on")).toHaveText("All");
    await parts.getByRole("button", { name: "Tenor" }).click();
    await expect(parts.locator(".part-btn.on")).toHaveText("Tenor");
  });

  test("songs without a melody file get no player and no Lead worship link", async ({ page }) => {
    await page.goto(BARE_SONG);
    await expect(page.locator(".song-title")).toBeVisible();
    await expect(page.getByTestId("hero-play")).toHaveCount(0);
    await expect(page.getByTestId("sing-along")).toHaveCount(0);
    await expect(page.getByTestId("lead-worship")).toHaveCount(0);
  });

  test("a hymn with a melody file links Lead worship even without timing.json", async ({ page, request }) => {
    const list = await (await request.get(`${WC_API}/songs`)).json();
    const row = list.find((s: { fileUrls?: Record<string, string> }) => s.fileUrls?.midi && !s.fileUrls?.timing);
    test.skip(!row, "no seeded song with midi and no timing.json");
    const detail = await (await request.get(`${WC_API}/songs/${row.id}`)).json();
    test.skip(!detail.chordPro, "candidate has no ChordPro to spread across the tune");
    await page.goto(`/songs/${row.id}`);
    const lead = page.getByTestId("lead-worship");
    await expect(lead).toBeVisible();
    expect(await lead.getAttribute("href")).toMatch(/\/lead\?key=/);
  });

  test("print chart renders a printable page in the chosen key", async ({ page }) => {
    await page.goto(AMAZING_GRACE + "/print");
    await expect(page.getByRole("heading", { name: "Amazing Grace" })).toBeVisible();
    // lyric lines are split across chord segments — match within one segment
    await expect(page.getByText("sweet the").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Print" })).toBeVisible();
    await expect(page.locator(".print-chord").first()).toHaveText("G");

    // ?key= transposes the printed chart
    await page.goto(AMAZING_GRACE + "/print?key=A");
    await expect(page.getByText("Key of A")).toBeVisible();
    await expect(page.locator(".print-chord").first()).toHaveText("A");
  });
});
