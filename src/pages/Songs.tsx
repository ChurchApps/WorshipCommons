import { fold, searchIndex, searchMatches } from "../search";
import { lyricIndex } from "../lyricIndex";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Confidence, coverOf, hasDemoRecording, hasStemsPack, loadSongs, recordingUrlOf, Song, songRecency, THEMES, themeList, songPath } from "../songs";
import { isModernWorship } from "../era";
import { loadTune, TunePlayer } from "../midiPlayer";
import { coverSvg } from "../cover.mjs";
import "../styles/songs.css";
import { usePageMeta } from "../seo";
import { useI18n, SONG_LANG } from "../i18n";
import { FEATURED_LICENSES, licenseById, licenseGroup } from "../licenses";
import { CONFIDENCE_LABEL, normalizeConfidence } from "../components/ConfidenceBadge";
import { guitarReady, rankReason, splitLanguages, START_HERE } from "../catalog";

const PAGE_SIZE = 50;
const tempoBucket = (bpm: number) => bpm <= 72 ? "slow" : bpm <= 100 ? "mid" : "fast";
// facet label, then the chip label
const TEMPOS: Record<string, [string, string]> = { slow: ["Slow · under 73", "Slow"], mid: ["Moderate · 73–100", "Moderate"], fast: ["Upbeat · 100+", "Upbeat"] };
const playableUrl = (s: Song) => recordingUrlOf(s) || s.midiUrl;
const CONFIDENCES = Object.keys(CONFIDENCE_LABEL) as Confidence[];
const songSelectUrl = (q: string) => `https://songselect.ccli.com/search/results?SearchText=${encodeURIComponent(q)}`;

// "Ready to use": one boolean facet each, AND across like the extras
const READY: { id: keyof ReadyFilters; label: string; test: (s: Song) => boolean }[] = [
  { id: "guitar", label: "Works with just a guitar", test: guitarReady },
  { id: "accomp", label: "Has accompaniment", test: s => !!s.hasAccompaniment },
  { id: "chart", label: "Has chart", test: s => !!s.hasChords },
  { id: "score", label: "Has score", test: s => !!s.hasScore },
  { id: "mt", label: "Has stems", test: s => hasStemsPack(s) }
];

interface ReadyFilters { guitar: boolean; accomp: boolean; chart: boolean; score: boolean; mt: boolean; }
interface Filters extends ReadyFilters { q: string; themes: Set<string>; conf: Set<string>; key: string; meter: string; tempo: string; lang: string; lic: string; era: string; audio: boolean; startHere: boolean; }

const XIcon: React.FC = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
);

interface ChevronProps {
  size?: number;
}

const Chevron: React.FC<ChevronProps> = (props) => {
  const size = props.size ?? 14;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
  );
};

interface FacetGroupProps {
  title: string;
  children: React.ReactNode;
}

const FacetGroup: React.FC<FacetGroupProps> = (props) => {
  const [open, setOpen] = useState(true);
  return (
    <div className="facet-group">
      <h3><button className="facet-head" aria-expanded={open} onClick={() => setOpen(!open)}>{props.title}<Chevron /></button></h3>
      {open && props.children}
    </div>
  );
};

