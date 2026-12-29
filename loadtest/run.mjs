// Load test for a live myQueue project.
//
// Pretends to be a few busy clinics at once: a desk that gives out tokens and calls
// the next person, and many phones and display boards that watch the queue live,
// exactly the way the app does (listen for changes on queue_state, then read the
// queue again, plus a read every 60 seconds). It measures how fast each step is and
// how many screens heard about each change, then removes everything it made.
//
// Run by .github/workflows/load-test.yml. Needs SUPABASE_URL, SUPABASE_ANON_KEY and
// SUPABASE_SERVICE_KEY. Settings: CLINICS, SCREENS, MINUTES, MOVE_SECONDS.

import { createClient } from '@supabase/supabase-js';
import { appendFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const env = process.env;
const URL = env.SUPABASE_URL;
const ANON = env.SUPABASE_ANON_KEY;
const SERVICE = env.SUPABASE_SERVICE_KEY;
const int = (v, d, lo, hi) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const CLINICS = int(env.CLINICS, 3, 1, 10);
const SCREENS = int(env.SCREENS, 45, 1, 180);
const MINUTES = int(env.MINUTES, 10, 1, 30);
const MOVE_SECONDS = int(env.MOVE_SECONDS, 10, 2, 300);
const POLL_MS = 60_000; // the app reads the queue again every minute
const MAX_CONNECTIONS = 190; // the free plan allows 200 live connections at once

const EMAIL_DOMAIN = 'example.com';
const PREFIX = 'loadtest-';
const runId = randomBytes(3).toString('hex');
const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const now = () => performance.now();

// Measurements ------------------------------------------------------------------------

const stats = new Map();
const stat = name => {
  if (!stats.has(name)) stats.set(name, { ms: [], errors: 0, samples: new Set() });
  return stats.get(name);
};
const record = (name, ms) => stat(name).ms.push(ms);
const fail = (name, e) => {
  const s = stat(name);
  s.errors++;
  if (s.samples.size < 3) s.samples.add(String(e?.message ?? e).slice(0, 160));
};
// Runs one request; supabase-js returns { data, error } instead of throwing
async function timed(name, fn) {
  const t0 = now();
  try {
    const r = await fn();
    if (r?.error) throw r.error;
    record(name, now() - t0);
    return r?.data ?? r;
  } catch (e) {
    fail(name, e);
    return undefined;
  }
}
const pct = (arr, p) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
const fmt = ms => (ms == null ? '-' : ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`);

// Clean up --------------------------------------------------------------------------------

async function sweep(admin) {
  // Removes anything an earlier run left behind (for example if it was cancelled)
  await admin.from('places').delete().like('slug', `${PREFIX}%`);
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error || !data?.users?.length) break;
    for (const u of data.users) {
      if (u.email?.startsWith(PREFIX) && u.email.endsWith(`@${EMAIL_DOMAIN}`)) await admin.auth.admin.deleteUser(u.id);
    }
    if (data.users.length < 200) break;
  }
}

// One phone or display board ------------------------------------------------------------

function makeScreen(clinic, asStaff, client) {
  const sb = client ?? createClient(URL, ANON, opts);
  const screen = { sb, channel: null, prev: null, timer: null, connected: false, failed: false };

  async function refresh() {
    const t0 = now();
    const q = await timed('Read queue (state)', () =>
      sb.from('queue_state').select('*').eq('queue_id', clinic.queueId).maybeSingle());
    if (!q) return null;
    const ok = asStaff
      ? await timed('Read queue (desk list)', () =>
          sb.from('tokens').select('number,status,patient_name,phone,called_at,source').eq('queue_id', clinic.queueId).eq('day', q.day))
      : await timed('Read queue (public list)', () =>
          sb.from('public_tokens').select('number,status').eq('queue_id', clinic.queueId).eq('day', q.day));
    if (!ok) return null;
    record('Full screen refresh', now() - t0);
    return q;
  }

  async function onChange(payload) {
    const received = now();
    const row = payload?.new;
    if (row && screen.prev) {
      let key = null;
      if (row.last_issued !== screen.prev.last_issued) key = `i${row.last_issued}`;
      else if (row.current_number !== screen.prev.current_number) key = `c${row.current_number}`;
      // The notice can arrive before the desk's own request has returned
      const busy = clinic.inflight && key && clinic.inflight.kind === key[0] ? clinic.inflight.t0 : null;
      const sent = key ? clinic.sent.get(key) ?? busy : null;
      if (sent != null) {
        if (!asStaff) clinic.heard.set(key, (clinic.heard.get(key) ?? 0) + 1);
        record('Change reaches the screen', received - sent);
        const done = await refresh();
        if (done) record('Change shows on the screen', now() - sent);
      } else {
        await refresh();
      }
    } else {
      await refresh();
    }
    if (row) screen.prev = { last_issued: row.last_issued, current_number: row.current_number };
  }

  screen.start = () =>
    new Promise(resolve => {
      const t0 = now();
      let settled = false;
      const settle = () => { if (!settled) { settled = true; resolve(); } };
      screen.channel = sb
        .channel(`queue-${clinic.queueId}-${randomBytes(4).toString('hex')}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'queue_state', filter: `queue_id=eq.${clinic.queueId}` },
          p => { onChange(p).catch(e => fail('Screen update', e)); })
        .subscribe((status, err) => {
          if (status === 'SUBSCRIBED') {
            if (!screen.connected) record('Connect a screen', now() - t0);
            screen.connected = true;
            settle();
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            if (!screen.connected) { screen.failed = true; fail('Connect a screen', err ?? status); }
            else fail('Live connection dropped', err ?? status);
            settle();
          }
        });
      setTimeout(() => { if (!screen.connected) { screen.failed = true; fail('Connect a screen', 'no answer in 30 s'); } settle(); }, 30_000);
    }).then(async () => {
      const q = await refresh();
      if (q) screen.prev = { last_issued: q.last_issued, current_number: q.current_number };
      screen.timer = setInterval(() => { refresh().catch(() => {}); }, POLL_MS);
    });

  screen.stop = async () => {
    clearInterval(screen.timer);
    if (screen.channel) await sb.removeChannel(screen.channel).catch(() => {});
  };
  return screen;
}

