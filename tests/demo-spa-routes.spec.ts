import { test, expect } from "@playwright/test";

// Vite always serves index.html, so this spec proves the React routes exist.
// Production 200s for the same paths come from tools/prerender.mjs writing
// build/<route>/index.html (and CloudFront 403/404 → /index.html as fallback).

const ROUTES: { path: string; heading: string }[] = [
  { path: "/mission/", heading: "Worship music does not belong on an invoice." },
  { path: "/mission", heading: "Worship music does not belong on an invoice." },
  { path: "/license/", heading: "One page. Zero strings." },
  { path: "/terms", heading: "How this site works" },
  { path: "/terms/", heading: "How this site works" },
  { path: "/new", heading: "New songs" },
  { path: "/new/", heading: "New songs" },
  { path: "/upload", heading: "Give the church something to sing" },
  { path: "/call-for-songs", heading: "Write a song the church can actually sing" },
  { path: "/call-for-songs/", heading: "Write a song the church can actually sing" },
  { path: "/songs", heading: "Find what your church will sing" },
  { path: "/songs/", heading: "Find what your church will sing" }
];

for (const { path, heading } of ROUTES) {
  test(`public SPA route renders ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(heading);
    await expect(page.getByText("Page not found.")).toHaveCount(0);
  });
}

test("the mission and license links navigate through the SPA", async ({ page }) => {
  await page.goto("/");
  await page.locator(".nav").getByRole("link", { name: "Our Mission" }).click();
  await expect(page).toHaveURL(/\/mission\/?$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Worship music does not belong on an invoice.");
  await page.getByTestId("mission-license").click();
  await expect(page).toHaveURL(/\/license\/?$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("One page. Zero strings.");
});
