import { test, expect, type Page } from "@playwright/test";

// A failed request must never read as "you have nothing here". Every API answer is mocked.
async function signIn(page: Page) {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return; // once: an expired sign-in must stay expired
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("wcJwt", "test-token");
    localStorage.setItem("wcUser", JSON.stringify({ id: "user0000001", email: "writer@example.com", firstName: "Ada", lastName: "Vance" }));
  });
}

test("the writer profile says it did not load, and tries again", async ({ page }) => {
  await signIn(page);
  let up = false;
  await page.route(/\/authors\/mine$/, r => up ? r.fulfill({ json: { id: "auth0000001", name: "Ada Vance", bio: "Hello" } }) : r.fulfill({ status: 500, json: {} }));
  await page.goto("/profile");
  await expect(page.getByTestId("load-error")).toBeVisible();
  await expect(page.getByTestId("no-writer-page")).toHaveCount(0);
  up = true;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("load-error")).toHaveCount(0);
  await expect(page.locator("textarea")).toHaveValue("Hello");
});

test("my songs says it did not load instead of nothing here yet", async ({ page }) => {
  await signIn(page);
  await page.route(/\/(submissions|assets)\/mine$/, r => r.fulfill({ status: 500, json: {} }));
  await page.goto("/my-songs");
  await expect(page.getByTestId("load-error")).toBeVisible();
  await expect(page.getByTestId("no-submissions")).toHaveCount(0);
});

test("an expired sign-in goes to the login page and back", async ({ page }) => {
  await signIn(page);
  await page.route(/\/(submissions|assets)\/mine$/, r => r.fulfill({ status: 401, json: {} }));
  await page.goto("/my-songs");
  await expect(page).toHaveURL(/\/login\?next=%2Fmy-songs/);
});

test("new songs says the library did not load", async ({ page }) => {
  await page.route(/\/commons\/songs(\?|$)/, r => r.fulfill({ status: 500, json: {} }));
  await page.goto("/new");
  await expect(page.getByTestId("load-error")).toBeVisible();
  await expect(page.getByTestId("new-empty")).toHaveCount(0);
});
