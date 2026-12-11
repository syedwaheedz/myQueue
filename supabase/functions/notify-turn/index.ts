// Supabase Edge Function: sends "almost your turn" and "your turn" push alerts.
// Called by a Database Webhook on UPDATE of public.queue_state (see README).
// Needs secrets: WEBHOOK_SECRET (same value as the webhook's x-webhook-secret header).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient } from 'npm:@supabase/supabase-js@2';

type Sub = { id: number; number: number; expo_token: string; notified_near: boolean; notified_turn: boolean };

Deno.serve(async req => {
  if (req.headers.get('x-webhook-secret') !== Deno.env.get('WEBHOOK_SECRET')) {
    return new Response('forbidden', { status: 403 });
  }
  const payload = await req.json();
  const q = payload?.record;
  if (!q?.clinic_id) return new Response('no record', { status: 400 });

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const [{ data: clinic }, { data: tokens }, { data: subs }] = await Promise.all([
    db.from('clinics').select('name').eq('id', q.clinic_id).single(),
    db.from('tokens').select('number,status').eq('clinic_id', q.clinic_id).eq('day', q.day),
    db.from('push_subscriptions').select('id,number,expo_token,notified_near,notified_turn')
      .eq('clinic_id', q.clinic_id).eq('day', q.day).eq('notified_turn', false),
  ]);
  if (!tokens || !subs?.length) return new Response('nothing to send');

  const waiting = tokens.filter(t => t.status === 'waiting').map(t => t.number);
  const serving = tokens.find(t => t.status === 'serving')?.number ?? null;
  const name = clinic?.name ?? 'Clinic';
  const messages: Record<string, unknown>[] = [];
  const turnIds: number[] = [];
  const nearIds: number[] = [];

  for (const s of subs as Sub[]) {
    if (s.number === serving) {
      turnIds.push(s.id);
      messages.push({ to: s.expo_token, sound: 'default', priority: 'high', title: `${name}: token ${s.number}`,
        body: 'It is your turn. Please go in. / మీ వంతు వచ్చింది.' });
    } else if (!s.notified_near && waiting.includes(s.number)) {
      const ahead = waiting.filter(n => n < s.number).length + (serving ? 1 : 0);
      if (ahead <= 2) {
        nearIds.push(s.id);
        messages.push({ to: s.expo_token, sound: 'default', priority: 'high', title: `${name}: token ${s.number}`,
          body: `${ahead} ahead of you. Please come back now. / మీ ముందు ${ahead} మంది.` });
      }
    }
  }

  for (let i = 0; i < messages.length; i += 100) {
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(messages.slice(i, i + 100)),
    });
    if (!res.ok) console.error('Expo push failed', res.status, await res.text());
  }
  if (turnIds.length) await db.from('push_subscriptions').update({ notified_turn: true, notified_near: true }).in('id', turnIds);
  if (nearIds.length) await db.from('push_subscriptions').update({ notified_near: true }).in('id', nearIds);
  return new Response(`sent ${messages.length}`);
});
