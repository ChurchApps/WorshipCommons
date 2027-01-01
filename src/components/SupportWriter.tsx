import React, { useEffect, useRef, useState } from "react";
import { wcGet } from "../api";
import { songPeople } from "../credits.mjs";
import { useI18n } from "../i18n";
import type { Song } from "../songs";

export interface WriterLink { label?: string; url: string; /** whose link it is, when a song credits several writers */ writer?: string }

export const parseWriterLinks = (raw: unknown): WriterLink[] =>
  Array.isArray(raw) ? raw.filter((l: WriterLink) => typeof l?.url === "string" && l.url.trim()) : [];

export const linkLabel = (link: WriterLink) => {
  if (link.label) return link.label;
  try { return new URL(link.url).hostname.replace(/^www\./, ""); } catch { return link.url; }
};

/** Every website and support link of every writer credited on a song, each URL once. */
export async function loadSongWriterLinks(song: Song): Promise<WriterLink[]> {
  const load = (path: string) => wcGet(path).catch((): null => null);
  const names = songPeople(song).filter(p => p.role === "writer").map(p => p.name);
  const authorId = song.authorId || song.writerId;
  // the song's own author row covers only one writer or the whole credit, so it comes last: a named writer's row says whose link it is
  const records = await Promise.all([
    ...names.map(name => load(`/authors/by-name?name=${encodeURIComponent(name)}`)),
    ...(authorId ? [load(`/authors/${encodeURIComponent(authorId)}`)] : [])
  ]);
  const seen = new Set<string>();
  return records.flatMap((raw, i) => [...parseWriterLinks(raw?.links), ...parseWriterLinks(raw?.supportLinks)].map(l => ({ ...l, writer: names[i] })))
    .filter(l => {
      const key = l.url.trim().replace(/\/+$/, "").toLowerCase();
      return !seen.has(key) && !!seen.add(key);
    });
}

const Chevron: React.FC = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
);

interface Props {
  links: WriterLink[];
  writer?: string;
}

export const SupportWriter: React.FC<Props> = (props) => {
  const { t } = useI18n();
  const items = props.links.filter(l => l.url);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (items.length === 0) return null;

  const severalWriters = new Set(items.map(l => l.writer).filter(Boolean)).size > 1;
  const menuLabel = severalWriters ? t("Writers’ websites") : t("Writer’s websites");
  const optionLabel = (l: WriterLink) => {
    const label = linkLabel(l);
    return severalWriters && l.writer && !label.includes(l.writer) ? `${l.writer} · ${label}` : label;
  };

  if (items.length === 1) {
    return (
      <a className="btn btn-ghost btn-block" data-testid="support-writer" href={items[0].url} target="_blank" rel="noopener noreferrer nofollow">
        {t("Writer’s website")}
      </a>
    );
  }

  return (
    <div className="support-picker" ref={box}>
      <button type="button" className="btn btn-ghost btn-block" data-testid="support-writer" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(v => !v)}>
        {menuLabel}
        <Chevron />
      </button>
      {open && (
        <div className="support-menu" role="menu" aria-label={props.writer ? t("Ways to support {writer}", { writer: props.writer }) : menuLabel} data-testid="support-menu">
          {items.map(l => (
            <a key={l.url} role="menuitem" data-testid="support-option" href={l.url} target="_blank" rel="noopener noreferrer nofollow" onClick={() => setOpen(false)}>
              {optionLabel(l)}
            </a>
          ))}
        </div>
      )}
    </div>
  );
};
