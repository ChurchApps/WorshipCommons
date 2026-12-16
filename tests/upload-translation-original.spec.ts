import { test, expect } from "@playwright/test";
import { adminJwt, CORE_API, WC_API } from "./helpers/api";

const BALLAD = "The Ballad of the Cross";
const OTHER = "Come Fill My Heart";

test("the uploader can pick their song as a translation original when the license blocks everyone else", async ({ page, request }) => {
  const list = await (await request.get(`${WC_API}/songs`)).json();
  const ballad = list.find((s: { title: string }) => s.title === BALLAD);
  const other = list.find((s: { title: string }) => s.title === OTHER);
  expect(ballad?.id, BALLAD).toBeTruthy();
  expect(other?.id, OTHER).toBeTruthy();

  const login = await (await request.post(`${CORE_API}/membership/users/login`, { data: { email: "demo@b1.church", password: "password", appName: "WorshipCommons" } })).json();
  const headers = { Authorization: `Bearer ${await adminJwt(request)}` };
  const assetResponse = await request.get(`${WC_API}/admin/assets?q=${ballad.id}`, { headers });
  expect(assetResponse.ok()).toBeTruthy();
  const asset = (await assetResponse.json()).find((row: { id: string }) => row.id === ballad.id);
  expect(asset).toBeDefined();
  const previousPublishers = asset.publishers.map((publisher: { id: string }) => publisher.id);
  const publishersUrl = `${WC_API}/admin/assets/${ballad.id}/publishers`;
  const setPublishers = (userIds: string[]) => request.post(publishersUrl, { headers, data: { userIds } });

  try {
    expect((await setPublishers([login.user.id, ...previousPublishers.filter((id: string) => id !== login.user.id)])).ok()).toBeTruthy();

    await page.goto("/upload");
    await page.getByTestId("submission-type").locator('input[value="translation"]').check();
    const picker = page.getByTestId("parent-song");

    await page.getByTestId("parent-search").fill("Ballad of the Cross");
    const mine = picker.locator(`option[value="${ballad.id}"]`);
    await expect(mine).toHaveCount(1);
    await expect(mine).toBeEnabled();

    await page.getByTestId("parent-search").fill("Come Fill My Heart");
    const closed = picker.locator(`option[value="${other.id}"]`);
    await expect(closed).toHaveCount(1);
    await expect(closed).toBeDisabled();
    await expect(closed).toContainText("need the writer");

    await page.getByTestId("submission-type").locator('input[value="arrangement"]').check();
    await page.getByTestId("parent-search").fill("Ballad of the Cross");
    const arranged = picker.locator(`option[value="${ballad.id}"]`);
    await expect(arranged).toHaveCount(1);
    await expect(arranged).toBeDisabled();
  } finally {
    expect((await setPublishers(previousPublishers)).ok()).toBeTruthy();
  }
});
