// Sends queue alerts when a queue moves (and every minute while confirm alerts are due):
//   * "Please confirm you are coming" when a person is close, one reminder, and a note if the token lapsed
//     (queues.confirm_ahead > 0; the database decides who is asked, reminded or lapsed: _confirm_step)
//   * "Almost your turn" when 2 are ahead (only for queues with confirm alerts off)
//   * "It is your turn"
// Channels: the myQueue app (Expo push), the web page (browser push) and WhatsApp.
// Called by the queue_state_alert trigger (see the 20261214 migration).
// Secrets: WEBHOOK_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, and WA_ACCESS_TOKEN for WhatsApp.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { sendWhatsApp, type WaMessage } from '../_shared/whatsapp.ts';

const EXPO_URL = 'https://exp.host/--/api/v2/push/send';
const NEAR_AHEAD = 2;

type Sub = {
  id: number; number: number; kind: 'expo' | 'web' | 'wa'; expo_token: string | null;
  web_endpoint: string | null; web_p256dh: string | null; web_auth: string | null;
  wa_to: string | null; wa_from: string | null;
  notified_near: boolean; notified_turn: boolean; sent_ask: boolean; sent_remind: boolean; sent_lapsed: boolean;
};
type Tok = { number: number; status: string; asked_at: string | null; reminded_at: string | null; confirmed_at: string | null };
type Flags = Partial<Pick<Sub, 'notified_near' | 'notified_turn' | 'sent_ask' | 'sent_remind' | 'sent_lapsed'>>;

