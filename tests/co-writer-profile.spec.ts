import { test, expect } from "@playwright/test";
import { WC_API } from "./helpers/api";
import { catalogPersons, creditParts } from "../src/credits.mjs";

test("a writer with only co-written songs shows their profile", async ({ page, request }) => {
  const songs = await (await request.get(`${WC_API}/songs`)).json();
  const person = catalogPersons(songs).find(p => p.songs.every(x => creditParts(x.song.writer).filter(c => c.person).length > 1));
  test.skip(!person, "every writer in this catalog has a song of their own");
  await page.route(/\/authors\/by-name\?/, r => {
    expect(new URL(r.request().url()).searchParams.get("name")).toBe(person.name);
    return r.fulfill({ json: { id: "author00001", name: person.name, bio: "Writes with friends.", links: [{ label: "Site", url: "https://writer.example" }], supportLinks: [] } });
  });
  await page.goto(person.path);
  await expect(page.getByTestId("writer-bio")).toHaveText("Writes with friends.");
  await expect(page.getByTestId("writer-links")).toContainText("Site");
});
