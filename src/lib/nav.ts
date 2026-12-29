import { router } from 'expo-router';
import type { ParsedLink } from './config';

/** Opens the screen for a scanned or typed link. */
export function openLink(hit: ParsedLink, replace = false) {
  const go = replace ? router.replace : router.push;
  if (hit.kind === 'place') go({ pathname: '/p/[slug]', params: hit.day ? { slug: hit.slug, k: hit.day } : { slug: hit.slug } });
  else if (hit.kind === 'join') go({ pathname: '/j/[slug]/[code]', params: hit.day ? { slug: hit.slug, code: hit.code, k: hit.day } : { slug: hit.slug, code: hit.code } });
  else go({ pathname: '/q/[slug]/[code]', params: hit.token ? { slug: hit.slug, code: hit.code, t: String(hit.token) } : { slug: hit.slug, code: hit.code } });
}

export const openToken = (slug: string, code: string, number: number, replace = false) =>
  (replace ? router.replace : router.push)({ pathname: '/q/[slug]/[code]', params: { slug, code, t: String(number) } });
