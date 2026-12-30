import { wcGet } from "./api";
import { fold } from "./search";

let pending: Promise<Map<string, string>> | undefined;
export function lyricIndex() {
  if (!pending) {
    pending = wcGet("/songs/lyric-index").then((rows: { id: string; lyrics: string }[]) =>
      new Map(rows.map(r => [r.id, fold(r.lyrics)]))).catch(err => { pending = undefined; throw err; });
  }
  return pending;
}
