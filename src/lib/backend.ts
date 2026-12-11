import 'react-native-url-polyfill/auto';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { IS_LIVE, SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { getJSON, setJSON } from './storage';
import * as Q from './queue';
import type { Clinic, QueueState } from './queue';

export type StaffClinic = Clinic & { role: 'owner' | 'desk' };

export interface Backend {
  mode: 'demo' | 'live';
  getClinic(slug: string): Promise<Clinic | null>;
  loadQueue(clinic: Clinic, asStaff: boolean): Promise<QueueState>;
  /** Calls onChange whenever the clinic's queue changes. Returns an unsubscribe function. */
  watch(clinic: Clinic, onChange: () => void): () => void;
  issue(clinic: Clinic, name: string, phone: string): Promise<number>;
  next(clinic: Clinic, skip: boolean): Promise<void>;
  recall(clinic: Clinic, n: number): Promise<void>;
  pause(clinic: Clinic, paused: boolean, notice: string): Promise<void>;
  startDay(clinic: Clinic): Promise<void>;
  currentEmail(): Promise<string | null>;
  onAuthChange(cb: () => void): () => void;
  sendCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<void>;
  signOut(): Promise<void>;
  myClinics(): Promise<StaffClinic[]>;
  createClinic(slug: string, name: string, doctor: string, avgMinutes: number): Promise<void>;
  addStaff(clinic: Clinic, email: string): Promise<boolean>;
  subscribePush(clinic: Clinic, number: number, expoToken: string): Promise<boolean>;
}

// ---------------- Demo: one clinic, data kept on this device ----------------

function demoBackend(): Backend {
  const KEY = 'clinic-token-demo-v1';
  const clinic: Clinic = { id: 'demo', slug: 'demo', name: 'Demo Clinic', doctor: 'Dr. Example', avgMinutes: 8 };
  let state: QueueState | null = null;
  const listeners = new Set<() => void>();
  const load = async () => {
    if (!state) state = (await getJSON<QueueState>(KEY)) ?? Q.emptyState();
    state = Q.rollDay(state);
    return state;
  };
  const save = async (s: QueueState) => { state = s; await setJSON(KEY, s); listeners.forEach(f => f()); };
  const ensure = (slug: string) => { if (slug !== 'demo') throw new Error('Demo mode has one clinic, "demo".'); };
  return {
    mode: 'demo',
    async getClinic(slug) { return slug === 'demo' ? clinic : null; },
    async loadQueue(c) { ensure(c.slug); return load(); },
    watch(_c, onChange) { listeners.add(onChange); return () => { listeners.delete(onChange); }; },
    async issue(_c, name, phone) { const [s, n] = Q.issue(await load(), name, phone); await save(s); return n; },
    async next(_c, skip) { const [s] = Q.callNext(await load(), skip); await save(s); },
    async recall(_c, n) { await save(Q.recall(await load(), n)); },
    async pause(_c, p, note) { await save(Q.setPause(await load(), p, note)); },
    async startDay() { await save(Q.emptyState()); },
    async currentEmail() { return 'demo@example.com'; },
    onAuthChange() { return () => {}; },
    async sendCode() {},
    async verifyCode() {},
    async signOut() {},
    async myClinics() { return [{ ...clinic, role: 'owner' }]; },
    async createClinic() { throw new Error('Connect Supabase to create real clinics.'); },
    async addStaff() { throw new Error('Connect Supabase to add staff.'); },
    async subscribePush() { return false; },
  };
}

// ---------------- Live: Supabase ----------------

function liveBackend(): Backend {
  const sb: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
  });
  // Supabase's advice for React Native: refresh sessions only while the app is in front.
  if (Platform.OS !== 'web') {
    AppState.addEventListener('change', s => { if (s === 'active') sb.auth.startAutoRefresh(); else sb.auth.stopAutoRefresh(); });
  }
  const toClinic = (c: { id: string; slug: string; name: string; doctor: string | null; avg_minutes: number }): Clinic =>
    ({ id: c.id, slug: c.slug, name: c.name, doctor: c.doctor, avgMinutes: c.avg_minutes });
  const rpc = async <T,>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data as T;
  };
  return {
    mode: 'live',
    async getClinic(slug) {
      const { data, error } = await sb.from('clinics').select('id,slug,name,doctor,avg_minutes').eq('slug', slug).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? toClinic(data) : null;
    },
    async loadQueue(clinic, asStaff) {
      const { data: q, error } = await sb.from('queue_state').select('*').eq('clinic_id', clinic.id).maybeSingle();
      if (error) throw new Error(error.message);
      const day: string = q?.day ?? Q.indiaToday();
      let tokens: Q.Token[];
      if (asStaff) {
        const { data, error: e } = await sb.from('tokens').select('number,status,patient_name,phone,called_at').eq('clinic_id', clinic.id).eq('day', day);
        if (e) throw new Error(e.message);
        tokens = (data ?? []).map(t => ({ number: t.number, status: t.status, name: t.patient_name ?? '', phone: t.phone ?? '', calledAt: t.called_at ? Date.parse(t.called_at) : undefined }));
      } else {
        const { data, error: e } = await sb.from('public_tokens').select('number,status').eq('clinic_id', clinic.id).eq('day', day);
        if (e) throw new Error(e.message);
        tokens = (data ?? []) as Q.Token[];
      }
      // A new day that nobody has touched yet still shows an empty queue
      if (day !== Q.indiaToday()) return Q.emptyState();
      return { day, lastIssued: q?.last_issued ?? 0, paused: !!q?.paused, notice: q?.notice ?? '', avgSeconds: q?.avg_seconds ?? null, tokens };
    },
    watch(clinic, onChange) {
      const ch = sb.channel(`queue-${clinic.id}-${Math.random().toString(36).slice(2)}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'queue_state', filter: `clinic_id=eq.${clinic.id}` }, () => onChange())
        .subscribe();
      return () => { sb.removeChannel(ch); };
    },
    async issue(c, name, phone) { return rpc<number>('issue_token', { p_clinic: c.id, p_name: name, p_phone: phone }); },
    async next(c, skip) { await rpc('call_next', { p_clinic: c.id, p_skip: skip }); },
    async recall(c, n) { await rpc('recall_token', { p_clinic: c.id, p_number: n }); },
    async pause(c, p, note) { await rpc('set_pause', { p_clinic: c.id, p_paused: p, p_notice: note }); },
    async startDay(c) { await rpc('start_day', { p_clinic: c.id }); },
    async currentEmail() { return (await sb.auth.getSession()).data.session?.user.email ?? null; },
    onAuthChange(cb) { const { data } = sb.auth.onAuthStateChange(() => cb()); return () => data.subscription.unsubscribe(); },
    async sendCode(email) { const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } }); if (error) throw new Error(error.message); },
    async verifyCode(email, code) { const { error } = await sb.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' }); if (error) throw new Error(error.message); },
    async signOut() { await sb.auth.signOut(); },
    async myClinics() {
      const uid = (await sb.auth.getSession()).data.session?.user.id;
      if (!uid) return [];
      const { data, error } = await sb.from('staff').select('role, clinics(id,slug,name,doctor,avg_minutes)').eq('user_id', uid);
      if (error) throw new Error(error.message);
      type Row = { role: 'owner' | 'desk'; clinics: Parameters<typeof toClinic>[0] | Parameters<typeof toClinic>[0][] | null };
      return ((data ?? []) as unknown as Row[]).flatMap(r => {
        const c = Array.isArray(r.clinics) ? r.clinics[0] : r.clinics;
        return c ? [{ ...toClinic(c), role: r.role }] : [];
      });
    },
    async createClinic(slug, name, doctor, avg) { await rpc('create_clinic', { p_slug: slug, p_name: name, p_doctor: doctor, p_avg_minutes: avg }); },
    async addStaff(c, email) { return rpc<boolean>('add_staff_by_email', { p_clinic: c.id, p_email: email }); },
    async subscribePush(c, n, t) { return rpc<boolean>('subscribe_push', { p_clinic: c.id, p_number: n, p_expo_token: t }); },
  };
}

export const backend: Backend = IS_LIVE ? liveBackend() : demoBackend();
