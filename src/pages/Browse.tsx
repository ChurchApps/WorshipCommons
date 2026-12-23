import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { loadSongs, Song, songPath } from "../songs";
import { usePageMeta } from "../seo";
import { useI18n } from "../i18n";
import { BROWSE_PATH, browseIndex } from "../browse.mjs";

/** /songs/a-z, /songs/a-z/:letter and /songs/language/:slug. tools/prerender.mjs writes the same lists for crawlers. */
export const Browse: React.FC = () => {
  const { t } = useI18n();
  const path = useLocation().pathname.replace(/\/+$/, "");
  const [songs, setSongs] = useState<Song[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => { setFailed(false); loadSongs().then(setSongs).catch(() => setFailed(true)); };
  useEffect(load, []);

  const index = songs && browseIndex(songs);
  const isHub = path === BROWSE_PATH;
  const page = index && [...index.letters, ...index.languages].find(p => p.path === path);
  const heading = !page ? t("Songs A–Z") : page.kind === "letter" ? t("Songs starting with {letter}", { letter: page.name === "#" ? "0–9" : page.name }) : t("Songs in {language}", { language: t(page.name) });
  usePageMeta(`${heading} | WorshipCommons`);

  const list = (rows: Song[], withLanguage = false) => (
    <ul style={{ listStyle: "none" }} data-testid="browse-songs">
      {rows.map(s => <li key={s.id} style={{ marginBottom: 8 }}><Link to={songPath(s)}>{s.title}</Link> <span className="hint">{s.writer}{withLanguage ? ` · ${t(s.language)}` : ""}</span></li>)}
    </ul>
  );

  return (
    <main className="wrap-narrow" data-testid="browse">
      <div className="page-head">
        <span className="eyebrow"><Link to="/songs">{t("Song library")}</Link></span>
        <h1>{heading}</h1>
      </div>
      {failed && <p data-testid="load-error">{t("The song library didn't load.")} <button type="button" className="text-retry" onClick={load}>{t("Try again")}</button></p>}
      {!songs && !failed && <p>{t("Loading…")}</p>}
      {index && !page && !isHub && <p>{t("No songs found")}</p>}
      {index && (
        <>
          <nav aria-label={t("Songs A–Z")} data-testid="browse-letters" style={{ display: "flex", flexWrap: "wrap", gap: 12, margin: "16px 0" }}>
            {index.letters.map(p => <Link key={p.path} to={p.path} aria-current={p === page ? "page" : undefined}>{p.name === "#" ? "0–9" : p.name}</Link>)}
          </nav>
          <nav aria-label={t("Songs by language")} data-testid="browse-languages" style={{ display: "flex", flexWrap: "wrap", gap: 12, margin: "0 0 32px" }}>
            {index.languages.map(p => <Link key={p.path} to={p.path} aria-current={p === page ? "page" : undefined}>{t(p.name)} ({p.songs.length})</Link>)}
          </nav>
          {page && list(page.songs)}
          {isHub && index.others.length > 0 && <><h2>{t("Other languages")}</h2>{list(index.others, true)}</>}
        </>
      )}
    </main>
  );
};