// The run ------------------------------------------------------------------------------------

const report = { clinics: [], screens: [], leftover: undefined };

async function main() {
  if (!URL || !ANON || !SERVICE) throw new Error('SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_KEY are needed');
  const total = CLINICS * SCREENS + 1;
  if (total > MAX_CONNECTIONS) {
    throw new Error(`${CLINICS} clinics x ${SCREENS} screens needs ${total} live connections; the free plan allows 200 and the test keeps 10 spare. Lower one of them.`);
  }

  const admin = createClient(URL, SERVICE, opts);
  await sweep(admin);

  const email = `${PREFIX}${runId}@${EMAIL_DOMAIN}`;
  const password = randomBytes(24).toString('base64url');
  const desk = createClient(URL, ANON, opts);
  let userId = null;

  try {
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error) throw new Error(`Could not make the test staff account: ${created.error.message}`);
    userId = created.data.user.id;
    const signedIn = await desk.auth.signInWithPassword({ email, password });
    if (signedIn.error) throw new Error(`Could not sign in the test staff account: ${signedIn.error.message}`);

    // Pretend clinics, each with one queue
    for (let c = 1; c <= CLINICS; c++) {
      const slug = `${PREFIX}${runId}-${c}`;
      const placeId = await timed('Create a place', () =>
        desk.rpc('create_place', { p_slug: slug, p_name: `Load test clinic ${c}`, p_queue_name: 'General', p_avg_minutes: 8 }));
      if (!placeId) throw new Error(`Could not create test clinic ${c}: ${[...stat('Create a place').samples].join('; ')}`);
      const q = await desk.from('queues').select('id').eq('place_id', placeId).single();
      if (q.error) throw new Error(`Could not read test clinic ${c}: ${q.error.message}`);
      await timed('Start the day', () => desk.rpc('start_day', { p_queue: q.data.id }));
      const day = await desk.rpc('today_join_code', { p_place: placeId }); // the daily QR's code
      report.clinics.push({ n: c, slug, placeId, queueId: q.data.id, dayCode: day.data?.code ?? null, sent: new Map(), heard: new Map(), inflight: null, moves: 0 });
    }

    // A few people waiting before the screens open
    for (const clinic of report.clinics) {
      for (let i = 0; i < 5; i++) await timed('Give a token (desk)', () => desk.rpc('issue_token', { p_queue: clinic.queueId, p_name: `Test ${i + 1}` }));
    }

    // Screens join a few at a time, as people arrive
    console.log(`Opening ${CLINICS * SCREENS} screens and ${CLINICS} desk screens...`);
    for (const clinic of report.clinics) {
      report.screens.push(makeScreen(clinic, true, desk));
      for (let i = 0; i < SCREENS; i++) report.screens.push(makeScreen(clinic, false));
    }
    const starts = [];
    for (const [i, s] of report.screens.entries()) {
      starts.push(s.start());
      if (i % 10 === 9) await sleep(1000);
    }
    await Promise.all(starts);
    const connected = report.screens.filter(s => s.connected).length;
    console.log(`${connected} of ${report.screens.length} screens connected.`);

    // A few people join by scanning the code (the database allows 10 an hour per network)
    for (const clinic of report.clinics) {
      const phone = createClient(URL, ANON, opts);
      for (let i = 0; i < 3; i++) {
        await timed('Join by scanning (phone)', () => phone.rpc('join_queue', {
          p_queue: clinic.queueId, p_name: `Scan test ${i + 1}`, p_phone: null, p_device: `loadtest-${randomBytes(8).toString('hex')}`, p_code: clinic.dayCode,
        }));
      }
    }

    // The busy part: each desk gives a token and calls the next person, over and over
    console.log(`Running for ${MINUTES} minute${MINUTES === 1 ? '' : 's'}, one desk move every ${MOVE_SECONDS / 2} s per clinic...`);
    const until = Date.now() + MINUTES * 60_000;
    const desks = report.clinics.map(async (clinic, idx) => {
      await sleep((idx * MOVE_SECONDS * 1000) / CLINICS); // spread the clinics out
      let i = 0;
      while (Date.now() < until) {
        const issue = i % 2 === 0;
        // The number is known only after the call, so note the time first and file it after
        const t0 = now();
        clinic.inflight = { kind: issue ? 'i' : 'c', t0 };
        const n = issue
          ? await timed('Give a token (desk)', () => desk.rpc('issue_token', { p_queue: clinic.queueId, p_name: `Test ${i}` }))
          : await timed('Call next (desk)', () => desk.rpc('call_next', { p_queue: clinic.queueId, p_skip: false }));
        if (n != null) clinic.sent.set(`${issue ? 'i' : 'c'}${n}`, t0);
        clinic.inflight = null;
        clinic.moves++;
        i++;
        await sleep((MOVE_SECONDS * 1000) / 2);
      }
    });
    const progress = setInterval(() => {
      const heard = stat('Change reaches the screen');
      console.log(`  ${Math.round((until - Date.now()) / 1000)} s left; ${heard.ms.length} change notices received, p95 ${fmt(pct(heard.ms, 95))}`);
    }, 30_000);
    await Promise.all(desks);
    clearInterval(progress);
    await sleep(5000); // let the last notices arrive
  } finally {
    await Promise.all(report.screens.map(s => s.stop()));
    // Removes the test clinics, their tokens and the test account
    const del = await desk.rpc('delete_my_account');
    if (del.error && userId) await admin.auth.admin.deleteUser(userId).catch(() => {});
    await sweep(admin).catch(() => {});
    const left = await admin.from('places').select('id', { count: 'exact', head: true }).like('slug', `${PREFIX}%`);
    report.leftover = left.error ? null : left.count ?? 0;
  }
}

