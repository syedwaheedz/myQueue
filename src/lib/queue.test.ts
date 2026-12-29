import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, issue, callNext, recall, setPause, summariseFor, isNear, waNumber, indiaToday, rollDay } from './queue.ts';

const clinic = { avgMinutes: 8 }; // a queue's settings

function three() {
  let s = emptyState('2026-12-11');
  [s] = issue(s, 'Ravi', '98490 12345');
  [s] = issue(s);
  [s] = issue(s, 'Lakshmi');
  return s;
}

test('issues numbered tokens and cleans phone numbers', () => {
  const s = three();
  assert.equal(s.lastIssued, 3);
  assert.equal(s.tokens[0].phone, '9849012345');
});

test('next serves the lowest waiting token and marks the last one done', () => {
  let s = three();
  [s] = callNext(s, false, 0);
  [s] = callNext(s, false, 600_000);
  assert.deepEqual(s.tokens.map(t => t.status), ['done', 'serving', 'waiting']);
  assert.equal(s.avgSeconds, 600);
});

test('skip then recall puts the skipped patient next', () => {
  let s = three();
  [s] = callNext(s);
  [s] = callNext(s, true); // 1 skipped, 2 serving
  s = recall(s, 1);
  const [s2, n] = callNext(s);
  assert.equal(n, 1);
  assert.equal(s2.tokens[1].status, 'done');
});

test('patient view counts people ahead, including the one being seen', () => {
  let s = three();
  [s] = callNext(s);
  const m = summariseFor(s, clinic, 3);
  assert.equal(m.ahead, 2);
  assert.equal(m.waitMinutes, 16);
  assert.ok(isNear(m));
  assert.equal(summariseFor(s, clinic, 1).mine, 'serving');
  assert.equal(summariseFor(s, clinic, 9).mine, 'unknown');
});

test('gaps over an hour do not change the average', () => {
  let s = three();
  [s] = callNext(s, false, 0);
  [s] = callNext(s, false, 2 * 3600_000);
  assert.equal(s.avgSeconds, null);
});

test('pause keeps a short notice; resume clears it', () => {
  let s = setPause(three(), true, 'Doctor back at 6 PM');
  assert.equal(s.notice, 'Doctor back at 6 PM');
  s = setPause(s, false, 'x');
  assert.equal(s.notice, '');
});

test('WhatsApp numbers get the India code', () => {
  assert.equal(waNumber('98490 12345'), '919849012345');
  assert.equal(waNumber('09849012345'), '919849012345');
  assert.equal(waNumber('+91 98490 12345'), '919849012345');
});

test('India date rolls over at midnight IST, not UTC', () => {
  assert.equal(indiaToday(Date.UTC(2026, 11, 10, 18, 29)), '2026-12-10');
  assert.equal(indiaToday(Date.UTC(2026, 11, 10, 18, 31)), '2026-12-11');
  assert.equal(rollDay(three(), '2026-12-12').lastIssued, 0);
});

test('a waiting person can leave, others cannot', async () => {
  const { cancel } = await import('./queue.ts');
  let s = three();
  [s] = callNext(s, false, 0);
  let ok: boolean;
  [s, ok] = cancel(s, 1);
  assert.equal(ok, false); // already being served
  [s, ok] = cancel(s, 3);
  assert.equal(ok, true);
  assert.equal(s.tokens[2].status, 'cancelled');
  [s] = callNext(s, false, 1);
  assert.deepEqual(s.tokens.map(t => t.status), ['done', 'serving', 'cancelled']);
});

test('self-join follows the queue settings', async () => {
  const { joinProblem } = await import('./queue.ts');
  const q = { active: true, selfJoin: true, dailyLimit: 3 };
  assert.equal(joinProblem(q, emptyState(), 'Ravi'), null);
  assert.match(joinProblem(q, emptyState(), ' R ')!, /name/);
  assert.match(joinProblem({ ...q, selfJoin: false }, emptyState(), 'Ravi')!, /desk/);
  assert.match(joinProblem(q, three(), 'Ravi')!, /taken/);
  assert.match(joinProblem(q, setPause(emptyState(), true), 'Ravi')!, /paused/);
});

test('day report counts self-joins', async () => {
  const { dayStats } = await import('./queue.ts');
  let s = emptyState('2026-12-11');
  [s] = issue(s, 'A', '', 'self');
  [s] = issue(s, 'B');
  [s] = callNext(s, false, 0);
  const r = dayStats(s, 'General');
  assert.equal(r.issued, 2); assert.equal(r.served, 1); assert.equal(r.selfJoined, 1);
});

test('confirm and bring back a lapsed token', async () => {
  const { confirmToken, formatDay } = await import('./queue.ts');
  let s = emptyState('2026-12-29');
  [s] = issue(s, 'A'); [s] = issue(s, 'B'); [s] = issue(s, 'C');
  [s] = callNext(s); // 1 inside
  let ok: boolean;
  [s, ok] = confirmToken(s, 2);
  assert.ok(ok);
  assert.equal(s.tokens.find(t => t.number === 2)!.confirm, 'confirmed');
  s = { ...s, tokens: s.tokens.map(t => (t.number === 2 ? { ...t, status: 'lapsed' as const } : t)) };
  assert.equal(summariseFor(s, clinic, 3).ahead, 1, 'a lapsed token does not count as ahead');
  s = recall(s, 2);
  const [, n] = callNext(s);
  assert.equal(n, 2, 'a token brought back goes in right after the person inside');
  assert.equal(formatDay('2026-12-29'), 'Tue 29 Dec 2026');
});
