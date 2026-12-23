import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { coverOf, loadSongs, Song, songRecency, songPath } from "../songs";
import { usePageMeta } from "../seo";
import { LoadError } from "../components/LoadError";
import { useI18n } from "../i18n";
import { licenseOf } from "../licenses";
import { coverSvg } from "../cover.mjs";

// Only songs carrying a real publish/create date belong on a changelog — songRecency
// falls back to the copyright year, which would file 1763 hymns under January 1970.
export const published = (s: Song) => !Number.isNaN(Date.parse(s.publishedAt || s.createdAt || ""));

// a changelog, not a second library — /songs is the browsable, filterable, paged view
const LIMIT = 100;

type Month = { label: string; songs: Song[] };

function byMonth(songs: Song[], lang: string): Month[] {
  const months: Month[] = [];
  for (const song of songs) {
    const label = new Date(songRecency(song)).toLocaleDateString(lang, { month: "long", year: "numeric" });
    if (months[months.length - 1]?.label !== label) months.push({ label, songs: [] });
    months[months.length - 1].songs.push(song);
  }
  return months;
}

export const New: React.FC = () => {
  const { t, lang } = useI18n();
  usePageMeta(t("New songs — WorshipCommons"), t("Every song added to the commons, newest first."));
  const [songs, setSongs] = useState<Song[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => { setFailed(false); loadSongs().then(all => setSongs(all.filter(published).sort((a, b) => songRecency(b) - songRecency(a)).slice(0, LIMIT))).catch(() => setFailed(true)); };
  useEffect(load, []);

  return (
    <main className="wrap-narrow">
      <div className="page-head">
        <span className="eyebrow">{t("Recently added")}</span>
        <h1>{t("New songs")}</h1>
        <p className="lede">{t("Every song added to the commons, newest first.")} <Link to="/listen">{t("Listen to them shuffled →")}</Link></p>
      </div>

      {failed && <LoadError message={t("The song library didn't load.")} onRetry={load} />}
      {!songs && !failed && <p>{t("Loading…")}</p>}
      {songs?.length === 0 && <p data-testid="new-empty">{t("No songs found")}</p>}

      <div data-testid="new-songs">
        {songs && byMonth(songs, lang).map(month => (
          <section key={month.label}>
            <h2 data-testid="new-month" style={{ margin: "32px 0 12px", fontSize: "0.9375rem", textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" }}>{month.label}</h2>
            <ul style={{ listStyle: "none" }}>
              {month.songs.map(s => (
                <li key={s.id} className="card" style={{ padding: 20, marginBottom: 12, display: "flex", gap: 16, alignItems: "center" }} data-testid="new-song">
                  {coverOf(s, "thumb")
                    ? <img src={coverOf(s, "thumb")!.src} alt="" loading="lazy" width={64} height={64} style={{ borderRadius: 8, objectFit: "cover", flexShrink: 0 }} />
                    : <span aria-hidden="true" style={{ width: 64, height: 64, borderRadius: 8, overflow: "hidden", flexShrink: 0, display: "block" }} dangerouslySetInnerHTML={{ __html: coverSvg(s, 64, 64) }} />}
                  <div>
                    <h3 style={{ marginBottom: 4 }}><Link to={songPath(s)}>{s.title}</Link></h3>
                    <p className="hint">
                      {s.writer}
                      {" · "}{t(licenseOf(s).label)}
                      {" · "}{s.language}
                      {" · "}{new Date(songRecency(s)).toLocaleDateString(lang, { year: "numeric", month: "long", day: "numeric" })}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {songs && songs.length >= LIMIT && <p style={{ margin: "24px 0 48px" }}><Link to="/songs">{t("Browse all songs")}</Link></p>}
    </main>
  );
};
