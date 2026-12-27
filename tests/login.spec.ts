import { test, expect } from "@playwright/test";
import { CORE_API } from "./helpers/api";

test.describe("auth", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("bad password shows an error", async ({ page }) => {
    await page.goto("/login");
    await page.fill("#email", "demo@b1.church");
    await page.fill("#password", "wrong-password");
    await page.click('button[type="submit"]');
    await expect(page.getByTestId("login-error")).toBeVisible();
  });

  test("upload requires sign-in and login flows back to it", async ({ page }) => {
    await page.goto("/upload");
    await expect(page).toHaveURL(/\/login\?next=%2Fupload/);
    await expect(page.getByRole("heading", { name: "Join the commons" })).toBeVisible();

    await page.getByTestId("signin-link").click();
    await page.fill("#email", "demo@b1.church");
    await page.fill("#password", "password");
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/upload$/);
    await expect(page.getByRole("heading", { name: "Give the church something to sing" })).toBeVisible();
    await expect(page.getByTestId("nav-account")).toContainText("Demo");
    await page.getByTestId("nav-account").click();
    await expect(page.getByTestId("sign-out")).toBeVisible();
  });

  // Sign-in is stubbed, so these need no seeded data and never reach the outside network.
  const redirects = [
    { next: "/\t/evil.test/x", lands: "/" },
    { next: "//evil.test/x", lands: "/" },
    { next: "https://evil.test/x", lands: "/" },
    { next: "/.//evil.test/x", lands: "/evil.test/x" },
    { next: "/upload?a=1", lands: "/upload?a=1" }
  ];
  for (const { next, lands } of redirects) {
    test(`sign-in with next=${JSON.stringify(next)} lands on ${lands} of this site`, async ({ page, baseURL }) => {
      const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
      await page.route("**/membership/users/login", route => route.request().method() === "OPTIONS"
        ? route.fulfill({ status: 204, headers: cors })
        : route.fulfill({ headers: cors, json: { user: { jwt: "test-jwt", id: "test-user", email: "demo@b1.church", firstName: "Demo", lastName: "User" } } }));
      await page.route(/^https?:\/\/evil\.test\//, route => route.fulfill({ contentType: "text/html", body: "off site" }));

      await page.goto(`/login?next=${encodeURIComponent(next)}`);
      if (next.startsWith("/upload")) await page.getByTestId("signin-link").click();
      await page.fill("#email", "demo@b1.church");
      await page.fill("#password", "password");
      await page.click('button[type="submit"]');
      await expect.poll(() => page.url()).toBe(new URL(baseURL!).origin + lands);
    });
  }

  test("admin routes reject anonymous API calls", async ({ request }) => {
    const resp = await request.get(`${CORE_API}/commons/admin/submissions`);
    expect(resp.status()).toBe(401);
  });
});
