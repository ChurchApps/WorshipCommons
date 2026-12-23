import { test, expect } from "@playwright/test";

test("a visitor can reach a song from the footer's A–Z index", async ({ page }) => {
  await page.goto("/songs/a-z");
  await expect(page.getByRole("heading", { level: 1, name: "Songs A–Z" })).toBeVisible();
  await page.getByTestId("browse-letters").getByRole("link", { name: "A", exact: true }).click();
  await expect(page).toHaveURL(/\/songs\/a-z\/a$/);
  await page.getByTestId("browse-songs").getByRole("link", { name: "Amazing Grace", exact: true }).click();
  await expect(page.locator(".song-title")).toHaveText("Amazing Grace");
});
