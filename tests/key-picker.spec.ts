import { test, expect, type Page } from "@playwright/test";

const stubSong = async (page: Page, songKey: string) => {
  const song = {
    id: "keyspec0001",
    title: "Minor Key Song",
    writer: "Spec Writer",
    year: 1900,
    themes: "",
    songKey,
    bpm: 90,
    timeSignature: "4/4",
    language: "English",
    scripture: "",
    license: "PD",
    downloadCount: 0,
    likeCount: 0,
    hasChords: true,
    chordPro: `Verse 1\n[${songKey}]First line of the song\n[${songKey}]Second line of the song`
  };
  await page.route(/\/commons\/songs\/keyspec0001$/, route => route.fulfill({ json: song }));
  await page.route(/\/commons\/songs\/keyspec0001\/page$/, route => route.fulfill({ json: { song, history: [], family: [], similar: [] } }));
};

// Minor songs list C#m and G#m; a key stored or linked as Dbm or Abm must still find its option, or the select shows Cm.
for (const { songKey, key } of [{ songKey: "Abm", key: "Abm" }, { songKey: "Em", key: "Dbm" }]) {
  test(`every key picker shows ${key} on a song in ${songKey}`, async ({ page }) => {
    await stubSong(page, songKey);
    const root = key.slice(0, -1);

    await page.goto(`/songs/keyspec0001?key=${key}`);
    await expect(page.locator("#key-label")).toHaveText(key);
    await expect(page.locator("#transpose")).toHaveValue(root);
    await expect(page.locator("#transpose option")).toHaveCount(12);

    await page.goto(`/songs/keyspec0001/sheet?key=${key}`);
    await expect(page.getByTestId("sheet-key")).toHaveValue(root);
    await expect(page.getByTestId("sheet-key").locator("option")).toHaveCount(12);

    await page.goto(`/songs/keyspec0001/lead?key=${key}`);
    await expect(page.getByTestId("lead-key")).toHaveValue(key);
    await expect(page.getByTestId("lead-key").locator("option")).toHaveCount(12);

    await page.evaluate(savedKey => {
      const now = new Date().toISOString();
      localStorage.setItem("wcSetlists", JSON.stringify([{ id: "keyspec", name: "Minor keys", createdAt: now, updatedAt: now, items: [{ songId: "keyspec0001", key: savedKey, capo: 0 }] }]));
    }, key);
    await page.goto("/setlists/keyspec");
    await expect(page.getByTestId("item-key")).toHaveValue(key);
    await expect(page.getByTestId("item-key").locator("option")).toHaveCount(12);
  });
}
