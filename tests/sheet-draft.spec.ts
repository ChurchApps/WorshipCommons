import { test, expect, Page } from "@playwright/test";

// Every response is mocked: the seed library need not hold a machine-drafted score.
const ID = "draftsong01";
const abc = (subtitle: string) => `X: 1
T: У Креста
${subtitle}M: 4/4
L: 1/4
K: F
A B A G | F4 |]
w: У кре- ста хо- чу
`;
const DRAFT = "T: Software draft from a MIDI file, not yet checked by a musician\n";

async function mockSong(page: Page, score: string) {
  const song = { id: ID, title: "У Креста", writer: "", language: "Russian", license: "PD", songKey: "F", chordPro: "Verse 1\nУ креста хочу", abcUrl: "/mock/tune.abc", downloadCount: 0, saveCount: 0, ratingCount: 0, ratingSum: 0 };
  await page.route(/\/commons\//, r => r.fulfill({ json: [] }));
  await page.route(new RegExp(`/commons/songs/${ID}$`), r => r.fulfill({ json: song }));
  await page.route(new RegExp(`/commons/songs/${ID}/page`), r => r.fulfill({ json: { song, similar: [], history: [], family: [] } }));
  await page.route("**/mock/tune.abc", r => r.fulfill({ body: score, contentType: "text/plain; charset=utf-8" }));
}

test.describe("machine-drafted score", () => {
  test("sheet page says it is unchecked and keeps the words under a non-Latin title", async ({ page }) => {
    await mockSong(page, abc(DRAFT));
    await page.goto(`/songs/${ID}/sheet`);
    await expect(page.getByTestId("sheet-draft-note")).toBeVisible();
    await expect(page.getByTestId("sheet-footer")).toHaveAttribute("data-score-source", "midi");
    await expect(page.getByTestId("sheet-paper")).toContainText("кре-");
  });

  test("song page says the melody is unchecked", async ({ page }) => {
    await mockSong(page, abc(DRAFT));
    await page.goto(`/songs/${ID}`);
    await page.getByTestId("tab-sheet").click();
    await expect(page.getByTestId("melody-draft-note")).toBeVisible();
  });

  test("a checked score carries no note", async ({ page }) => {
    await mockSong(page, abc(""));
    await page.goto(`/songs/${ID}/sheet`);
    await expect(page.getByTestId("sheet-paper").locator("svg")).toBeVisible();
    await expect(page.getByTestId("sheet-draft-note")).toHaveCount(0);
  });

  test("a translation borrowing the tune does not show the original's printed verses", async ({ page }) => {
    await mockSong(page, `${abc(DRAFT).replace("T: У Креста", "T: Near the Cross")}W: Verse 1:\nW: Jesus, keep me near the cross\n`);
    await page.goto(`/songs/${ID}/sheet`);
    await expect(page.getByTestId("sheet-paper").locator("svg")).toBeVisible();
    await expect(page.getByTestId("sheet-paper")).not.toContainText("keep me near");
  });
});
