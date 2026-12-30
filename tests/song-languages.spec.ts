import { test, expect, type Page } from "@playwright/test";

const ID = "langspec001";
const HEBREW = "Verse 1\n[G]הללו את [C]יהוה";
const TIMING = "https://content.example/langspec001/timing.json";

// Every commons request is answered here, so the spec needs no seeded catalog and no real sign-in.
const stubSong = async (page: Page, language: string, chordPro: string) => {
  const song = {
    id: ID,
    title: "Language Song",
    writer: "Spec Writer",
    year: 1900,
    themes: "",
    songKey: "G",
    bpm: 90,
    timeSignature: "4/4",
    language,
    scripture: "",
    license: "PD",
    downloadCount: 0,
    likeCount: 0,
    hasChords: true,
    chordPro,
    lyricsUrl: TIMING
  };
  await page.route(/\/commons\//, route => route.fulfill({ json: [] }));
  await page.route(new RegExp(`/commons/songs/${ID}$`), route => route.fulfill({ json: song }));
  await page.route(new RegExp(`/commons/songs/${ID}/page$`), route => route.fulfill({ json: { song, history: [], family: [], similar: [] } }));
  await page.route(TIMING, route => route.fulfill({
    json: {
      duration: 4,
      stanzas: [{ label: "Verse 1", lines: [[{ t: 0, d: 1, text: "הללו" }, { t: 1, d: 1, text: "את" }], [{ t: 2, d: 1, text: "יהוה" }]] }]
    }
  }));
};

test.describe("a Hebrew song reads right to left", () => {
  test.beforeEach(({ page }) => stubSong(page, "Hebrew", HEBREW));

  test("on the song page, with its chords left to right", async ({ page }) => {
    await page.goto(`/songs/${ID}`);
    await expect(page.locator(".chart-body .stanza")).toHaveAttribute("dir", "rtl");
    const chords = page.locator(".chart-body .seg .c");
    await expect(chords).toHaveText(["G", "C"]);
    for (const chord of await chords.all()) await expect(chord).toHaveCSS("direction", "ltr");
  });

  test("on the printed chart, with its chords left to right", async ({ page }) => {
    await page.goto(`/songs/${ID}/print`);
    await expect(page.locator(".print-stanza")).toHaveAttribute("dir", "rtl");
    const chords = page.locator(".print-chord");
    await expect(chords).toHaveText(["G", "C"]);
    for (const chord of await chords.all()) await expect(chord).toHaveCSS("direction", "ltr");
  });

  test("on the projector", async ({ page }) => {
    await page.goto(`/songs/${ID}/project`);
    const line = page.getByTestId("projector-slide").locator("p");
    await expect(line).toHaveText("הללו את יהוה");
    await expect(line).toHaveCSS("direction", "rtl");
  });

  test("on the lead worship screen", async ({ page }) => {
    await page.goto(`/songs/${ID}/lead`);
    await expect(page.getByTestId("lead-line")).toContainText("הללו");
    await expect(page.getByTestId("lead-line")).toHaveCSS("direction", "rtl");
    await expect(page.getByTestId("lead-next")).toContainText("יהוה");
    await expect(page.getByTestId("lead-next")).toHaveCSS("direction", "rtl");
  });
});

test("an English song sets no text direction", async ({ page }) => {
  await stubSong(page, "English", "Verse 1\n[G]Praise the [C]Lord");
  await page.goto(`/songs/${ID}`);
  const stanza = page.locator(".chart-body .stanza");
  await expect(stanza).toContainText("Praise the");
  await expect(stanza).not.toHaveAttribute("dir");
});

test.describe("upload", () => {
  test.beforeEach(async ({ page }) => {
    await page.route(/\/commons\//, route => route.fulfill({ json: [] }));
    await page.addInitScript(() => {
      localStorage.setItem("wcJwt", "spec");
      localStorage.setItem("wcUser", JSON.stringify({ id: "langspecusr", email: "spec@example.com", firstName: "Spec", lastName: "User" }));
    });
    await page.goto("/upload");
  });

  test("offers every song language once", async ({ page }) => {
    await expect(page.locator("#lang")).toBeVisible();
    const offered = await page.locator("#lang option").evaluateAll(options => options.map(o => (o as HTMLOptionElement).value));
    const site = [
      "English", "Spanish", "German", "French", "Portuguese", "Russian", "Hungarian", "Albanian", "Malayalam"
    ];
    const others = [
      "Afrikaans", "Chinese", "Dutch", "Hebrew", "Italian", "Latin", "Maltese", "Romanian", "Slovak", "Swedish", "Zulu"
    ];
    expect([...offered].sort()).toEqual([...site, ...others].sort());
  });

  test("previews Hebrew words right to left", async ({ page }) => {
    await page.selectOption("#lang", "Hebrew");
    await page.fill("#lyrics", HEBREW);
    await expect(page.locator("#lang")).toHaveValue("Hebrew");
    const stanza = page.getByTestId("chordpro-preview").locator(".stanza");
    await expect(stanza).toContainText("הללו");
    await expect(stanza).toHaveAttribute("dir", "rtl");
  });
});
