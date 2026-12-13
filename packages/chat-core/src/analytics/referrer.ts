/**
 * Where a site visit came from (first touch): the referring site, the UTM tags and the first page, read on the
 * visit's first page and kept for that visit only (in memory or the tab's session storage, never a cookie). The
 * site sends it with `download_clicked`, `checkout_started` and `signed_in`, and checkout passes it to the payment
 * provider beside the account id.
 */
import { cleanValue } from './catalog';

export interface FirstTouch {
  ref_domain?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  landing_path?: string;
}

/** the visit's source from its first page's URL and `document.referrer`; a referrer on our own site counts as none */
export function firstTouch(pageUrl: string, referrer: string | undefined, ownHosts: readonly string[] = ['appu.bot', 'appubot.com']): FirstTouch {
  const out: FirstTouch = {};
  let url: URL;
  try { url = new URL(pageUrl); } catch { return out; }
  const path = cleanValue('path', url.pathname);
  if (typeof path === 'string') out.landing_path = path;
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign'] as const) {
    const v = cleanValue('tag', url.searchParams.get(key)?.slice(0, 60) ?? undefined);
    if (typeof v === 'string') out[key] = v;
  }
  if (referrer) {
    try {
      const host = new URL(referrer).hostname.toLowerCase().replace(/^www\./, '');
      const own = ownHosts.some((h) => host === h || host.endsWith(`.${h}`));
      const domain = cleanValue('domain', host);
      if (!own && typeof domain === 'string') out.ref_domain = domain;
    } catch { /* not a URL */ }
  }
  return out;
}

/** first touch as Dodo checkout metadata (string values, prefixed so they sit apart from `account_id`) */
export function firstTouchMetadata(touch: FirstTouch | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!touch) return out;
  for (const [k, v] of Object.entries(touch)) {
    const clean = cleanValue(k === 'ref_domain' ? 'domain' : k === 'landing_path' ? 'path' : 'tag', v);
    if (typeof clean === 'string') out[`ref_${k.replace(/^ref_/, '')}`] = clean;
  }
  return out;
}

/** first touch back from checkout metadata (the backend's side of `firstTouchMetadata`) */
export function firstTouchFromMetadata(meta: Record<string, unknown> | null | undefined): FirstTouch {
  const out: FirstTouch = {};
  if (!meta) return out;
  const pick = (key: string, kind: 'domain' | 'path' | 'tag') => {
    const v = cleanValue(kind, meta[key]);
    return typeof v === 'string' ? v : undefined;
  };
  const d = pick('ref_domain', 'domain'); if (d) out.ref_domain = d;
  const s = pick('ref_utm_source', 'tag'); if (s) out.utm_source = s;
  const m = pick('ref_utm_medium', 'tag'); if (m) out.utm_medium = m;
  const c = pick('ref_utm_campaign', 'tag'); if (c) out.utm_campaign = c;
  const l = pick('ref_landing_path', 'path'); if (l) out.landing_path = l;
  return out;
}
