import { test, expect } from "@playwright/test";
import { checkGrant } from "./helpers/attest";
import path from "path";
import { fileURLToPath } from "url";
import { approveSubmission, pendingSubmissionFor, songIdByTitle, songWithoutSheetPdf } from "./helpers/api";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SONG_TITLE = "Sheet PDF Spec Song";

test.describe.serial("sheet pdf viewer", () => {
  test("a writer uploads a song with a sheet PDF and a reviewer approves it", async ({ page, request }) => {
    await page.goto("/upload");
    await page.fill("#title", SONG_TITLE);
    await page.fill("#writers", "Playwright Composer");
    await page.fill("#year", "2026");
    await page.selectOption("#key", "C");
    await page.fill("#lyrics", "Verse 1\n[C]Sing a new song [F]to the [C]Lord");
    await page.getByTestId("file-sheet").setInputFiles(path.join(__dirname, "fixtures", "tiny.pdf"));
    await expect(page.locator(".dropzone", { hasText: "Attached ✓" })).toBeVisible();
    await checkGrant(page);
    await page.getByRole("button", { name: "Add it to the commons" }).click();
    await expect(page.getByTestId("upload-thanks")).toBeVisible();

    const pending = await pendingSubmissionFor(request, SONG_TITLE);
    await approveSubmission(request, pending.id);
  });

  test("the song page shows the PDF inline and still offers the download", async ({ page, request }) => {
    await page.goto(`/songs/${await songIdByTitle(request, SONG_TITLE)}`);
    await page.getByTestId("tab-sheet").click();
    const card = page.getByTestId("sheet-pdf-card");
    await expect(card).toBeVisible();
    const src = await page.getByTestId("sheet-pdf-embed").getAttribute("src");
    expect(src).toMatch(/sheetPdf\.pdf#/);
    // the embed points at a real PDF served from the content store
    const pdf = await page.request.get(src!.split("#")[0]);
    expect(pdf.ok()).toBeTruthy();
    expect(pdf.headers()["content-type"]).toContain("pdf");
    await expect(card.getByRole("link", { name: "Download PDF" })).toHaveAttribute("download", "");
  });

  test("songs without a sheet PDF get no viewer", async ({ page, request }) => {
    const plain = await songWithoutSheetPdf(request);
    await page.goto(`/songs/${plain.id}`);
    await expect(page.getByRole("heading", { name: plain.title })).toBeVisible();
    await page.getByTestId("tab-sheet").click();
    await expect(page.getByTestId("sheet-pdf-card")).toHaveCount(0);
  });
});
