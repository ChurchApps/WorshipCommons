import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiSong, idOf, loadSong, loadSongs, Song, songFromApi, songPath, themeList, writerPath } from "../songs";
import { wcGet } from "../api";
import { usePageMeta } from "../seo";
import { useI18n } from "../i18n";
import { licenseOf } from "../licenses";
import { SupportWriter, linkLabel, parseWriterLinks, type WriterLink } from "../components/SupportWriter";
import { EmptyState } from "../components/EmptyState";
import { loadPersons } from "../components/CreditLinks";
import { creditParts } from "../credits.mjs";

// /authors/:id lists a writer's songs as ids or as full song rows.
type AuthorSong = string | ApiSong;
interface AuthorRecord { id?: string; name?: string; writer?: string; bio?: string; portraitUrl?: string; links?: unknown; supportLinks?: unknown; songs?: AuthorSong[] }

interface Profile {
  name: string;
  bio?: string;
  portraitUrl?: string;
  links: WriterLink[];
  supportLinks: WriterLink[];
}

const firstLinks = (...lists: unknown[]) => lists.map(parseWriterLinks).find(l => l.length) || [];

const matchesWriter = (song: Song, q: string) => {
  const writer = (song.writer || "").toLowerCase();
  if (writer === q) return true;
  return writer.split(/[,&;]| and /i).map(p => p.trim()).includes(q);
};

