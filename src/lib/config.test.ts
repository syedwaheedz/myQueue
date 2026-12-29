import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLink, joinLink, queueLink, placeDayLink } from './config.ts';

test('reads join, queue and place links', () => {
  assert.deepEqual(parseLink(joinLink('rao-clinic', 'main')), { kind: 'join', slug: 'rao-clinic', code: 'main' });
  assert.deepEqual(parseLink(queueLink('rao-clinic', 'lab', 12)), { kind: 'queue', slug: 'rao-clinic', code: 'lab', token: 12 });
  assert.deepEqual(parseLink('https://x.in/p/Rao-Clinic'), { kind: 'place', slug: 'rao-clinic' });
  assert.deepEqual(parseLink('rao-clinic'), { kind: 'place', slug: 'rao-clinic' });
});

test('older one-queue links go to the main queue', () => {
  assert.deepEqual(parseLink('https://x.in/q/rao-clinic?t=7'), { kind: 'queue', slug: 'rao-clinic', code: 'main', token: 7 });
});

test('rejects other text', () => {
  assert.equal(parseLink('hello world'), null);
  assert.equal(parseLink('https://x.in/j/ab/main'), null);
});

test("today's code travels with join and place links", () => {
  assert.deepEqual(parseLink(joinLink('rao-clinic', 'main', '3fa9c01b2e')), { kind: 'join', slug: 'rao-clinic', code: 'main', day: '3fa9c01b2e' });
  assert.deepEqual(parseLink(placeDayLink('rao-clinic', '3fa9c01b2e')), { kind: 'place', slug: 'rao-clinic', day: '3fa9c01b2e' });
});
