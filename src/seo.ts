import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { canonicalPath, indexablePath } from "./crawl.mjs";
import { useI18n } from "./i18n";

// Keep the prerendered copy while React loads song, writer and browse data.
const canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
const original = {
  path: canonicalLink && new URL(canonicalLink.href).pathname,
  title: document.title,
  description: document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content,
  social: document.querySelector<HTMLMetaElement>('meta[property="og:description"]')?.content,
  nodes: [...document.head.querySelectorAll('script[type="application/ld+json"], link[hreflang], meta[property^="og:image"], meta[property="og:type"], meta[name="twitter:image"]')]
};

export function usePageMeta(title: string, description?: string) {
  const { pathname } = useLocation();
  const { lang } = useI18n();
  useEffect(() => {
    const initial = canonicalPath(pathname) === original.path;
    const useOriginal = initial && lang === "en";
    const name = useOriginal ? original.title : title;
    const summary = useOriginal ? original.description : description || (initial ? original.description : undefined);
    const social = useOriginal ? original.social : summary;
    document.title = name;
    upsertProperty("og:title", name);
    upsertMeta("twitter:title", name);
    upsertMeta("description", summary);
    upsertProperty("og:description", social);
    upsertMeta("twitter:description", social);
  }, [pathname, lang, title, description]);
}

function upsertMeta(name: string, content: string | undefined) {
  let el = document.querySelector(`meta[name="${name}"]`);
  if (!content) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute("name", name);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertLink(rel: string, href: string | null) {
  let el = document.querySelector(`link[rel="${rel}"]`);
  if (!href) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", rel);
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

function upsertProperty(property: string, content: string | null) {
  let el = document.querySelector(`meta[property="${property}"]`);
  if (!content) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute("property", property);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

// Google renders JS, and client navigations reuse one document. A song
// canonical left in <head> would otherwise follow the reader onto an
// account page, and an un-prerendered song would keep the homepage canonical
// that ships in the SPA fallback.
export function useCrawlPolicy() {
  const { pathname } = useLocation();
  useEffect(() => {
    // A song's artwork, translation links and structured data belong only to that URL.
    const initial = !original.path || canonicalPath(pathname) === original.path;
    for (const node of original.nodes) {
      if (!initial) node.remove();
      else if (!node.isConnected) document.head.appendChild(node);
    }
    if (!initial) {
      upsertProperty("og:type", "website");
      upsertProperty("og:image", window.location.origin + "/og/site.png");
    } else if (original.path) {
      // Remove defaults inserted during client navigation when returning via Back.
      for (const tag of document.head.querySelectorAll('meta[property="og:type"], meta[property="og:image"]')) {
        if (!original.nodes.includes(tag)) tag.remove();
      }
    }
    const indexable = indexablePath(pathname);
    upsertMeta("robots", indexable ? "index, follow" : "noindex, follow");
    const canonical = indexable ? `${window.location.origin}${canonicalPath(pathname)}` : null;
    upsertLink("canonical", canonical);
    upsertProperty("og:url", canonical);
  }, [pathname]);
}