function setRobots(content: string) {
  let el = document.querySelector('meta[name="robots"]');
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute("name", "robots");
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

// /writers/<slug>-<id>: id is a person (src/credits.mjs) or, for older links, a credit-string author id.
export const Writer: React.FC = () => {
  const { t } = useI18n();
  const { name = "" } = useParams();
  const query = idOf(decodeURIComponent(name).trim());
  const navigate = useNavigate();
  const [profile, setProfile] = useState<Profile>({ name: query, links: [], supportLinks: [] });
  const [songs, setSongs] = useState<Song[] | null>(null);

  usePageMeta(profile.name ? t("{writer} — WorshipCommons", { writer: profile.name }) : "WorshipCommons");

  useEffect(() => {
    let live = true;
    const q = query.toLowerCase();
    const fromCatalog = (all: Song[]) => all.filter(s => matchesWriter(s, q) || s.authorId === query || s.writerId === query);

    loadSongs().then(async all => {
      const person = (await loadPersons()).find(p => p.id === query);
      if (person) {
        if (!live) return;
        if (`/writers/${name}` !== person.path) navigate(person.path, { replace: true });
        setProfile({ name: person.name, links: [], supportLinks: [] });
        setSongs(person.songs.map(x => x.song));
        // single-song people are noindex in the prerender too; set it after the crawl policy has run
        if (!person.indexable) setRobots("noindex, follow");
        // the profile is found by name, so a writer with only co-written songs has one too. A song this person wrote
        // alone also carries a bio, and its author id finds the profile claimed under another spelling. Either record can be
        // empty, so each field comes from the first one that has it
        const named: AuthorRecord | null = await wcGet(`/authors/by-name?name=${encodeURIComponent(person.name)}`).catch((): null => null);
        const own = person.songs.find(x => x.role === "writer" && creditParts(x.song.writer).filter(c => c.person).length === 1);
        if (own || named?.id) {
          const detail: Song | null = own ? await loadSong(own.song.id).catch((): null => null) : null;
          const solo: AuthorRecord | null = detail?.authorId && detail.authorId !== named?.id ? await wcGet(`/authors/${encodeURIComponent(detail.authorId)}`).catch((): null => null) : null;
          if (!live) return;
          setProfile({
            name: person.name,
            bio: named?.bio || solo?.bio || detail?.writerBio || undefined,
            portraitUrl: named?.portraitUrl || solo?.portraitUrl || detail?.writerPortraitUrl || undefined,
            links: firstLinks(named?.links, solo?.links),
            supportLinks: firstLinks(named?.supportLinks, solo?.supportLinks)
          });
        }
        return;
      }
      try {
        const raw = await wcGet(`/authors/${encodeURIComponent(query)}`);
        if (!live) return;
        const listed: AuthorSong[] = Array.isArray(raw) ? raw : Array.isArray(raw?.songs) ? raw.songs : [];
        // an old credit URL for one person: that person's page replaces it
        const people = raw?.name ? creditParts(raw.name, await loadPersons()).filter(p => p.person) : [];
        if (people.length && new Set(people.map(p => p.person.id)).size === 1) {
          navigate(people[0].person.path, { replace: true });
          return;
        }
        if (raw?.name) setRobots("noindex, follow");
        if (raw?.id && raw?.name && `/writers/${name}` !== writerPath(raw.id, raw.name)) navigate(writerPath(raw.id, raw.name), { replace: true });
        setProfile({
          name: raw?.name || raw?.writer || query,
          bio: raw?.bio || undefined,
          portraitUrl: raw?.portraitUrl || undefined,
          links: parseWriterLinks(raw?.links),
          supportLinks: parseWriterLinks(raw?.supportLinks)
        });
        if (listed.length && typeof listed[0] === "string") {
          const ids = new Set(listed as string[]);
          setSongs(all.filter(s => ids.has(s.id)));
        } else if (listed.length && typeof listed[0] === "object") {
          setSongs((listed as ApiSong[]).map(songFromApi));
        } else {
          setSongs(fromCatalog(all));
        }
      } catch {
        if (live) {
          setProfile({ name: query, links: [], supportLinks: [] });
          setSongs(fromCatalog(all));
        }
      }
    }).catch(() => { if (live) setSongs([]); });

    return () => { live = false; };
  }, [query]);

  return (
    <main className="wrap-narrow">
      <div className="page-head">
        <span className="eyebrow">{t("Writer")}</span>
        <h1>{profile.name || t("Writer")}</h1>
        <p className="lede">{t("Songs in the commons by this writer.")}</p>
      </div>

      {(profile.portraitUrl || profile.bio || profile.links.length > 0 || profile.supportLinks.length > 0) && (
        <div className="card" style={{ padding: 24, marginBottom: 24 }} data-testid="writer-profile">
          <div className="writer-row">
            {profile.portraitUrl && <img className="writer-photo" src={profile.portraitUrl} alt={t("Portrait of {writer}", { writer: profile.name })} loading="lazy" data-testid="writer-portrait" />}
            <div>
              {profile.bio && <p className="writer-bio" data-testid="writer-bio">{profile.bio}</p>}
              {profile.supportLinks.length > 0 && (
                <div style={{ marginTop: 12, maxWidth: 280 }}>
                  <SupportWriter links={profile.supportLinks} writer={profile.name} />
                </div>
              )}
              {profile.links.length > 0 && (
                <p className="hint" style={{ marginTop: 10, marginBottom: 0, display: "flex", gap: 12, flexWrap: "wrap" }} data-testid="writer-links">
                  {profile.links.map(l => (
                    <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer nofollow">{linkLabel(l)}</a>
                  ))}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {!songs && <p>{t("Loading…")}</p>}
      {songs?.length === 0 && (
        <EmptyState testId="writer-empty" message={t("No songs found")} to={`/songs?q=${encodeURIComponent(query)}`} action={t("Search the library")} />
      )}
      <ul data-testid="writer-songs" style={{ listStyle: "none" }}>
        {songs?.map(s => (
          <li key={s.id} className="card" style={{ padding: 24, marginBottom: 16 }} data-testid="writer-song">
            <h3 style={{ marginBottom: 4 }}><Link to={songPath(s)}>{s.title}</Link></h3>
            <p className="hint">{[s.year, s.songKey && `${t("Key")} ${s.songKey}`, themeList(s).slice(0, 3).join(", "), t(licenseOf(s).label)].filter(Boolean).join(" · ")}</p>
          </li>
        ))}
      </ul>
    </main>
  );
};