Deno.serve(async req => {
  const secret = Deno.env.get('WEBHOOK_SECRET');
  if (!secret || req.headers.get('x-webhook-secret') !== secret) return new Response('Forbidden', { status: 403 });
  const body = await req.json().catch(() => null);
  const queueId: string | undefined = body?.record?.queue_id;
  const day: string | undefined = body?.record?.day;
  if (!queueId || !day) return new Response('No queue in payload', { status: 400 });

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const [{ data: queue }, { data: tokens }, { data: subs }] = await Promise.all([
    db.from('queues').select('name, code, confirm_ahead, confirm_minutes, places(name, slug)').eq('id', queueId).maybeSingle(),
    db.from('tokens').select('number,status,asked_at,reminded_at,confirmed_at').eq('queue_id', queueId).eq('day', day),
    db.from('push_subscriptions').select('*').eq('queue_id', queueId).eq('day', day)
      .or('notified_turn.eq.false,sent_ask.eq.false,sent_remind.eq.false,sent_lapsed.eq.false'),
  ]);
  if (!subs?.length || !tokens) return new Response('Nothing to send');

  const place = Array.isArray(queue?.places) ? queue?.places[0] : queue?.places;
  const title = place?.name ? `${place.name}${queue?.name && queue.name !== 'General' ? ' · ' + queue.name : ''}` : 'myQueue';
  const confirmOn = (queue?.confirm_ahead ?? 0) > 0;
  const minutes = queue?.confirm_minutes ?? 5;
  const all = tokens as Tok[];
  const waiting = all.filter(t => t.status === 'waiting').map(t => t.number).sort((a, b) => a - b);
  const serving = all.find(t => t.status === 'serving')?.number;
  const webBase = (Deno.env.get('WEB_URL') ?? '').replace(/\/$/, '');

  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY'), vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
  if (vapidPublic && vapidPrivate) webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') ?? 'mailto:support@example.com', vapidPublic, vapidPrivate);

  const expoMessages: { to: string; title: string; body: string; sound: string; channelId: string; data: Record<string, unknown> }[] = [];
  const expoSubIds: number[] = [];
  const updates: { id: number; flags: Flags }[] = [];
  const dead: number[] = [];

  for (const s of subs as Sub[]) {
    const mine = all.find(t => t.number === s.number);
    if (!mine || mine.status === 'done' || mine.status === 'cancelled' || mine.status === 'skipped') continue;
    const ahead = waiting.filter(n => n < s.number).length + (serving ? 1 : 0);
    const n = s.number;
    const path = place?.slug && queue?.code ? `/q/${place.slug}/${queue.code}?t=${n}` : '/';
    const link = webBase ? webBase + path : '';
    let text: string | null = null;
    let wa: WaMessage | null = null;
    const flags: Flags = {};
    if (mine.status === 'serving' && !s.notified_turn) {
      text = `Token ${n}: it is your turn. Please go in now. మీ వంతు వచ్చింది.`;
      Object.assign(flags, { notified_turn: true, notified_near: true, sent_ask: true, sent_remind: true });
    } else if (mine.status === 'lapsed' && !s.sent_lapsed) {
      text = `Token ${n} was cancelled because it was not confirmed. To go in right after the person inside now, ${s.kind === 'wa' ? 'tap Back in line' : 'open myQueue and tap Turn my token back on'}. నిర్ధారించనందున టోకెన్ రద్దయింది.`;
      wa = { text, buttons: [{ id: `back:${queueId}:${n}`, title: 'Back in line' }] };
      flags.sent_lapsed = true;
    } else if (mine.status === 'waiting' && confirmOn && !mine.confirmed_at && mine.reminded_at && !s.sent_remind) {
      text = `Reminder, token ${n}: please confirm you are coming within ${minutes} minutes, or the token will be cancelled. దయచేసి ${minutes} నిమిషాల్లో నిర్ధారించండి.`;
      flags.sent_remind = true; flags.sent_ask = true;
    } else if (mine.status === 'waiting' && confirmOn && !mine.confirmed_at && mine.asked_at && !s.sent_ask) {
      text = `Token ${n}: ${ahead === 0 ? 'you are next' : `${ahead} ahead of you`}. Please confirm you are coming within ${minutes} minutes. మీరు వస్తున్నారని నిర్ధారించండి.`;
      flags.sent_ask = true; flags.notified_near = true;
    } else if (mine.status === 'waiting' && !confirmOn && ahead <= NEAR_AHEAD && !s.notified_near) {
      text = `Token ${n}: ${ahead === 0 ? 'you are next' : `${ahead} ahead of you`}. Please come back now. మీ వంతు దగ్గరలో ఉంది.`;
      flags.notified_near = true;
    }
    if (!text) continue;
    if ((flags.sent_ask || flags.sent_remind) && !flags.notified_turn && !wa) {
      wa = { text: link ? `${text}\nLive: ${link}` : text, buttons: [{ id: `confirm:${queueId}:${n}`, title: "I'm coming" }] };
    }
    updates.push({ id: s.id, flags });
    const data = { slug: place?.slug, code: queue?.code, queueId, number: n, url: path };
    if (s.kind === 'expo' && s.expo_token) {
      expoMessages.push({ to: s.expo_token, title, body: text, sound: 'default', channelId: 'queue', data });
      expoSubIds.push(s.id);
    } else if (s.kind === 'web' && s.web_endpoint && vapidPublic && vapidPrivate) {
      try {
        await webpush.sendNotification(
          { endpoint: s.web_endpoint, keys: { p256dh: s.web_p256dh!, auth: s.web_auth! } },
          JSON.stringify({ title, body: text, data }), { TTL: 600, urgency: 'high' });
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) dead.push(s.id); // browser subscription expired
        else console.error('web push failed', code);
      }
    } else if (s.kind === 'wa' && s.wa_to && s.wa_from) {
      await sendWhatsApp(s.wa_from, s.wa_to, wa ?? { text: link && !flags.sent_lapsed ? `${text}\nLive: ${link}` : text });
    }
  }

  for (let i = 0; i < expoMessages.length; i += 100) {
    const batch = expoMessages.slice(i, i + 100);
    const res = await fetch(EXPO_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(batch) });
    const json = await res.json().catch(() => null) as { data?: { status: string; details?: { error?: string } }[] } | null;
    json?.data?.forEach((ticket, j) => {
      if (ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') dead.push(expoSubIds[i + j]);
    });
  }

  for (const u of updates) await db.from('push_subscriptions').update(u.flags).eq('id', u.id);
  if (dead.length) await db.from('push_subscriptions').delete().in('id', dead);
  return new Response(`Sent ${updates.length}, removed ${dead.length}`);
});
