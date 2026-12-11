// Shared queue types and maths. Pure functions, so they run the same on
// Android, iOS, web and in tests.

export type TokenStatus = 'waiting' | 'serving' | 'done' | 'skipped' | 'cancelled';

export interface Token {
  number: number;
  status: TokenStatus;
  name?: string; // staff only
  phone?: string; // staff only
  calledAt?: number; // ms
  source?: 'desk' | 'self';
}

/** A clinic, lab, restaurant or office. It has one or more queues (sections or counters). */
export interface Place {
  id: string;
  slug: string;
  name: string;
  address: string | null;
  logoUrl: string | null;
}

export interface Queue {
  id: string;
  placeId: string;
  code: string; // used in links: /q/<place slug>/<code>
  name: string; // "General", "Men's section", "Dr. Rao"
  avgMinutes: number;
  selfJoin: boolean;
  dailyLimit: number | null;
  active: boolean;
}

export interface QueueState {
  day: string; // YYYY-MM-DD, India time
  lastIssued: number;
  paused: boolean;
  notice: string;
  avgSeconds: number | null;
  tokens: Token[];
}

export interface Summary {
  waiting: Token[];
  serving: Token | null;
  current: number;
  avgMinutes: number;
  skipped: Token[];
}

export interface MySummary extends Summary {
  mine: TokenStatus | 'unknown';
  ahead: number;
  waitMinutes: number;
}

/** Today's date in India (Asia/Kolkata, UTC+05:30) as YYYY-MM-DD. */
export function indiaToday(now: number = Date.now()): string {
  return new Date(now + 330 * 60_000).toISOString().slice(0, 10);
}

export function summarise(s: QueueState, queue: Pick<Queue, 'avgMinutes'>): Summary {
  const byNum = (a: Token, b: Token) => a.number - b.number;
  const waiting = s.tokens.filter(t => t.status === 'waiting').sort(byNum);
  const serving = s.tokens.find(t => t.status === 'serving') ?? null;
  const skipped = s.tokens.filter(t => t.status === 'skipped').sort(byNum);
  const avgMinutes = s.avgSeconds ? s.avgSeconds / 60 : queue.avgMinutes || 8;
  return { waiting, serving, skipped, current: serving?.number ?? 0, avgMinutes };
}

export function summariseFor(s: QueueState, queue: Pick<Queue, 'avgMinutes'>, myNumber: number): MySummary {
  const base = summarise(s, queue);
  const t = s.tokens.find(x => x.number === myNumber);
  const mine: MySummary['mine'] = t ? t.status : 'unknown';
  let ahead = 0;
  if (mine === 'waiting') {
    ahead = base.waiting.filter(x => x.number < myNumber).length + (base.serving ? 1 : 0);
  }
  return { ...base, mine, ahead, waitMinutes: Math.round(ahead * base.avgMinutes) };
}

/** True when a patient should head back: their turn, or 2 or fewer ahead. */
export function isNear(m: MySummary): boolean {
  return m.mine === 'serving' || (m.mine === 'waiting' && m.ahead <= 2);
}

/** Normalise an Indian mobile number for wa.me links (adds 91 to 10 digits). */
export function waNumber(phone: string | undefined): string {
  let d = (phone ?? '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = '91' + d;
  return d;
}

// ---- Queue actions on an in-memory state (used by demo mode and tests).
// The live backend runs the same rules inside Postgres (supabase/migrations).

export function emptyState(day = indiaToday()): QueueState {
  return { day, lastIssued: 0, paused: false, notice: '', avgSeconds: null, tokens: [] };
}

export function rollDay(s: QueueState, day = indiaToday()): QueueState {
  return s.day === day ? s : emptyState(day);
}

export function issue(s: QueueState, name = '', phone = '', source: 'desk' | 'self' = 'desk'): [QueueState, number] {
  const n = s.lastIssued + 1;
  const token: Token = { number: n, status: 'waiting', source, name: name.trim().slice(0, 60), phone: phone.replace(/[^0-9+]/g, '').slice(0, 16) };
  return [{ ...s, lastIssued: n, tokens: [...s.tokens, token] }, n];
}

/** A person leaves the queue (only while still waiting). */
export function cancel(s: QueueState, n: number): [QueueState, boolean] {
  const t = s.tokens.find(x => x.number === n && x.status === 'waiting');
  if (!t) return [s, false];
  return [{ ...s, tokens: s.tokens.map(x => (x === t ? { ...x, status: 'cancelled' as TokenStatus } : x)) }, true];
}

/** Checks the same limits as the database before a self-join. Returns an error message or null. */
export function joinProblem(q: Pick<Queue, 'active' | 'selfJoin' | 'dailyLimit'>, s: QueueState, name: string): string | null {
  if (!q.active) return 'This queue is not open';
  if (!q.selfJoin) return 'Please ask at the desk for a token';
  if (name.trim().length < 2) return 'Please enter your name';
  if (s.paused) return 'The queue is paused right now';
  if (q.dailyLimit != null && s.lastIssued >= q.dailyLimit) return "Today's tokens are all taken";
  return null;
}

export function callNext(s: QueueState, skip = false, now = Date.now()): [QueueState, number | null] {
  let avgSeconds = s.avgSeconds;
  const cur = s.tokens.find(t => t.status === 'serving');
  const next = s.tokens.filter(t => t.status === 'waiting').sort((a, b) => a.number - b.number)[0];
  if (cur && cur.calledAt != null && next && !skip) {
    const gap = (now - cur.calledAt) / 1000;
    if (gap >= 30 && gap <= 3600) avgSeconds = avgSeconds ? Math.round(avgSeconds * 0.7 + gap * 0.3) : Math.round(gap);
  }
  const tokens = s.tokens.map(t => {
    if (t === cur) return { ...t, status: (skip ? 'skipped' : 'done') as TokenStatus };
    if (t === next) return { ...t, status: 'serving' as TokenStatus, calledAt: now };
    return t;
  });
  return [{ ...s, tokens, avgSeconds }, next ? next.number : null];
}

export function recall(s: QueueState, n: number): QueueState {
  return { ...s, tokens: s.tokens.map(t => (t.number === n && t.status === 'skipped' ? { ...t, status: 'waiting' } : t)) };
}

export function setPause(s: QueueState, paused: boolean, notice = ''): QueueState {
  return { ...s, paused, notice: paused ? notice.slice(0, 140) : '' };
}

export interface DayStats {
  day: string;
  queueName: string;
  issued: number;
  served: number;
  skipped: number;
  selfJoined: number;
  avgWaitMinutes: number | null;
}

/** Today's numbers for one queue (demo mode; the live report comes from place_stats in Postgres). */
export function dayStats(s: QueueState, queueName: string): DayStats {
  const served = s.tokens.filter(t => t.status === 'done' || t.status === 'serving').length;
  return {
    day: s.day,
    queueName,
    issued: s.lastIssued,
    served,
    skipped: s.tokens.filter(t => t.status === 'skipped').length,
    selfJoined: s.tokens.filter(t => t.source === 'self').length,
    avgWaitMinutes: null,
  };
}