// Report -------------------------------------------------------------------------------------

function summarise(report, fatal) {
  const lines = ['## myQueue load test', ''];
  if (fatal) {
    lines.push(`**The test stopped early:** ${fatal.message}`, '');
  }
  const perClinic = report?.screens?.length ? SCREENS : 0;
  const connected = report?.screens?.filter(s => s.connected).length ?? 0;
  lines.push(`Pretend clinics: ${CLINICS}, screens watching each: ${SCREENS}, desk moves every ${MOVE_SECONDS / 2} s per clinic, for ${MINUTES} minute${MINUTES === 1 ? '' : 's'}.`);
  if (report?.screens?.length) lines.push(`Live connections: ${connected} of ${report.screens.length} connected.`);

  let expected = 0;
  let heard = 0;
  for (const c of report?.clinics ?? []) {
    for (const key of c.sent.keys()) {
      expected += perClinic; // the desk screen listens too, but is not counted
      heard += Math.min(perClinic, c.heard.get(key) ?? 0);
    }
  }
  const delivery = expected ? (heard / expected) * 100 : null;
  if (delivery != null) lines.push(`Screens that heard each change: ${delivery.toFixed(1)}% (${heard} of ${expected}).`);
  lines.push('', '| Step | Count | Errors | Typical (p50) | Slow (p95) | Slowest |', '|---|---|---|---|---|---|');
  let requests = 0;
  let errors = 0;
  for (const [name, s] of stats) {
    const isRequest = !/^(Change |Full screen|Connect|Live connection)/.test(name);
    if (isRequest) { requests += s.ms.length + s.errors; errors += s.errors; }
    lines.push(`| ${name} | ${s.ms.length} | ${s.errors} | ${fmt(pct(s.ms, 50))} | ${fmt(pct(s.ms, 95))} | ${fmt(s.ms.length ? Math.max(...s.ms) : null)} |`);
  }
  const errorRate = requests ? (errors / requests) * 100 : 0;
  lines.push('', `Database requests: ${requests}, failed: ${errors} (${errorRate.toFixed(2)}%).`);
  const samples = [...stats].filter(([, s]) => s.samples.size).map(([n, s]) => `- ${n}: ${[...s.samples].join(' / ')}`);
  if (samples.length) lines.push('', 'Errors seen:', ...samples);
  if (report.leftover === 0) lines.push('', 'Everything the test made (clinics, tokens and the test staff account) has been removed.');
  else if (report.leftover > 0) lines.push('', `**${report.leftover} test clinics are still in the database.** Running the test again removes them first.`);
  else if (report.clinics.length) lines.push('', 'I could not check that the test clinics were removed. Running the test again removes any that are left first.');

  const good = !fatal && delivery != null && delivery >= 95 && errorRate <= 2 && connected === (report?.screens?.length ?? 0);
  lines.push('', good ? '**Result: passed.**' : '**Result: needs a look** (a screen missed changes, requests failed, or screens could not connect).');
  const text = lines.join('\n');
  console.log(text);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n`);
  return good;
}

let fatal = null;
try {
  await main();
} catch (e) {
  fatal = e;
}
const ok = summarise(report, fatal);
process.exit(ok ? 0 : 1);
