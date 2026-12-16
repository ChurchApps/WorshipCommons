import { APIRequestContext } from "@playwright/test";

export const CORE_API = process.env.CORE_API || "http://localhost:8084";
export const WC_API = CORE_API + "/commons";
export const CONTENT = CORE_API + "/content/commons";

/** A row of GET /songs, with the fields specs filter on. */
export interface SongRow { id: string; title: string; language?: string; license?: string; parentSongId?: string; hasMidi?: boolean; hasCover?: boolean; fileUrls?: Record<string, string>; publishedAt?: string; createdAt?: string }
/** A row of the admin queue or /submissions/mine. */
export interface SubmissionRow { id: string; assetId?: string; assetName?: string }
/** A file on an admin submission detail. */
export interface SubmissionFileRow { name: string; sizeBytes?: number }

interface LoginChurch { jwt?: string; apis?: { permissions?: { contentType: string; action: string }[] }[] }

const auth = (jwt: string) => ({ Authorization: `Bearer ${jwt}` });

async function ok(resp: import("@playwright/test").APIResponse, what: string) {
  if (!resp.ok()) throw new Error(`${what} failed: ${resp.status()} ${await resp.text()}`);
  return await resp.json();
}

export async function songIdByTitle(request: APIRequestContext, title: string): Promise<string> {
  const list = await (await request.get(`${WC_API}/songs`)).json();
  const song = list.find((s: { title: string }) => s.title === title);
  if (!song) throw new Error(`Seed song not found: ${title}`);
  return song.id;
}

/** An English seed song with melody + art but no sheet PDF — the harvest keeps adding PDFs to the famous hymns, so specs pick one instead of naming it. */
export async function songWithoutSheetPdf(request: APIRequestContext): Promise<{ id: string; title: string; slug: string }> {
  const list: SongRow[] = await ok(await request.get(`${WC_API}/songs`), "song catalog");
  const candidates = list.filter((song) => song.language === "English" && song.hasMidi && song.hasCover);
  const preferred = candidates.find((song) => song.title === "Rock of Ages");
  for (const song of preferred ? [preferred, ...candidates.filter((candidate) => candidate !== preferred)] : candidates) {
    const detail = await ok(await request.get(`${WC_API}/songs/${song.id}`), `song ${song.id}`);
    if (detail.fileUrls.midi && !detail.fileUrls.sheetPdf) {
      const slug = song.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
      return { id: song.id, title: song.title, slug };
    }
  }
  throw new Error("No seed song without a sheet PDF");
}

export async function userJwt(request: APIRequestContext): Promise<string> {
  const resp = await request.post(`${CORE_API}/membership/users/login`, { data: { email: "demo@b1.church", password: "password" } });
  const body = await resp.json();
  return body.user.jwt;
}

// moderation moved to B1Admin: specs drive it through the API with the church jwt that carries Server/Admin
export async function adminJwt(request: APIRequestContext): Promise<string> {
  const resp = await request.post(`${CORE_API}/membership/users/login`, { data: { email: "demo@b1.church", password: "password", appName: "WorshipCommons" } });
  const body = await resp.json();
  const church = (body.userChurches || []).find((uc: LoginChurch) => uc.jwt && (uc.apis || []).some(api => (api.permissions || []).some(p => p.contentType === "Server" && p.action === "Admin")));
  if (!church) throw new Error("demo@b1.church has no Server/Admin claim");
  return church.jwt;
}

export async function approveSubmission(request: APIRequestContext, id: string) {
  const jwt = await adminJwt(request);
  return await ok(await request.post(`${WC_API}/admin/submissions/${id}/approve`, { headers: auth(jwt), data: {} }), `approve ${id}`);
}

export async function rejectSubmission(request: APIRequestContext, id: string) {
  const jwt = await adminJwt(request);
  return await ok(await request.post(`${WC_API}/admin/submissions/${id}/reject`, { headers: auth(jwt), data: { reason: "other", note: "spec" } }), `reject ${id}`);
}

/** Admin detail — carries the signed pending-file urls and the token-bearing product preview url. */
export async function submissionDetail(request: APIRequestContext, id: string) {
  const jwt = await adminJwt(request);
  return await ok(await request.get(`${WC_API}/admin/submissions/${id}`, { headers: auth(jwt) }), `submission ${id}`);
}

/** The pending submission for an asset id or asset name, from the admin queue. */
export async function pendingSubmissionFor(request: APIRequestContext, assetIdOrName: string) {
  const jwt = await adminJwt(request);
  const rows = await ok(await request.get(`${WC_API}/admin/submissions`, { headers: auth(jwt) }), "admin queue");
  const row = rows.find((r: SubmissionRow) => r.assetId === assetIdOrName || r.assetName === assetIdOrName);
  if (!row) throw new Error(`No pending submission for ${assetIdOrName}`);
  return row;
}

export async function mySubmissions(request: APIRequestContext) {
  const jwt = await userJwt(request);
  return await ok(await request.get(`${WC_API}/submissions/mine`, { headers: auth(jwt) }), "submissions/mine");
}

export async function mySubmissionFor(request: APIRequestContext, assetName: string) {
  const rows = await mySubmissions(request);
  const row = rows.find((r: SubmissionRow) => r.assetName === assetName);
  if (!row) throw new Error(`Not in /submissions/mine: ${assetName}`);
  return row;
}

export async function createPendingSong(request: APIRequestContext, jwt: string, title: string, detail: Record<string, unknown> = {}) {
  const draft = await ok(await request.post(`${WC_API}/submissions`, {
    headers: auth(jwt),
    data: { assetType: "song", payload: { name: title, language: "English", license: "WC", detail: { writer: "Spec Writer", songKey: "C", chordPro: "Verse 1\n[C]A line for the spec", videoUrl: "https://www.youtube.com/watch?v=spec", certified: true, ...detail } } }
  }), "create draft");
  await ok(await request.post(`${WC_API}/submissions/${draft.submissionId}/submit`, { headers: auth(jwt), data: {} }), "submit draft");
  return draft as { submissionId: string; assetId: string };
}

export async function createReport(request: APIRequestContext, contentText: string) {
  const resp = await request.post(`${WC_API}/reports`, { data: { contentText, reason: "copyright", reporterRole: "The copyright owner (writer or publisher)", details: "Spec-created report", name: "Spec Tester", email: "spec@example.com", signature: "Spec Tester" } });
  return await resp.json();
}