export const Songs: React.FC = () => {
  const { t, lang } = useI18n();
  usePageMeta(lang === "en" ? "Worship Song Library | Free Chords and Lyrics | WorshipCommons" : t("Song library — WorshipCommons"), t("Search free worship songs by theme, scripture, key, tempo, or language. Chord charts and lyrics in any key."));
  const [params] = useSearchParams();
  const [songs, setSongs] = useState<Song[]>([]);
  const [catalogStatus, setCatalogStatus] = useState<"loading" | "ready" | "error">("loading");
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [state, setState] = useState<Filters>(() => ({
    q: (params.get("q") || "").trim().toLowerCase(),
    themes: new Set(params.get("theme") ? [params.get("theme")] : []),
    conf: new Set(params.get("confidence") ? [normalizeConfidence(params.get("confidence")) || params.get("confidence")] : []),
    key: "",
    meter: params.get("meter") || "",
    tempo: "",
    lang: params.get("lang") || SONG_LANG[lang],
    lic: licenseGroup(params.get("license") || ""),
    era: params.get("era") || "",
    audio: false,
    guitar: params.get("guitar") === "1",
    accomp: false,
    chart: false,
    score: false,
    mt: false,
    startHere: params.get("start") === "1"
  }));
  const [sort, setSort] = useState(params.get("sort") === "new" ? "new" : params.get("sort") === "saves" ? "saves" : params.get("sort") === "downloads" ? "downloads" : "recommended");
  const [page, setPage] = useState(1);
  // ponytail: sidebar starts open on desktop, closed on phones — one boolean, no resize listener
  const [facetsOpen, setFacetsOpen] = useState(() => window.innerWidth > 900);
  const [allThemes, setAllThemes] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const tuneRef = useRef<TunePlayer | null>(null);
  const wantRef = useRef<string | null>(null);

  const stopAll = () => {
    audioRef.current?.pause();
    tuneRef.current?.stop();
    tuneRef.current = null;
    wantRef.current = null;
  };

  useEffect(() => {
    let live = true;
    loadSongs().then(rows => {
      if (!live) return;
      setSongs(rows);
      setCatalogStatus("ready");
    }).catch(() => { if (live) setCatalogStatus("error"); });
    return () => { live = false; };
  }, [catalogAttempt]);
  const [lyrics, setLyrics] = useState<Map<string, string> | null>(null);
  const [lyricsFailed, setLyricsFailed] = useState(false);
  const query = fold(state.q);
  const needsLyrics = query.length >= 2;
  useEffect(() => {
    if (!needsLyrics || lyrics) return;
    let live = true;
    setLyricsFailed(false);
    const timer = setTimeout(() => {
      lyricIndex().then(rows => { if (live) setLyrics(rows); }).catch(() => { if (live) setLyricsFailed(true); });
    }, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [needsLyrics, lyrics]);
  const index = useMemo(() => searchIndex(songs), [songs]);
  const hits = useMemo(() => searchMatches(index, lyrics, query), [index, lyrics, query]);
  useEffect(() => () => stopAll(), []);

  // "/" jumps to the search box, unless something else already has the keystroke
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== "/" || el?.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(el?.tagName || "")) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const update = (patch: Partial<Filters>) => { setState(s => ({ ...s, ...patch })); setPage(1); };

  const prevLang = useRef(lang);
  useEffect(() => {
    if (prevLang.current === lang) return;
    prevLang.current = lang;
    update({ lang: SONG_LANG[lang] });
  }, [lang]);

  const handleToggleTheme = (t: string, on: boolean) => {
    const themes = new Set(state.themes);
    if (on) themes.add(t); else themes.delete(t);
    update({ themes });
  };

  const handleToggleConf = (c: string, on: boolean) => {
    const conf = new Set(state.conf);
    if (on) conf.add(c); else conf.delete(c);
    update({ conf });
  };

  // "OR within a facet, AND across facets" — skip excludes a facet so its own counts stay live
  const matches = (s: Song, skip?: string) => {
    const th = themeList(s);
    return (skip === "q" || !query || hits.has(s)) &&
      (skip === "themes" || !state.themes.size || th.some(t => state.themes.has(t))) &&
      (skip === "conf" || !state.conf.size || state.conf.has(s.confidence || "")) &&
      (skip === "key" || !state.key || s.songKey === state.key) &&
      (skip === "meter" || !state.meter || s.meter === state.meter) &&
      (skip === "tempo" || !state.tempo || tempoBucket(s.bpm) === state.tempo) &&
      (skip === "lang" || !state.lang || s.language === state.lang) &&
      (skip === "lic" || !state.lic || licenseGroup(s.license) === state.lic) &&
      (skip === "era" || !state.era || (state.era === "modern" && isModernWorship(s))) &&
      (skip === "audio" || !state.audio || hasDemoRecording(s)) &&
      (skip === "startHere" || !state.startHere || START_HERE.has(s.id)) &&
      READY.every(r => skip === r.id || !state[r.id] || r.test(s));
  };

  const facets = useMemo(() => {
    const themeCounts: Record<string, number> = {};
    const langCounts: Record<string, number> = {};
    const present = new Set<string>();
    songs.forEach(s => {
      langCounts[s.language] = (langCounts[s.language] || 0) + 1;
      if (s.confidence) present.add(s.confidence);
      if (matches(s, "themes")) themeList(s).forEach(t => themeCounts[t] = (themeCounts[t] || 0) + 1);
    });
    const rank = (t: string) => { const i = THEMES.indexOf(t); return i < 0 ? THEMES.length : i; };
    const themes = Object.entries(themeCounts)
      .sort((a, b) => rank(a[0]) - rank(b[0]) || b[1] - a[1])
      .map(([t]) => t);
    state.themes.forEach(th => { if (!themes.includes(th)) themes.unshift(th); });
    return {
      themes,
      // only the values the catalog carries, in confidence order
      confs: CONFIDENCES.filter(c => present.has(c)),
      keys: [...new Set(songs.map(s => s.songKey))].sort(),
      meters: [...new Set(songs.filter(s => s.meter).map(s => s.meter as string))].sort(),
      langs: Object.entries(langCounts).sort((a, b) => b[1] - a[1]),
      browse: new Set(splitLanguages(songs).browse)
    };
  }, [songs, state, hits]);

  const count = (skip: string, pred: (s: Song) => boolean) => songs.filter(s => matches(s, skip) && pred(s)).length;

  const list = useMemo(() => {
    const filtered = songs.filter(s => matches(s));
    // the API blends usage with moderation quality into rank; ties keep the API's order
    // demoted songs stay findable but always sort last
    filtered.sort((a, b) => +!!a.demoted - +!!b.demoted ||
      (sort === "recommended" ? (query ? hits.get(a)! - hits.get(b)! : 0) || (b.rank ?? 0) - (a.rank ?? 0) :
        sort === "downloads" ? (b.downloadCount ?? 0) - (a.downloadCount ?? 0) :
          sort === "saves" ? (b.saveCount ?? 0) - (a.saveCount ?? 0) || (b.downloadCount ?? 0) - (a.downloadCount ?? 0) :
            sort === "new" ? songRecency(b) - songRecency(a) :
              a.title.localeCompare(b.title)));
    return filtered;
  }, [songs, state, sort, hits]);

  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const curPage = Math.min(page, pages);
  const start = (curPage - 1) * PAGE_SIZE;
  const slice = list.slice(start, start + PAGE_SIZE);

  // demo recording if there is one, otherwise the midi tune
  const handleTogglePlay = async (s: Song) => {
    const wasPlaying = playingId === s.id;
    stopAll();
    setPlayingId(null);
    if (wasPlaying || !playableUrl(s)) return;
    setPlayingId(s.id);
    wantRef.current = s.id;
    const rec = recordingUrlOf(s);
    if (rec) {
      const audio = new Audio(rec);
      audio.onended = () => setPlayingId(null);
      audio.play();
      audioRef.current = audio;
      return;
    }
    try {
      const p = await loadTune(s.midiUrl!);
      if (wantRef.current !== s.id) { p.stop(); return; }  // clicked elsewhere while loading
      tuneRef.current = p;
      p.onEnd = () => setPlayingId(null);
      p.play();
    } catch {
      if (wantRef.current === s.id) setPlayingId(null);
    }
  };

  const chips: { label: string; undo: () => void }[] = [];
  state.themes.forEach(th => chips.push({ label: th, undo: () => handleToggleTheme(th, false) }));
  state.conf.forEach(c => chips.push({ label: t(CONFIDENCE_LABEL[c as Confidence] || c), undo: () => handleToggleConf(c, false) }));
  if (state.key) chips.push({ label: t("Key of {key}", { key: state.key }), undo: () => update({ key: "" }) });
  if (state.meter) chips.push({ label: t("Meter {meter}", { meter: state.meter }), undo: () => update({ meter: "" }) });
  if (state.tempo) chips.push({ label: t(TEMPOS[state.tempo][1]), undo: () => update({ tempo: "" }) });
  if (state.lang) chips.push({ label: t(state.lang), undo: () => update({ lang: "" }) });
  if (state.lic) chips.push({ label: t(state.lic === "custom" ? "Custom" : licenseById(state.lic).label), undo: () => update({ lic: "" }) });
  if (state.era === "modern") chips.push({ label: t("Modern Worship"), undo: () => update({ era: "" }) });
  if (state.audio) chips.push({ label: t("Has demo"), undo: () => update({ audio: false }) });
  if (state.startHere) chips.push({ label: t("Start here"), undo: () => update({ startHere: false }) });
  READY.forEach(r => { if (state[r.id]) chips.push({ label: t(r.label), undo: () => update({ [r.id]: false } as Partial<Filters>) }); });

  const handleClearAll = () => update({ q: "", themes: new Set(), conf: new Set(), key: "", meter: "", tempo: "", lang: "", lic: "", era: "", audio: false, guitar: false, accomp: false, chart: false, score: false, mt: false, startHere: false });

  const pagerNums = useMemo(() => {
    const nums = [...new Set([1, 2, curPage - 1, curPage, curPage + 1, pages - 1, pages].filter(n => n >= 1 && n <= pages))].sort((a, b) => a - b);
    const out: (number | "gap")[] = [];
    let prev = 0;
    nums.forEach(n => { if (n - prev > 1) out.push("gap"); out.push(n); prev = n; });
    return out;
  }, [curPage, pages]);

  return (
    <main>
      <div className="cat-hero">
        <div className="wrap">
          <h1>{t("Find what your church will sing")}</h1>
          <p className="cat-sub">{t("Find and sing the best songs for your services.")}</p>
          <div className="search-bar" role="search">
            <div className="search-wrap">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" /></svg>
              <input ref={searchRef} type="text" id="q" value={state.q} onChange={e => update({ q: e.target.value })} placeholder={t("Search {count} songs by title, first line, tune, theme, scripture, or writer", { count: (songs.length || "").toLocaleString() })} aria-label={t("Search songs")} />
              <kbd aria-hidden="true">/</kbd>
            </div>
            <div className="search-sort">
              <select id="sort" aria-label={t("Sort by")} value={sort} onChange={e => { setSort(e.target.value); setPage(1); }}>
                <option value="recommended">{t("Recommended")}</option>
                <option value="downloads">{t("Most downloaded")}</option>
                <option value="saves">{t("Most saved")}</option>
                <option value="new">{t("Newest")}</option>
                <option value="az">{t("Title A–Z")}</option>
              </select>
              <Chevron />
            </div>
            <button className="facet-toggle" aria-expanded={facetsOpen} onClick={() => setFacetsOpen(!facetsOpen)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M3 6h18M7 12h10M10 18h4" /></svg>
              {t("Filters")}
            </button>
          </div>
        </div>
      </div>

      <div className="wrap cat-layout">
        <aside className={"facets" + (facetsOpen ? " open" : "")} aria-label={t("Filter songs")}>
          <FacetGroup title={t("Theme")}>
            <ul className="facet-list" data-testid="theme-facet">
              {(allThemes ? facets.themes : [...new Set([...facets.themes.slice(0, 5), ...state.themes])]).map(th => (
                <li key={th}><label><input type="checkbox" checked={state.themes.has(th)} onChange={e => handleToggleTheme(th, e.target.checked)} /> {th} <span className="cnt">{count("themes", s => themeList(s).includes(th)).toLocaleString()}</span></label></li>
              ))}
            </ul>
            {facets.themes.length > 5 && (
              <button className="show-more" aria-expanded={allThemes} onClick={() => setAllThemes(!allThemes)}>
                {allThemes ? t("Show less") : t("Show more")}<Chevron size={13} />
              </button>
            )}
          </FacetGroup>
          {facets.confs.length > 0 && (
            <FacetGroup title={t("Confidence")}>
              {/* what a church gets before it presses play — the same six values the badge wears */}
              <ul className="facet-list" data-testid="confidence-facet">
                {facets.confs.map(c => (
                  <li key={c}><label><input type="checkbox" value={c} checked={state.conf.has(c)} onChange={e => handleToggleConf(c, e.target.checked)} /> {t(CONFIDENCE_LABEL[c])} <span className="cnt">{count("conf", s => s.confidence === c).toLocaleString()}</span></label></li>
                ))}
              </ul>
            </FacetGroup>
          )}
          <FacetGroup title={t("Ready to use")}>
            {/* vocal range is not offered: no package carries range data yet */}
            <ul className="facet-list" data-testid="ready-facet">
              {READY.map(r => (
                <li key={r.id}><label><input type="checkbox" name={r.id} checked={state[r.id]} onChange={e => update({ [r.id]: e.target.checked } as Partial<Filters>)} /> {t(r.label)} <span className="cnt">{count(r.id, r.test).toLocaleString()}</span></label></li>
              ))}
            </ul>
          </FacetGroup>
          <FacetGroup title={t("Key")}>
            <select value={state.key} onChange={e => update({ key: e.target.value })} aria-label={t("Key")}>
              <option value="">{t("Any key")}</option>
              {facets.keys.map(k => <option key={k}>{k}</option>)}
            </select>
          </FacetGroup>
          {facets.meters.length > 0 && (
            <FacetGroup title={t("Meter")}>
              <select value={state.meter} onChange={e => update({ meter: e.target.value })} aria-label={t("Meter")} data-testid="meter-filter">
                <option value="">{t("Any meter")}</option>
                {facets.meters.map(m => <option key={m}>{m}</option>)}
              </select>
            </FacetGroup>
          )}
          <FacetGroup title={t("Tempo")}>
            <ul className="facet-list">
              <li><label><input type="radio" name="tempo" checked={state.tempo === ""} onChange={() => update({ tempo: "" })} /> {t("Any tempo")}</label></li>
              {Object.entries(TEMPOS).map(([id, [label]]) => (
                <li key={id}><label><input type="radio" name="tempo" checked={state.tempo === id} onChange={() => update({ tempo: id })} /> {t(label)} <span className="cnt">{count("tempo", s => tempoBucket(s.bpm) === id).toLocaleString()}</span></label></li>
              ))}
            </ul>
          </FacetGroup>
          <FacetGroup title={t("Language")}>
            {/* a browse language is searchable like any other; the tag says it is not a catalog yet */}
            <select value={state.lang} onChange={e => update({ lang: e.target.value })} aria-label={t("Language")} data-testid="language-facet">
              <option value="">{t("Any language")}</option>
              {facets.langs.map(([l, n]) => <option key={l} value={l} data-browse={facets.browse.has(l) || undefined}>{`${t(l)} (${n.toLocaleString()})${facets.browse.has(l) ? ` · ${t("browse")}` : ""}`}</option>)}
            </select>
          </FacetGroup>
          <FacetGroup title={t("Source")}>
            {/* one value per registry license; a church that streams to a monetized channel can hide NC in one click */}
            <ul className="facet-list" data-testid="license-facet">
              <li><label><input type="radio" name="lic" checked={state.lic === ""} onChange={() => update({ lic: "" })} /> {t("All songs")}</label></li>
              {FEATURED_LICENSES.map(l => (
                <li key={l.id}><label><input type="radio" name="lic" value={l.id} checked={state.lic === l.id} onChange={() => update({ lic: l.id })} /> {t(l.label)}{l.nonCommercial && <span className="nc-hint" title={t("Non-commercial: credit required, nothing sold or monetized")}> ⚠</span>} <span className="cnt">{count("lic", s => licenseGroup(s.license) === l.id).toLocaleString()}</span></label></li>
              ))}
              <li><label><input type="radio" name="lic" value="custom" checked={state.lic === "custom"} onChange={() => update({ lic: "custom" })} /> {t("Custom")} <span className="cnt">{count("lic", s => licenseGroup(s.license) === "custom").toLocaleString()}</span></label></li>
            </ul>
          </FacetGroup>
          <FacetGroup title={t("Extras")}>
            <ul className="facet-list">
              <li><label><input type="checkbox" checked={state.audio} onChange={e => update({ audio: e.target.checked })} /> {t("Has demo recording")}</label></li>
            </ul>
          </FacetGroup>
        </aside>

        <section aria-label={t("Results")}>
          <div className="results-head">
            {/* numbers only — no user content in the interpolated values */}
            <span className="count" id="count" dangerouslySetInnerHTML={{
              __html: catalogStatus === "loading"
                ? t("Loading…")
                : catalogStatus === "error"
                  ? t("The song library didn't load.")
                  : list.length
                    ? t("Showing <b>{from}–{to}</b> of <b>{total}</b> songs", { from: (start + 1).toLocaleString(), to: (start + slice.length).toLocaleString(), total: list.length.toLocaleString() })
                    : t("No songs found")
            }} />
            <span id="active-chips">
              {chips.map(c => (
                <button key={c.label} className="active-chip" onClick={c.undo}>{c.label} <XIcon /></button>
              ))}
            </span>
            {chips.length > 0 && <button className="clear-all" onClick={handleClearAll}>{t("Clear all filters")}</button>}
          </div>

          {needsLyrics && !lyrics && <p role="status">{t(lyricsFailed ? "Lyrics unavailable. Showing catalog matches." : "Searching lyrics…")}</p>}
          {query && state.lang && songs.some(s => s.language !== state.lang && matches(s, "lang")) && (
            <button className="chip" onClick={() => update({ lang: "" })}>{t("Show matches in all languages")}</button>
          )}
          {list.length > 0 && (
            <div className="table" id="table">
              <div className="thead">
                <span></span><span></span><span>{t("Song")}</span><span>{t("Themes")}</span><span className="c">{t("Key")}</span><span className="c">{t("BPM")}</span>
              </div>
              <div>
                {slice.map(s => {
                  const cover = coverOf(s, "thumb");
                  const reasons = rankReason(s).map(r => t(r));
                  return (
                    <div className="t-row" key={s.id} data-license={s.license}>
                      <button className={"play-btn" + (playableUrl(s) ? "" : " mute")} aria-label={playableUrl(s) ? t(playingId === s.id ? "Pause {title}" : "Play {title}", { title: s.title }) : t("No demo yet")} onClick={() => handleTogglePlay(s)}>
                        {playingId === s.id
                          ? <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>
                          : <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>}
                      </button>
                      {cover
                        ? <Link to={songPath(s)} className="t-cover" tabIndex={-1} aria-hidden="true"><img className={cover.portrait ? "" : "art"} src={cover.src} alt="" loading="lazy" /></Link>
                        : <Link to={songPath(s)} className="t-cover" tabIndex={-1} aria-hidden="true" dangerouslySetInnerHTML={{ __html: coverSvg(s, 96, 96) }} />}
                      <div className="t-main">
                        <Link to={songPath(s)}>{s.title}</Link>
                        <span>{s.writer}{s.year ? ` • ${s.year}` : ""}{s.scripture ? ` • ${s.scripture}` : ""}{hasStemsPack(s) ? <> • <b className="mt-flag">stems</b></> : null}</span>
                        <span className="t-stats" data-testid="song-stats">{t("{n} downloads", { n: (s.downloadCount || 0).toLocaleString() })}{(s.saveCount || 0) > 0 ? ` · ${t("{n} saves", { n: (s.saveCount as number).toLocaleString() })}` : ""}</span>
                        {/* why this row leads — hymnal prior and completeness, not star ratings */}
                        {reasons.length > 0 && <span className="t-reason" data-testid="rank-reason">{reasons.join(" · ")}</span>}
                      </div>
                      <span className="t-themes">{themeList(s).slice(0, 3).map(th => <span className="th" key={th}>{th}</span>)}</span>
                      <span className="t-num t-key c">{s.songKey}</span>
                      <span className="t-num t-bpm c">{s.bpm}</span>
                    </div>);
                })}
              </div>
            </div>
          )}
          {catalogStatus === "error" && (
            <div className="empty" data-testid="catalog-error">
              <h3>{t("The song library didn't load.")}</h3>
              <p><button type="button" className="text-retry" data-testid="catalog-retry" onClick={() => setCatalogAttempt(n => n + 1)}>{t("Try again")}</button></p>
            </div>
          )}
          {list.length === 0 && songs.length > 0 && (!needsLyrics || lyrics || lyricsFailed) && (
            <div className="empty">
              <h3>{t("Nothing matches yet")}</h3>
              <p>{t("Loosen a filter — or")} <Link to="/upload">{t("share the song the commons is missing")}</Link>.</p>
              {/* the honest answer when it is not here: the copyrighted catalog lives at CCLI */}
              <p>{t("Looking for a copyrighted song?")} <a href={songSelectUrl(state.q.trim())} target="_blank" rel="noopener noreferrer" data-testid="songselect-link">{t("Search SongSelect →")}</a></p>
            </div>
          )}

          {pages > 1 && (
            <nav className="pager" aria-label={t("Pagination")}>
              <button disabled={curPage === 1} onClick={() => { setPage(curPage - 1); window.scrollTo({ top: 0 }); }}>‹</button>
              {pagerNums.map((n, i) => n === "gap"
                ? <span key={"g" + i} className="gap">…</span>
                : <button key={n} className={n === curPage ? "cur" : ""} onClick={() => { setPage(n); window.scrollTo({ top: 0 }); }}>{n.toLocaleString()}</button>)}
              <button disabled={curPage === pages} onClick={() => { setPage(curPage + 1); window.scrollTo({ top: 0 }); }}>›</button>
            </nav>
          )}
        </section>
      </div>
    </main>
  );
};
