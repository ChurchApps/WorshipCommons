import { expect, test } from "@playwright/test";

const songs = [
  { id: "YxPfAFYWOaG", title: "Amazing Grace", language: "English", rank: 10, downloadCount: 2 },
  { id: "9TNnsFzTZb4", title: "Mi Corazón", language: "Spanish", rank: 6, downloadCount: 3 },
  { id: "2F9k4IkmoHX", title: "Doxology", language: "English", rank: 2, downloadCount: 20 },
  { id: "Z8zZ1SBRMoo", title: "Holy, Holy, Holy", language: "English", rank: 1, downloadCount: 5 }
].map(s => ({ ...s, writer: "Writer", license: "PD", hasChords: true, hasScore: true, songKey: "G" }));

test.beforeEach(async ({ page }) => {
  await page.route("**/commons/songs", route => route.fulfill({ json: songs }));
  await page.route("**/commons/songs/lyric-index", route => route.fulfill({ json: [{ id: songs[0].id, lyrics: "was blind" }] }));
});

test("mobile discovery, typo, lyric and cross-language search", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  let lists = 0;
  page.on("request", req => { if (req.url().endsWith("/commons/songs")) lists++; });
  await page.goto("/");
  await expect(page.getByRole("searchbox")).toBeInViewport();
  await expect(page.getByTestId("home-langs")).toBeVisible();
  expect(lists).toBe(1);
  await expect(page.getByRole("link", { name: /Grace and praise/ })).toHaveAttribute("href", /setlists\/shared/);
  await page.getByRole("searchbox").fill("was blind");
  await page.getByRole("searchbox").press("Enter");
  const rows = page.locator(".t-row");
  await expect(rows.first()).toContainText("Amazing Grace");
  await page.locator("#q").fill("amzaing grace");
  await expect(rows.first()).toContainText("Amazing Grace");
  await page.locator("#q").fill("mi corazon");
  await page.getByText("Show matches in all languages").click();
  await expect(rows.first()).toContainText("Mi Corazón");
  await page.locator("#q").fill("");
  await expect(rows.first()).toContainText("Amazing Grace");
  await page.selectOption("#sort", "downloads");
  await expect(rows.first()).toContainText("Doxology");
});

test("B1Admin receives the published ID and the transposed key", async ({ page }) => {
  const song = { ...songs[0], chordPro: "Verse 1\n[G]Amazing grace", fileUrls: {} };
  await page.route("**/commons/songs/*/page", route => route.fulfill({ json: { song, family: [], history: [], similar: [] } }));
  await page.goto("/songs/amazing-grace-YxPfAFYWOaG?key=D");
  const open = page.getByRole("link", { name: /Open in B1Admin/ });
  await expect(open).toHaveAttribute("href", /serving\/songs\?commons=YxPfAFYWOaG&key=D$/);
  await page.selectOption("#transpose", "F#");
  await expect(open).toHaveAttribute("href", /key=F%23$/);
});
