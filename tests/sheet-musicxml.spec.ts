import { test, expect } from "@playwright/test";
import { checkGrant } from "./helpers/attest";
import path from "path";
import { fileURLToPath } from "url";
import { approveSubmission, pendingSubmissionFor, songIdByTitle, submissionDetail, SubmissionFileRow } from "./helpers/api";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SONG_TITLE = "MusicXML Spec Song";

test.describe.serial("MusicXML dropped on Sheet music", () => {
  test("is sent as the song's score, and teaches the melody by itself", async ({ page, request }) => {
    await page.goto("/upload");
    await page.fill("#title", SONG_TITLE);
    await page.fill("#writers", "Playwright Composer");
    await page.fill("#year", "2026");
    await page.selectOption("#key", "G");
    await page.fill("#lyrics", "Verse 1\nA[G]mazing grace, how sweet the sound");
    await page.getByTestId("file-sheet").setInputFiles(path.join(__dirname, "fixtures", "tiny.musicxml"));
    await expect(page.locator(".dropzone", { hasText: "Attached ✓" })).toBeVisible();
    await checkGrant(page);
    // no video link: the score alone is a way to learn the tune
    await page.getByTestId("video-url").fill("");
    await page.getByRole("button", { name: "Add it to the commons" }).click();
    await expect(page.getByTestId("upload-thanks")).toBeVisible();

    const pending = await pendingSubmissionFor(request, SONG_TITLE);
    const { files } = await submissionDetail(request, pending.id);
    expect(files.map((f: SubmissionFileRow) => f.name)).toEqual(["score.musicxml"]);
    await approveSubmission(request, pending.id);
  });

  test("is never shown in the PDF viewer", async ({ page, request }) => {
    await page.goto(`/songs/${await songIdByTitle(request, SONG_TITLE)}`);
    await expect(page.getByRole("heading", { name: SONG_TITLE })).toBeVisible();
    await expect(page.getByTestId("sheet-pdf-card")).toHaveCount(0);
  });
});
