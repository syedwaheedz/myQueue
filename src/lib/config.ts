// Values come from .env (see .env.example). Leave the Supabase ones empty to run the demo.
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
// Public address where the web build is hosted; links and QR codes point here.
export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://example.com').replace(/\/$/, '');
// Public half of the VAPID key pair for browser alerts (the private half stays in Supabase secrets).
export const VAPID_PUBLIC_KEY = process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY ?? '';
export const SENTRY_DSN = process.env.EXPO_PUBLIC_SENTRY_DSN ?? '';
// The myQueue WhatsApp Business number (digits with country code) that takes home bookings.
export const WHATSAPP_NUMBER = (process.env.EXPO_PUBLIC_WHATSAPP_NUMBER ?? '').replace(/\D/g, '');
export const IS_LIVE = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const e = encodeURIComponent;
/** A place's page, listing its queues. */
export const placeLink = (slug: string) => `${WEB_URL}/p/${e(slug)}`;
/** The live view of one queue, optionally for one token. */
export const queueLink = (slug: string, code: string, token?: number) =>
  `${WEB_URL}/q/${e(slug)}/${e(code)}${token ? `?t=${token}` : ''}`;
/** The self-join form. This is what posters encode; `day` is today's code when the queue uses the daily QR. */
export const joinLink = (slug: string, code: string, day?: string | null) =>
  `${WEB_URL}/j/${e(slug)}/${e(code)}${day ? `?k=${e(day)}` : ''}`;
/** A place's page with today's code, for a board or sheet that covers several queues. */
export const placeDayLink = (slug: string, day?: string | null) => `${placeLink(slug)}${day ? `?k=${e(day)}` : ''}`;
/** Opens WhatsApp with "BOOK <place>" typed, so the bot knows which place. Empty when no number is set. */
export const whatsappBookLink = (slug: string) =>
  WHATSAPP_NUMBER ? `https://wa.me/${WHATSAPP_NUMBER}?text=${e(`BOOK ${slug}`)}` : '';

export type ParsedLink =
  | { kind: 'place'; slug: string; day?: string }
  | { kind: 'queue'; slug: string; code: string; token?: number }
  | { kind: 'join'; slug: string; code: string; day?: string };

const dayParam = (t: string) => {
  const day = t.match(/[?&]k=([a-z0-9]{6,20})(?:[&#]|$)/i)?.[1]?.toLowerCase();
  return day ? { day } : {};
};

/** Reads a scanned QR code or pasted link. Only paths are read, so links from any host work in demo mode. */
export function parseLink(text: string): ParsedLink | null {
  const t = text.trim();
  let m = t.match(/\/j\/([a-z0-9-]{3,40})\/([a-z0-9-]{1,30})(?:[/?#]|$)/i);
  if (m) return { kind: 'join', slug: m[1].toLowerCase(), code: m[2].toLowerCase(), ...dayParam(t) };
  m = t.match(/\/q\/([a-z0-9-]{3,40})(?:\/([a-z0-9-]{1,30}))?\/?(?:\?t=(\d{1,4}))?/i);
  if (m) return { kind: 'queue', slug: m[1].toLowerCase(), code: (m[2] ?? 'main').toLowerCase(), token: m[3] ? Number(m[3]) : undefined };
  m = t.match(/\/p\/([a-z0-9-]{3,40})(?:[/?#]|$)/i);
  if (m) return { kind: 'place', slug: m[1].toLowerCase(), ...dayParam(t) };
  // A bare place code typed by hand
  if (/^[a-z0-9-]{3,40}$/i.test(t)) return { kind: 'place', slug: t.toLowerCase() };
  return null;
}
