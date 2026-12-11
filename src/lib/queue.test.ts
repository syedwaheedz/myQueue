import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, issue, callNext, recall, setPause, summariseFor, isNear, waNumber, indiaToday, rollDay } from './queue.ts';

const clinic = { avgMinutes: 8 };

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
