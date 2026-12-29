import 'react-native-url-polyfill/auto';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { IS_LIVE, SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { getJSON, setJSON } from './storage';
import * as Q from './queue';
import type { DayStats, Place, Queue, QueueState } from './queue';

export type Role = 'owner' | 'desk';
export type StaffPlace = Place & { role: Role };
export interface PlaceBundle { place: Place; queues: Queue[] }
export interface JoinResult { number: number; key: string; existing: boolean }
export interface StaffMember { userId: string; email: string; role: Role }
export interface WebPushKeys { endpoint: string; p256dh: string; auth: string }
export type PushTarget = { expoToken: string } | { web: WebPushKeys };
export interface QueueInput {
  id?: string; code: string; name: string; avgMinutes: number; selfJoin: boolean; dailyLimit: number | null; active: boolean;
  dailyQr: boolean; remoteBooking: boolean; remoteLimit: number | null; confirmAhead: number; confirmMinutes: number;
}
/** Today's join code: it goes into the QR and stops working at midnight (India time). */
export interface DayCode { code: string; day: string }
export interface LogoFile { uri: string; mimeType?: string | null }

export interface Backend {
  mode: 'demo' | 'live';
  /** A place and its queues. Staff also see queues that are switched off. */
  getPlace(slug: string): Promise<PlaceBundle | null>;
  loadQueue(queue: Queue, asStaff: boolean): Promise<QueueState>;
  /** Calls onChange whenever the queue changes. Returns an unsubscribe function. */
  watch(queue: Queue, onChange: () => void): () => void;
  // Front desk
  /** remote: a home booking (for example a patient who phoned), which gets fair turns with walk-ins */
  issue(queue: Queue, name: string, phone: string, remote?: boolean): Promise<number>;
  next(queue: Queue, skip: boolean): Promise<void>;
  recall(queue: Queue, n: number): Promise<void>;
  pause(queue: Queue, paused: boolean, notice: string): Promise<void>;
  startDay(queue: Queue): Promise<void>;
  // Daily QR (staff)
  todayCode(place: Place): Promise<DayCode>;
  newCode(place: Place): Promise<DayCode>;
  boardKey(place: Place): Promise<string>;
  resetBoardKey(place: Place): Promise<string>;
  // Visitors (no sign-in)
  /** The display board reads today's code with its own key. Null when the key is wrong. */
  boardCode(slug: string, key: string): Promise<DayCode | null>;
  join(queue: Queue, name: string, phone: string, deviceId: string, dayCode?: string | null): Promise<JoinResult>;
  leave(key: string): Promise<boolean>;
  /** "I'm coming": answers the confirm alert. */
  confirm(queue: Queue, number: number): Promise<boolean>;
  /** Brings back a token that lapsed, using the key kept when the person joined. */
  reenable(key: string): Promise<boolean>;
  subscribePush(queue: Queue, number: number, target: PushTarget): Promise<boolean>;
  // Sign-in
  currentEmail(): Promise<string | null>;
  onAuthChange(cb: () => void): () => void;
  sendCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<void>;
  signOut(): Promise<void>;
  deleteAccount(): Promise<void>;
  // Owners
  myPlaces(): Promise<StaffPlace[]>;
  createPlace(slug: string, name: string, address: string, queueName: string, avgMinutes: number): Promise<void>;
  updatePlace(place: Place, name: string, address: string, logo?: LogoFile): Promise<void>;
  saveQueue(place: Place, q: QueueInput): Promise<void>;
  addStaff(place: Place, email: string, role: Role): Promise<boolean>;
  listStaff(place: Place): Promise<StaffMember[]>;
  removeStaff(place: Place, userId: string): Promise<void>;
  stats(place: Place, days: number): Promise<DayStats[]>;
}

const NEEDS_LIVE = 'This needs the live service. The demo has one sample place.';

// ---------------- Demo: one place with two queues, kept on this device ----------------

function demoBackend(): Backend {
  const place: Place = { id: 'demo', slug: 'demo', name: 'Demo Clinic', address: 'Clock Tower Road, Mahabubnagar', logoUrl: null };
  const queues: Queue[] = [
    { id: 'demo-main', placeId: 'demo', code: 'main', name: 'Doctor', avgMinutes: 8, selfJoin: true, dailyLimit: null, active: true,
      dailyQr: true, remoteBooking: true, remoteLimit: null, confirmAhead: 3, confirmMinutes: 5 },
    { id: 'demo-lab', placeId: 'demo', code: 'lab', name: 'Lab tests', avgMinutes: 4, selfJoin: true, dailyLimit: null, active: true,
      dailyQr: true, remoteBooking: false, remoteLimit: null, confirmAhead: 3, confirmMinutes: 5 },
  ];
  // Demo only: a code that changes with the date. The live code comes from a secret in the database.
  let salt = 'demo';
  const demoCode = (): DayCode => {
    const day = Q.indiaToday();
    let h = 2166136261;
    for (const c of `${salt}:${day}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return { code: h.toString(16).padStart(8, '0') + 'aa', day };
  };
  const states = new Map<string, QueueState>();
  const keys = new Map<string, { queueId: string; number: number }>();
  const listeners = new Map<string, Set<() => void>>();
  const storeKey = (id: string) => `myqueue-demo-v2-${id}`;
  const load = async (q: Queue) => {
    if (q.placeId !== 'demo') throw new Error(NEEDS_LIVE);
    let s = states.get(q.id) ?? (await getJSON<QueueState>(storeKey(q.id))) ?? Q.emptyState();
    s = Q.rollDay(s);
    states.set(q.id, s);
    return s;
  };
  const save = async (q: Queue, s: QueueState) => {
    states.set(q.id, s);
    await setJSON(storeKey(q.id), s);
    listeners.get(q.id)?.forEach(f => f());
  };
  const randomKey = () => Array.from({ length: 4 }, () => Math.random().toString(16).slice(2, 10)).join('-');
  return {
    mode: 'demo',
    async getPlace(slug) { return slug === 'demo' ? { place, queues } : null; },
    async loadQueue(q) { return load(q); },
    watch(q, onChange) {
      const set = listeners.get(q.id) ?? new Set();
      set.add(onChange); listeners.set(q.id, set);
      return () => { set.delete(onChange); };
    },
    async issue(q, name, phone, remote) { const [s, n] = Q.issue(await load(q), name, phone, remote ? 'remote' : 'desk'); await save(q, s); return n; },
    async next(q, skip) { const [s] = Q.callNext(await load(q), skip); await save(q, s); },
    async recall(q, n) { await save(q, Q.recall(await load(q), n)); },
    async pause(q, p, note) { await save(q, Q.setPause(await load(q), p, note)); },
    async startDay(q) { await save(q, Q.emptyState()); },
    async todayCode() { return demoCode(); },
    async newCode() { salt = Math.random().toString(36).slice(2); return demoCode(); },
    async boardKey() { return 'demo-board-key-demo-board-key-demo'; },
    async resetBoardKey() { return 'demo-board-key-demo-board-key-demo'; },
    async boardCode(slug) { return slug === 'demo' ? demoCode() : null; },
    async join(q, name, phone, _device, dayCode) {
      const s0 = await load(q);
      const problem = Q.joinProblem(q, s0, name, q.dailyQr ? (dayCode && dayCode.toLowerCase() === demoCode().code ? dayCode : '') : undefined);
      if (problem) throw new Error(problem);
      const [s, n] = Q.issue(s0, name, phone, 'self');
      await save(q, s);
      const key = randomKey();
      keys.set(key, { queueId: q.id, number: n });
      return { number: n, key, existing: false };
    },
    async leave(key) {
      const k = keys.get(key);
      const q = k && queues.find(x => x.id === k.queueId);
      if (!k || !q) return false;
      const [s, ok] = Q.cancel(await load(q), k.number);
      if (ok) await save(q, s);
      return ok;
    },
    async confirm(q, n) { const [s, ok] = Q.confirmToken(await load(q), n); if (ok) await save(q, s); return ok; },
    async reenable(key) {
      const k = keys.get(key);
      const q = k && queues.find(x => x.id === k.queueId);
      if (!k || !q) return false;
      const s = await load(q);
      if (s.tokens.find(t => t.number === k.number)?.status !== 'lapsed') return false;
      await save(q, Q.recall(s, k.number));
      return true;
    },
    async subscribePush() { return false; },
    async currentEmail() { return 'demo@example.com'; },
    onAuthChange() { return () => {}; },
    async sendCode() {},
    async verifyCode() {},
    async signOut() {},
    async deleteAccount() { throw new Error(NEEDS_LIVE); },
    async myPlaces() { return [{ ...place, role: 'owner' }]; },
    async createPlace() { throw new Error(NEEDS_LIVE); },
    async updatePlace() { throw new Error(NEEDS_LIVE); },
    async saveQueue() { throw new Error(NEEDS_LIVE); },
    async addStaff() { throw new Error(NEEDS_LIVE); },
    async listStaff() { return [{ userId: 'demo', email: 'demo@example.com', role: 'owner' }]; },
    async removeStaff() { throw new Error(NEEDS_LIVE); },
    async stats() { return Promise.all(queues.map(async q => Q.dayStats(await load(q), q.name))); },
  };
}

// ---------------- Live: Supabase ----------------

type PlaceRow = { id: string; slug: string; name: string; address: string | null; logo_path: string | null };
type QueueRow = {
  id: string; place_id: string; code: string; name: string; avg_minutes: number; self_join: boolean; daily_limit: number | null; active: boolean;
  daily_qr: boolean; remote_booking: boolean; remote_limit: number | null; confirm_ahead: number; confirm_minutes: number;
};
const QUEUE_COLUMNS = 'id,place_id,code,name,avg_minutes,self_join,daily_limit,active,daily_qr,remote_booking,remote_limit,confirm_ahead,confirm_minutes';

/** Turns database error text into something a person can act on. */
export function friendly(message: string): string {
  if (/duplicate key.*places_slug/i.test(message)) return 'That link name is taken. Try another.';
  if (/duplicate key.*code/i.test(message)) return 'Another queue here already uses that short code.';
  if (/check constraint/i.test(message)) return 'Some details are too short, too long or use letters that are not allowed.';
  if (/JWT|not authenticated|Sign in first/i.test(message)) return 'Please sign in again.';
  if (/Failed to fetch|Network request failed|NetworkError/i.test(message)) return 'No internet connection. Please try again.';
  return message;
}

function liveBackend(): Backend {
  const sb: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
  });
  // Supabase's advice for React Native: refresh sessions only while the app is in front.
  if (Platform.OS !== 'web') {
    AppState.addEventListener('change', s => { if (s === 'active') sb.auth.startAutoRefresh(); else sb.auth.stopAutoRefresh(); });
  }
  const logoUrl = (path: string | null) => (path ? sb.storage.from('logos').getPublicUrl(path).data.publicUrl : null);
  const toPlace = (p: PlaceRow): Place => ({ id: p.id, slug: p.slug, name: p.name, address: p.address, logoUrl: logoUrl(p.logo_path) });
  const toQueue = (q: QueueRow): Queue => ({
    id: q.id, placeId: q.place_id, code: q.code, name: q.name, avgMinutes: q.avg_minutes, selfJoin: q.self_join, dailyLimit: q.daily_limit, active: q.active,
    dailyQr: q.daily_qr, remoteBooking: q.remote_booking, remoteLimit: q.remote_limit, confirmAhead: q.confirm_ahead, confirmMinutes: q.confirm_minutes,
  });
  const rpc = async <T,>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw new Error(friendly(error.message));
    return data as T;
  };
  const check = <T,>(r: { data: T; error: { message: string } | null }): T => {
    if (r.error) throw new Error(friendly(r.error.message));
    return r.data;
  };
  return {
    mode: 'live',
    async getPlace(slug) {
      const p = check(await sb.from('places').select('id,slug,name,address,logo_path').eq('slug', slug).maybeSingle()) as PlaceRow | null;
      if (!p) return null;
      // Row-level security returns switched-off queues only to this place's staff
      const qs = check(await sb.from('queues').select(QUEUE_COLUMNS)
        .eq('place_id', p.id).order('position')) as QueueRow[];
      return { place: toPlace(p), queues: qs.map(toQueue) };
    },
    async loadQueue(queue, asStaff) {
      const q = check(await sb.from('queue_state').select('*').eq('queue_id', queue.id).maybeSingle()) as
        { day: string; last_issued: number; paused: boolean; notice: string; avg_seconds: number | null } | null;
      const day: string = q?.day ?? Q.indiaToday();
      // A new day that nobody has touched yet still shows an empty queue
      if (day !== Q.indiaToday()) return Q.emptyState();
      let tokens: Q.Token[];
      if (asStaff) {
        const rows = check(await sb.from('tokens').select('number,status,patient_name,phone,called_at,source,asked_at,reminded_at,confirmed_at')
          .eq('queue_id', queue.id).eq('day', day)) as {
            number: number; status: Q.TokenStatus; patient_name: string | null; phone: string | null; called_at: string | null; source: Q.TokenSource;
            asked_at: string | null; reminded_at: string | null; confirmed_at: string | null;
          }[];
        tokens = rows.map(t => ({
          number: t.number, status: t.status, name: t.patient_name ?? '', phone: t.phone ?? '', source: t.source, remote: t.source === 'remote',
          calledAt: t.called_at ? Date.parse(t.called_at) : undefined,
          confirm: t.confirmed_at ? 'confirmed' : t.reminded_at ? 'reminded' : t.asked_at ? 'asked' : null,
        }));
      } else {
        tokens = check(await sb.from('public_tokens').select('number,status,remote,confirm').eq('queue_id', queue.id).eq('day', day)) as Q.Token[];
      }
      return { day, lastIssued: q?.last_issued ?? 0, paused: !!q?.paused, notice: q?.notice ?? '', avgSeconds: q?.avg_seconds ?? null, tokens };
    },
    watch(queue, onChange) {
      const ch = sb.channel(`queue-${queue.id}-${Math.random().toString(36).slice(2)}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'queue_state', filter: `queue_id=eq.${queue.id}` }, () => onChange())
        .subscribe();
      return () => { sb.removeChannel(ch); };
    },
    async issue(q, name, phone, remote) { return rpc<number>(remote ? 'issue_remote_token' : 'issue_token', { p_queue: q.id, p_name: name, p_phone: phone }); },
    async next(q, skip) { await rpc('call_next', { p_queue: q.id, p_skip: skip }); },
    async recall(q, n) { await rpc('recall_token', { p_queue: q.id, p_number: n }); },
    async pause(q, p, note) { await rpc('set_pause', { p_queue: q.id, p_paused: p, p_notice: note }); },
    async startDay(q) { await rpc('start_day', { p_queue: q.id }); },
    async todayCode(place) { return rpc<DayCode>('today_join_code', { p_place: place.id }); },
    async newCode(place) { return rpc<DayCode>('new_join_code', { p_place: place.id }); },
    async boardKey(place) { return rpc<string>('board_key', { p_place: place.id }); },
    async resetBoardKey(place) { return rpc<string>('reset_board_key', { p_place: place.id }); },
    async boardCode(slug, key) { return rpc<DayCode | null>('board_code', { p_slug: slug, p_key: key }); },
    async join(q, name, phone, deviceId, dayCode) {
      return rpc<JoinResult>('join_queue', { p_queue: q.id, p_name: name, p_phone: phone || null, p_device: deviceId, p_code: dayCode || null });
    },
    async leave(key) { return rpc<boolean>('leave_queue', { p_key: key }); },
    async confirm(q, n) { return rpc<boolean>('confirm_token', { p_queue: q.id, p_number: n }); },
    async reenable(key) { return rpc<boolean>('reenable_token', { p_key: key }); },
    async subscribePush(q, n, target) {
      if ('expoToken' in target) return rpc<boolean>('subscribe_push', { p_queue: q.id, p_number: n, p_expo_token: target.expoToken });
      return rpc<boolean>('subscribe_push', { p_queue: q.id, p_number: n, p_web_endpoint: target.web.endpoint, p_web_p256dh: target.web.p256dh, p_web_auth: target.web.auth });
    },
    async currentEmail() { return (await sb.auth.getSession()).data.session?.user.email ?? null; },
    onAuthChange(cb) { const { data } = sb.auth.onAuthStateChange(() => cb()); return () => data.subscription.unsubscribe(); },
    async sendCode(email) { const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } }); if (error) throw new Error(friendly(error.message)); },
    async verifyCode(email, code) { const { error } = await sb.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' }); if (error) throw new Error(friendly(error.message)); },
    async signOut() { await sb.auth.signOut(); },
    async deleteAccount() { await rpc('delete_my_account', {}); await sb.auth.signOut(); },
    async myPlaces() {
      const uid = (await sb.auth.getSession()).data.session?.user.id;
      if (!uid) return [];
      const data = check(await sb.from('staff').select('role, places(id,slug,name,address,logo_path)').eq('user_id', uid));
      type Row = { role: Role; places: PlaceRow | PlaceRow[] | null };
      return ((data ?? []) as unknown as Row[]).flatMap(r => {
        const p = Array.isArray(r.places) ? r.places[0] : r.places;
        return p ? [{ ...toPlace(p), role: r.role }] : [];
      });
    },
    async createPlace(slug, name, address, queueName, avg) {
      await rpc('create_place', { p_slug: slug, p_name: name, p_address: address, p_queue_name: queueName, p_avg_minutes: avg });
    },
    async updatePlace(place, name, address, logo) {
      let path: string | null = null;
      if (logo) {
        const type = logo.mimeType && /^image\/(png|jpeg|webp)$/.test(logo.mimeType) ? logo.mimeType : 'image/jpeg';
        const ext = type.split('/')[1].replace('jpeg', 'jpg');
        const body = await (await fetch(logo.uri)).arrayBuffer();
        if (body.byteLength > 512 * 1024) throw new Error('The logo must be under 512 KB. Try a smaller picture.');
        path = `${place.id}/logo-${Date.now()}.${ext}`;
        const up = await sb.storage.from('logos').upload(path, body, { contentType: type, upsert: false });
        if (up.error) throw new Error(friendly(up.error.message));
      }
      await rpc('update_place', { p_place: place.id, p_name: name, p_address: address, p_logo_path: path });
    },
    async saveQueue(place, q) {
      const id = await rpc<string>('save_queue', {
        p_place: place.id, p_queue: q.id ?? null, p_code: q.code, p_name: q.name, p_avg_minutes: q.avgMinutes,
        p_self_join: q.selfJoin, p_daily_limit: q.dailyLimit, p_active: q.active,
      });
      await rpc('set_queue_options', {
        p_queue: id, p_daily_qr: q.dailyQr, p_remote_booking: q.remoteBooking, p_remote_limit: q.remoteLimit,
        p_confirm_ahead: q.confirmAhead, p_confirm_minutes: q.confirmMinutes,
      });
    },
    async addStaff(place, email, role) { return rpc<boolean>('add_staff_by_email', { p_place: place.id, p_email: email.trim(), p_role: role }); },
    async listStaff(place) {
      const rows = await rpc<{ user_id: string; email: string; role: Role }[]>('list_staff', { p_place: place.id });
      return rows.map(r => ({ userId: r.user_id, email: r.email, role: r.role }));
    },
    async removeStaff(place, userId) { await rpc('remove_staff', { p_place: place.id, p_user: userId }); },
    async stats(place, days) {
      const rows = await rpc<{ day: string; queue_name: string; issued: number; served: number; skipped: number; self_joined: number; home_booked: number; avg_wait_minutes: number | null }[]>(
        'place_stats', { p_place: place.id, p_days: days });
      return rows.map(r => ({ day: r.day, queueName: r.queue_name, issued: r.issued, served: r.served, skipped: r.skipped, selfJoined: r.self_joined, homeBooked: r.home_booked ?? 0, avgWaitMinutes: r.avg_wait_minutes == null ? null : Number(r.avg_wait_minutes) }));
    },
  };
}

export const backend: Backend = IS_LIVE ? liveBackend() : demoBackend();
