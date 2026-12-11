// Sends "almost your turn" and "your turn" alerts when a queue moves.
// Called by a Database Webhook on UPDATE of public.queue_state (see README).
// Secrets: WEBHOOK_SECRET (also sent by the webhook as the x-webhook-secret header),
// VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT for browser alerts.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const EXPO_URL = 'https://exp.host/--/api/v2/push/send';
const NEAR_AHEAD = 2;

type Sub = {
  id: number; number: number; kind: 'expo' | 'web'; expo_token: string | null;
  web_endpoint: string | null; web_p256dh: string | null; web_auth: string | null;
  notified_near: boolean; notified_turn: boolean;
};

Deno.serve(async req => {
  const secret = Deno.env.get('WEBHOOK_SECRET');
  if (!secret || req.headers.get('x-webhook-secret') !== secret) return new Response('Forbidden', { status: 403 });
  const body = await req.json().catch(() => null);
  const queueId: string | undefined = body?.record?.queue_id;
  const day: string | undefined = body?.record?.day;
  if (!queueId || !day) return new Response('No queue in payload', { status: 400 });

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const [{ data: queue }, { data: tokens }, { data: subs }] = await Promise.all([
    db.from('queues').select('name, code, places(name, slug)').eq('id', queueId).maybeSingle(),
    db.from('tokens').select('number,status').eq('queue_id', queueId).eq('day', day),
    db.from('push_subscriptions').select('*').eq('queue_id', queueId).eq('day', day)
      .or('notified_near.eq.false,notified_turn.eq.false'),
  ]);
  if (!subs?.length || !tokens) return new Response('Nothing to send');

  const place = Array.isArray(queue?.places) ? queue?.places[0] : queue?.places;
  const title = place?.name ? `${place.name}${queue?.name && queue.name !== 'General' ? ' · ' + queue.name : ''}` : 'myQueue';
  const waiting = tokens.filter(t => t.status === 'waiting').map(t => t.number).sort((a, b) => a - b);
  const serving = tokens.find(t => t.status === 'serving')?.number;

  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY'), vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
  if (vapidPublic && vapidPrivate) webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') ?? 'mailto:support@example.com', vapidPublic, vapidPrivate);

  const expoMessages: { to: string; title: string; body: string; sound: string; channelId: string; data: Record<string, unknown> }[] = [];
  const expoSubIds: number[] = [];
  const updates: { id: number; notified_near?: boolean; notified_turn?: boolean }[] = [];
  const dead: number[] = [];

  for (const s of subs as Sub[]) {
    const mine = tokens.find(t => t.number === s.number);
    if (!mine || mine.status === 'done' || mine.status === 'cancelled') continue;
    const ahead = waiting.filter(n => n < s.number).length + (serving ? 1 : 0);
    let text: string | null = null;
    const u: (typeof updates)[number] = { id: s.id };
    if (mine.status === 'serving' && !s.notified_turn) {
      text = `Token ${s.number}: it is your turn. Please go in now. మీ వంతు వచ్చింది.`;
      u.notified_turn = true; u.notified_near = true;
    } else if (mine.status === 'waiting' && ahead <= NEAR_AHEAD && !s.notified_near) {
      text = `Token ${s.number}: ${ahead === 0 ? 'you are next' : `${ahead} ahead of you`}. Please come back now. మీ వంతు దగ్గరలో ఉంది.`;
      u.notified_near = true;
    }
    if (!text) continue;
    updates.push(u);
    const data = { slug: place?.slug, code: queue?.code, queueId, number: s.number, url: place?.slug && queue?.code ? `/q/${place.slug}/${queue.code}?t=${s.number}` : '/' };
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

  for (const u of updates) {
    const { id, ...flags } = u;
    await db.from('push_subscriptions').update(flags).eq('id', id);
  }
  if (dead.length) await db.from('push_subscriptions').delete().in('id', dead);
  return new Response(`Sent ${updates.length}, removed ${dead.length}`);
});
