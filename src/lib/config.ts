// Values come from .env (see .env.example). Leave the Supabase ones empty to run the demo.
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
// Public address where the web build is hosted; links and QR codes point here.
export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://example.com').replace(/\/$/, '');
// Public half of the VAPID key pair for browser alerts (the private half stays in Supabase secrets).
export const VAPID_PUBLIC_KEY = process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY ?? '';
export const SENTRY_DSN = process.env.EXPO_PUBLIC_SENTRY_DSN ?? '';
export const IS_LIVE = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const e = encodeURIComponent;
/** A place's page, listing its queues. */
export const placeLink = (slug: string) => `${WEB_URL}/p/${e(slug)}`;
/** The live view of one queue, optionally for one token. */
export const queueLink = (slug: string, code: string, token?: number) =>
  `${WEB_URL}/q/${e(slug)}/${e(code)}${token ? `?t=${token}` : ''}`;
/** The self-join form. This is what posters encode. */
export const joinLink = (slug: string, code: string) => `${WEB_URL}/j/${e(slug)}/${e(code)}`;

export type ParsedLink =
  | { kind: 'place'; slug: string }
  | { kind: 'queue'; slug: string; code: string; token?: number }
  | { kind: 'join'; slug: string; code: string };

/** Reads a scanned QR code or pasted link. Only paths are read, so links from any host work in demo mode. */
export function parseLink(text: string): ParsedLink | null {
  const t = text.trim();
  let m = t.match(/\/j\/([a-z0-9-]{3,40})\/([a-z0-9-]{1,30})(?:[/?#]|$)/i);
  if (m) return { kind: 'join', slug: m[1].toLowerCase(), code: m[2].toLowerCase() };
  m = t.match(/\/q\/([a-z0-9-]{3,40})(?:\/([a-z0-9-]{1,30}))?\/?(?:\?t=(\d{1,4}))?/i);
  if (m) return { kind: 'queue', slug: m[1].toLowerCase(), code: (m[2] ?? 'main').toLowerCase(), token: m[3] ? Number(m[3]) : undefined };
  m = t.match(/\/p\/([a-z0-9-]{3,40})(?:[/?#]|$)/i);
  if (m) return { kind: 'place', slug: m[1].toLowerCase() };
  // A bare place code typed by hand
  if (/^[a-z0-9-]{3,40}$/i.test(t)) return { kind: 'place', slug: t.toLowerCase() };
  return null;
}
