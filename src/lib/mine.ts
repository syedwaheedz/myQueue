// What this phone remembers about the visitor: a random device id and today's tokens.
import { getJSON, setJSON } from './storage';
import { indiaToday } from './queue';

export interface MyToken {
  slug: string; code: string; number: number; day: string;
  placeName: string; queueName: string;
  key?: string; // lets the visitor leave the queue; only set for self-joined tokens
}

const DEVICE = 'myqueue-device-id';
const TOKENS = 'myqueue-my-tokens';

/** A random id for this phone, used to stop one phone taking many tokens. Not linked to any person. */
export async function deviceId(): Promise<string> {
  const saved = await getJSON<string>(DEVICE);
  if (saved && /^[A-Za-z0-9-]{8,64}$/.test(saved)) return saved;
  const id = Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10).padEnd(8, '0')).join('-');
  await setJSON(DEVICE, id);
  return id;
}

/** Today's tokens on this phone. Older ones are dropped. */
export async function myTokens(): Promise<MyToken[]> {
  const today = indiaToday();
  const all = (await getJSON<MyToken[]>(TOKENS)) ?? [];
  const fresh = all.filter(t => t.day === today);
  if (fresh.length !== all.length) await setJSON(TOKENS, fresh);
  return fresh;
}

export async function rememberToken(t: MyToken): Promise<void> {
  const list = (await myTokens()).filter(x => !(x.slug === t.slug && x.code === t.code && x.number === t.number));
  await setJSON(TOKENS, [t, ...list].slice(0, 20));
}

export async function forgetToken(slug: string, code: string, number: number): Promise<void> {
  await setJSON(TOKENS, (await myTokens()).filter(x => !(x.slug === slug && x.code === code && x.number === number)));
}

export async function findMyToken(slug: string, code: string, number?: number): Promise<MyToken | undefined> {
  return (await myTokens()).find(x => x.slug === slug && x.code === code && (number == null || x.number === number));
}
