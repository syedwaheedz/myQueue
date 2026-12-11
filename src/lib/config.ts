// Values come from .env (see .env.example). Leave the Supabase ones empty to run the demo.
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
// Public address where the web build is hosted; patient links and QR codes point here.
export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://example.com').replace(/\/$/, '');
export const IS_LIVE = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const patientLink = (slug: string, token?: number) =>
  `${WEB_URL}/q/${encodeURIComponent(slug)}${token ? `?t=${token}` : ''}`;

/** Reads a clinic slug and token from a scanned QR or pasted link. */
export function parsePatientLink(text: string): { slug: string; token?: number } | null {
  const m = text.match(/\/q\/([a-z0-9-]{3,40})(?:\?t=(\d{1,4}))?/i);
  if (!m) return null;
  return { slug: m[1].toLowerCase(), token: m[2] ? Number(m[2]) : undefined };
}
