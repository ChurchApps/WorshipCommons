import { test, expect, type Page } from "@playwright/test";
import { personPath } from "../src/credits.mjs";

const song = (id: string, writer: string) => ({
  id,
  title: `Song ${id}`,
  writer,
  year: 1900,
  themes: "",
  songKey: "C",
  language: "English",
  scripture: "",
  license: "PD"
});
const LONG = "Johann D. Spec";
const CO_WRITTEN = [song("cowrite0001", `${LONG} & Ann Other`), song("cowrite0002", `${LONG} & Ann Other`)];
const SOLO = song("solosong001", "Johann Spec");
const FILLED = {
  bio: "Writes with friends.",
  portraitUrl: "/spec-portrait.png",
  links: [{ label: "Site", url: "https://writer.example" }],
  supportLinks: [{ label: "Give", url: "https://give.example" }]
};
const EMPTY = { links: [], supportLinks: [] };

const stubCatalog = (page: Page, songs: ReturnType<typeof song>[]) => page.route(/\/commons\/songs$/, r => r.fulfill({ json: songs }));

// null fails the request
const stubByName = (page: Page, name: string, record: object | null) => page.route(/\/commons\/authors\/by-name\?/, r => {
  if (new URL(r.request().url()).searchParams.get("name") !== name || !record) return r.fulfill({ status: 500, json: {} });
  return r.fulfill({ json: record });
});

const expectFilled = async (page: Page) => {
  await expect(page.getByTestId("writer-bio")).toHaveText(FILLED.bio);
  await expect(page.getByTestId("writer-portrait")).toHaveAttribute("src", FILLED.portraitUrl);
  await expect(page.getByTestId("writer-links").getByRole("link", { name: "Site" })).toHaveAttribute("href", "https://writer.example");
  await expect(page.getByTestId("support-writer")).toHaveAttribute("href", "https://give.example");
};

test("a writer with only co-written songs shows their profile", async ({ page }) => {
  await stubCatalog(page, CO_WRITTEN);
  await stubByName(page, LONG, { id: "authorname1", name: LONG, ...FILLED });
  await page.goto(personPath(LONG));
  await expectFilled(page);
});

// One person, two spellings, two author rows: the page is named by the longer spelling, the solo song points at the other row.
const byName = { id: "authorname1", name: LONG };
const solo = { id: "authorsolo1", name: "Johann Spec" };
for (const { state, named, own } of [
  { state: "the by-name record is empty", named: { ...byName, ...EMPTY }, own: { ...solo, ...FILLED } },
  { state: "the solo song's record is empty", named: { ...byName, ...FILLED }, own: { ...solo, ...EMPTY } },
  { state: "the fields are split between both", named: { ...byName, ...EMPTY, bio: FILLED.bio, links: FILLED.links }, own: { ...solo, ...FILLED, bio: "", links: [] } },
  { state: "the by-name request fails", named: null, own: { ...solo, ...FILLED } },
  { state: "the solo record request fails", named: { ...byName, ...FILLED }, own: null }
]) {
  test(`a writer spelled two ways keeps their profile when ${state}`, async ({ page }) => {
    await stubCatalog(page, [...CO_WRITTEN, SOLO]);
    await page.route(/\/commons\/songs\/solosong001$/, r => r.fulfill({ json: { ...SOLO, authorId: solo.id } }));
    await stubByName(page, LONG, named);
    await page.route(/\/commons\/authors\/authorsolo1$/, r => own ? r.fulfill({ json: own }) : r.fulfill({ status: 500, json: {} }));
    await page.goto(personPath(LONG));
    await expectFilled(page);
  });
}

test("the solo song's record is not fetched again when it is the by-name record", async ({ page }) => {
  let fetched = 0;
  await stubCatalog(page, [...CO_WRITTEN, SOLO]);
  await page.route(/\/commons\/songs\/solosong001$/, r => r.fulfill({ json: { ...SOLO, authorId: byName.id } }));
  await stubByName(page, LONG, { ...byName, ...FILLED });
  await page.route(/\/commons\/authors\/authorname1$/, r => { fetched++; return r.fulfill({ json: { ...byName, ...FILLED } }); });
  await page.goto(personPath(LONG));
  await expectFilled(page);
  expect(fetched).toBe(0);
});
