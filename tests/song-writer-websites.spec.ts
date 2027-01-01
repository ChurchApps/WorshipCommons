import { test, expect, type Page } from "@playwright/test";

const ID = "websitespec";
const song = {
  id: ID,
  title: "Website Spec Song",
  writer: "Ann Spec and Bob Spec",
  authorId: "authorann01",
  year: 1998,
  themes: "",
  songKey: "G",
  language: "English",
  scripture: "",
  license: "WC",
  ccli: "2445634",
  ccliReport: false,
  downloadCount: 0,
  chordPro: "Verse 1\n[G]Sing a line of praise."
};
const ANN = { id: "authorann01", name: "Ann Spec", links: [{ label: "Home", url: "https://ann.example/" }], supportLinks: [{ label: "Give", url: "https://ann.example" }] };
const BOB = { id: "authorbob01", name: "Bob Spec", links: [], supportLinks: [{ label: "Bob Spec Music", url: "https://bob.example/" }] };
const NONE = { links: [], supportLinks: [] };

async function open(page: Page, ann: object, bob: object, over: object = {}) {
  await page.route(new RegExp(`/commons/songs/${ID}/page`), r => r.fulfill({ json: { song: { ...song, ...over }, history: [], family: [], similar: [] } }));
  await page.route(/\/commons\/authors\/by-name\?/, r => r.fulfill({ json: new URL(r.request().url()).searchParams.get("name") === "Ann Spec" ? ann : bob }));
  await page.route(/\/commons\/authors\/authorann01$/, r => r.fulfill({ json: ann }));
  await page.goto(`/songs/${ID}`);
  await expect(page.getByRole("heading", { name: song.title })).toBeVisible();
}

test("the second writer's website is a direct button when it is the only one", async ({ page }) => {
  await open(page, { ...ANN, ...NONE }, BOB);
  await expect(page.getByTestId("support-writer")).toHaveText("Writer’s website");
  await expect(page.getByTestId("support-writer")).toHaveAttribute("href", "https://bob.example/");
});

test("several writers' websites open as a menu that says whose each is", async ({ page }) => {
  await open(page, ANN, BOB);
  await expect(page.getByTestId("support-writer")).toHaveText("Writers’ websites");
  await page.getByTestId("support-writer").click();
  await expect(page.getByTestId("support-option")).toHaveText(["Ann Spec · Home", "Bob Spec Music"]);
});

test("a song with a CCLI number says reporting is appreciated but not required", async ({ page }) => {
  await open(page, ANN, BOB);
  await expect(page.getByTestId("ccli-note")).toContainText("appreciated but not required");
});

for (const { state, over } of [
  { state: "without a CCLI number", over: { ccli: null } },
  { state: "in the public domain", over: { license: "PD" } }
]) {
  test(`a song ${state} has no CCLI reporting note`, async ({ page }) => {
    await open(page, ANN, BOB, over);
    await expect(page.getByTestId("ccli-note")).toHaveCount(0);
  });
}
