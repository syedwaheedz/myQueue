import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, type Session, type Store } from './bot.ts';

function fakeStore(queueCount = 1) {
  const sessions = new Map<string, Session>();
  const booked: { queueId: string; name: string; phone: string; number: number; status: string }[] = [];
  const subs: string[] = [];
  const place = { id: 'p1', slug: 'rao-clinic', name: 'Rao Clinic' };
  const queues = [{ id: 'q1', code: 'main', name: 'Doctor', paused: false, waiting: 4, current: 9 },
    { id: 'q2', code: 'lab', name: 'Lab tests', paused: false, waiting: 1, current: 2 }].slice(0, queueCount);
  const store: Store = {
    async placeBySlug(s) { return s === place.slug ? place : null; },
    async placeById(id) { return id === place.id ? place : null; },
    async bookableQueues() { return queues; },
    async getSession(w) { return sessions.get(w) ?? null; },
    async saveSession(s) { sessions.set(s.waId, s); },
    async clearSession(w) { sessions.delete(w); },
    async book(queueId, name, phone) {
      const had = booked.find(b => b.phone === phone && b.queueId === queueId && b.status === 'waiting');
      if (had) return { number: had.number, existing: true };
      const number = 14 + booked.length;
      booked.push({ queueId, name, phone, number, status: 'waiting' });
      return { number, existing: false };
    },
    async cancel(queueId, phone) { const b = booked.find(x => x.queueId === queueId && x.phone === phone && x.status === 'waiting'); if (!b) return null; b.status = 'cancelled'; return b.number; },
    async confirm(_q, n) { return booked.some(b => b.number === n && b.status === 'waiting'); },
    async reenable(queueId, phone) { const b = booked.find(x => x.queueId === queueId && x.phone === phone && x.status === 'lapsed'); if (!b) return null; b.status = 'waiting'; return b.number; },
    async myTokens(phone) { return booked.filter(b => b.phone === phone).map(b => ({ queueId: b.queueId, queueName: 'Doctor', placeName: place.name, placeSlug: place.slug, code: 'main', number: b.number, status: b.status, ahead: 3 })); },
    async subscribe(q, n, to, from) { subs.push(`${q}:${n}:${to}:${from}`); },
  };
  return { store, booked, subs, sessions };
}
const links = { queueLink: (s: string, c: string, n: number) => `https://myq.example/q/${s}/${c}?t=${n}` };
const from = '919849012345', phoneNumberId = '1234567890';

test('books a token in three messages', async () => {
  const { store, booked, subs } = fakeStore();
  let out = await handle(store, { from, phoneNumberId, text: 'BOOK rao-clinic' }, links);
  assert.match(out[0].text, /patient's name/);
  out = await handle(store, { from, phoneNumberId, text: 'Lakshmi' }, links);
  assert.deepEqual(out[0].buttons?.map(b => b.id), ['book', 'stop']);
  out = await handle(store, { from, phoneNumberId, buttonId: 'book' }, links);
  assert.match(out[0].text, /Booked: token 14 at Rao Clinic, Doctor/);
  assert.match(out[0].text, /https:\/\/myq\.example\/q\/rao-clinic\/main\?t=14/);
  assert.equal(booked[0].name, 'Lakshmi');
  assert.deepEqual(subs, [`q1:14:${from}:${phoneNumberId}`], 'the phone gets the confirm alerts');
});

test('asks for a section when there are several', async () => {
  const { store, sessions } = fakeStore(2);
  const out = await handle(store, { from, phoneNumberId, text: 'book RAO-CLINIC' }, links);
  assert.deepEqual(out[0].list?.rows.map(r => r.id), ['queue:q1', 'queue:q2']);
  await handle(store, { from, phoneNumberId, listId: 'queue:q2' }, links);
  assert.equal(sessions.get(from)?.queueId, 'q2');
});

test('confirm and back-in-line buttons', async () => {
  const { store, booked } = fakeStore();
  booked.push({ queueId: 'q1', name: 'A', phone: from, number: 20, status: 'waiting' });
  assert.match((await handle(store, { from, phoneNumberId, buttonId: 'confirm:q1:20' }, links))[0].text, /confirmed/);
  booked[0].status = 'lapsed';
  assert.match((await handle(store, { from, phoneNumberId, buttonId: 'back:q1:20' }, links))[0].text, /back on/);
  assert.equal(booked[0].status, 'waiting');
});

test('status, cancel and help', async () => {
  const { store, booked } = fakeStore();
  assert.match((await handle(store, { from, phoneNumberId, text: 'hi' }, links))[0].text, /BOOK/);
  assert.match((await handle(store, { from, phoneNumberId, text: 'BOOK nowhere' }, links))[0].text, /could not find/);
  booked.push({ queueId: 'q1', name: 'A', phone: from, number: 21, status: 'waiting' });
  assert.match((await handle(store, { from, phoneNumberId, text: 'status' }, links))[0].text, /token 21, 3 ahead/);
  assert.match((await handle(store, { from, phoneNumberId, text: 'CANCEL' }, links))[0].text, /Cancelled: Rao Clinic token 21/);
});
