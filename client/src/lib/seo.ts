import { useEffect } from 'react';

/** The public address of the site, read once from the canonical link in index.html. The server fills that in from SITE_URL. */
const SITE_ORIGIN = (() => {
  const href = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
  try {
    return href ? new URL(href).origin : window.location.origin;
  } catch {
    return window.location.origin;
  }
})();

export const DEFAULT_TITLE = 'AgriLink | Direct farm produce marketplace in Kenya';
export const DEFAULT_DESCRIPTION =
  'Buy and sell farm produce directly in Uasin Gishu, Nandi and nearby counties. See real prices, make offers, pay with M-Pesa Buy Goods and use USSD on any phone.';

export interface PageMeta {
  title: string;
  description?: string;
  /** Path of the canonical address, for example "/market". Defaults to the current path. */
  path?: string;
  /** Keep the page out of search results. Use for anything private, thin or temporary. */
  noindex?: boolean;
}

function setTag(selector: string, create: () => HTMLElement, attribute: string, value: string) {
  let el = document.head.querySelector<HTMLElement>(selector);
  if (!el) {
    el = create();
    document.head.appendChild(el);
  }
  el.setAttribute(attribute, value);
}

const meta = (key: 'name' | 'property', name: string) => () => {
  const el = document.createElement('meta');
  el.setAttribute(key, name);
  return el;
};

/** Sets the title, description, canonical address, robots rule and share tags for the current page. */
export function usePageMeta({ title, description = DEFAULT_DESCRIPTION, path, noindex = false }: PageMeta): void {
  useEffect(() => {
    const canonical = `${SITE_ORIGIN}${path ?? window.location.pathname}`;
    document.title = title;
    setTag('meta[name="description"]', meta('name', 'description'), 'content', description);
    setTag('meta[name="robots"]', meta('name', 'robots'), 'content', noindex ? 'noindex, nofollow' : 'index, follow');
    setTag('link[rel="canonical"]', () => Object.assign(document.createElement('link'), { rel: 'canonical' }), 'href', canonical);
    setTag('meta[property="og:title"]', meta('property', 'og:title'), 'content', title);
    setTag('meta[property="og:description"]', meta('property', 'og:description'), 'content', description);
    setTag('meta[property="og:url"]', meta('property', 'og:url'), 'content', canonical);
    setTag('meta[name="twitter:title"]', meta('name', 'twitter:title'), 'content', title);
    setTag('meta[name="twitter:description"]', meta('name', 'twitter:description'), 'content', description);
  }, [title, description, path, noindex]);
}
