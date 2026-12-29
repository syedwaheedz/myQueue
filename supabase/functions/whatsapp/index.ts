// WhatsApp webhook for home bookings. Point the Meta app's WhatsApp webhook here:
//   https://<project>.supabase.co/functions/v1/whatsapp   (subscribe to "messages")
// Deploy with --no-verify-jwt, because Meta does not send a Supabase key.
// Secrets: WA_VERIFY_TOKEN (any long random text, also typed into Meta's webhook form),
// WA_APP_SECRET (the Meta app secret, used to check each request really comes from Meta),
// WA_ACCESS_TOKEN, and WEB_URL (where the patient web page is hosted, for live links).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handle, type Incoming, type MyToken, type QueueInfo, type Session, type Store } from './bot.ts';
import { sendWhatsApp } from '../_shared/whatsapp.ts';

const enc = new TextEncoder();

async function validSignature(raw: string, header: string | null): Promise<boolean> {
  const secret = Deno.env.get('WA_APP_SECRET');
  if (!secret || !header?.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(raw)));
  const hex = Array.from(mac, b => b.toString(16).padStart(2, '0')).join('');
  const given = header.slice(7);
  if (given.length !== hex.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const webUrl = (Deno.env.get('WEB_URL') ?? 'https://example.com').replace(/\/$/, '');

const store: Store = {
  async placeBySlug(slug) {
    const { data } = await db.from('places').select('id,slug,name').eq('slug', slug).maybeSingle();
    return data;
  },
  async placeById(id) {
    const { data } = await db.from('places').select('id,slug,name').eq('id', id).maybeSingle();
    return data;
  },
  async bookableQueues(placeId) {
    const { data: qs } = await db.from('queues').select('id,code,name,queue_state(day,current_number,paused)')
      .eq('place_id', placeId).eq('active', true).eq('remote_booking', true).order('position');
    const out: QueueInfo[] = [];
    for (const q of qs ?? []) {
      const st = Array.isArray(q.queue_state) ? q.queue_state[0] : q.queue_state;
      const isToday = st?.day === today();
      const { count } = await db.from('tokens').select('id', { count: 'exact', head: true })
        .eq('queue_id', q.id).eq('day', today()).eq('status', 'waiting');
      out.push({ id: q.id, code: q.code, name: q.name, paused: isToday && !!st?.paused, current: isToday ? st?.current_number ?? 0 : 0, waiting: count ?? 0 });
    }
    return out;
  },
  async getSession(waId) {
    const { data } = await db.from('wa_sessions').select('*').eq('wa_id', waId).maybeSingle();
    if (!data || Date.parse(data.updated_at) < Date.now() - 6 * 3600_000) return null; // stale after 6 hours
    return { waId, placeId: data.place_id, queueId: data.queue_id, step: data.step, patientName: data.patient_name };
  },
  async saveSession(s: Session) {
    await db.from('wa_sessions').upsert({ wa_id: s.waId, place_id: s.placeId, queue_id: s.queueId, step: s.step, patient_name: s.patientName, updated_at: new Date().toISOString() });
  },
  async clearSession(waId) { await db.from('wa_sessions').delete().eq('wa_id', waId); },
  async book(queueId, name, phone) {
    const { data, error } = await db.rpc('book_remote', { p_queue: queueId, p_name: name, p_phone: phone });
    if (error) throw new Error(error.message);
    return data as { number: number; existing: boolean };
  },
  async cancel(queueId, phone) {
    const { data } = await db.rpc('cancel_remote', { p_queue: queueId, p_phone: phone });
    return data as number | null;
  },
  async confirm(queueId, number) {
    const { data } = await db.rpc('confirm_token', { p_queue: queueId, p_number: number });
    return !!data;
  },
  async reenable(queueId, phone) {
    const { data } = await db.rpc('reenable_remote', { p_queue: queueId, p_phone: phone });
    return data as number | null;
  },
  async myTokens(phone) {
    const { data } = await db.from('tokens').select('queue_id,number,status,queues(name,code,places(name,slug))')
      .eq('day', today()).eq('source', 'remote').eq('phone', phone.slice(0, 16)).order('number');
    const out: MyToken[] = [];
    for (const t of data ?? []) {
      const q = (Array.isArray(t.queues) ? t.queues[0] : t.queues) as { name: string; code: string; places: { name: string; slug: string } | { name: string; slug: string }[] } | null;
      const p = q ? (Array.isArray(q.places) ? q.places[0] : q.places) : null;
      if (!q || !p) continue;
      const { data: others } = await db.from('tokens').select('number,status').eq('queue_id', t.queue_id).eq('day', today()).in('status', ['waiting', 'serving']);
      const ahead = (others ?? []).filter(o => o.status === 'serving' || o.number < t.number).length;
      out.push({ queueId: t.queue_id, queueName: q.name, code: q.code, placeName: p.name, placeSlug: p.slug, number: t.number, status: t.status, ahead });
    }
    return out;
  },
  async subscribe(queueId, number, waTo, waFrom) {
    // A second booking reply for the same token hits the unique index, which is fine
    await db.from('push_subscriptions').insert({ queue_id: queueId, day: today(), number, kind: 'wa', wa_to: waTo, wa_from: waFrom });
  },
};

const links = { queueLink: (slug: string, code: string, n: number) => `${webUrl}/q/${encodeURIComponent(slug)}/${encodeURIComponent(code)}?t=${n}` };

Deno.serve(async req => {
  const url = new URL(req.url);
  if (req.method === 'GET') {
    // Meta's one-time webhook check
    const ok = url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === Deno.env.get('WA_VERIFY_TOKEN');
    return ok ? new Response(url.searchParams.get('hub.challenge') ?? '') : new Response('Forbidden', { status: 403 });
  }
  const raw = await req.text();
  if (!(await validSignature(raw, req.headers.get('x-hub-signature-256')))) return new Response('Bad signature', { status: 401 });
  const body = JSON.parse(raw || '{}');
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      const phoneNumberId: string = value.metadata?.phone_number_id ?? '';
      for (const m of value.messages ?? []) {
        // Meta can deliver a message more than once; handle each id once
        const seen = await db.from('wa_seen').insert({ message_id: String(m.id).slice(0, 200) });
        if (seen.error) continue;
        const from = String(m.from ?? '').replace(/\D/g, '');
        if (!/^[0-9]{8,15}$/.test(from) || !phoneNumberId) continue;
        const msg: Incoming = {
          from, phoneNumberId,
          text: m.type === 'text' ? String(m.text?.body ?? '').slice(0, 500) : undefined,
          buttonId: m.interactive?.button_reply?.id ?? (m.type === 'button' ? m.button?.payload : undefined),
          listId: m.interactive?.list_reply?.id,
        };
        try {
          for (const out of await handle(store, msg, links)) await sendWhatsApp(phoneNumberId, from, out);
        } catch (e) {
          console.error('whatsapp bot error', e);
          await sendWhatsApp(phoneNumberId, from, { text: 'Sorry, something went wrong. Please try again in a minute.' });
        }
      }
    }
  }
  return new Response('ok');
});
