import test from 'node:test';
import assert from 'node:assert/strict';
import { handoff } from '../site/snow-princess.js';

const date = '2027-01-01';
const generated = '2026-12-31T17:30:00Z';
const area = {
  name: 'Crystal', bands: { ski: 6100 },
  days: [{ date, blocked: true, wx: { vis: { whiteout: 56 }, snowRange: [88, 99] } }],
  halves: [{ date: '2026-12-31', night: { snow: 0 } }, { date, day: { snow: 4 }, night: { snow: 90 } }],
  observations: [{ text: 'NEVER_INCLUDE' }], nwac: { bottomLine: 'NEVER_INCLUDE' }
};
const opts = { feed: { generated }, now: Date.parse(generated), zones: [area], date, focus: 2, en: true };

test('Snow Princess keeps the previous night distinct from day, preserving zero and access flags', () => {
  const q = handoff(opts);
  assert.match(q, /first chair/);
  assert.match(q, /prior 18-06 0in, 06-18 4in/);
  assert.match(q, /whiteout 56% of hours/);
  assert.match(q, /CLOSED/);
  assert.doesNotMatch(q, /NEVER_INCLUDE|90in|88|undefined|null/);
});

test('Snow Princess drops expired, future or absent snapshots and never substitutes another day', () => {
  for (const now of [opts.now + 13 * 3600000, opts.now - 3600000, NaN]) {
    const q = handoff({ ...opts, now });
    assert.match(q, /stale snapshot/);
    assert.doesNotMatch(q, /56%|4in/);
  }
  assert.match(handoff({ ...opts, date: '2027-01-02' }), /no forecast/);
  assert.equal(handoff({ ...opts, zones: [] }), '');
});

test('Snow Princess limits NA to matched calendar ensembles and checks their separate timestamps', () => {
  const z = { name: 'Whistler', ensAt: generated, skiFt: 6000, ens: [{ date, p10: 1, p50: 3, p90: 6 }] };
  const a = { ...opts, zones: [z], na: true, en: false, focus: 0 };
  assert.match(handoff(a), /雪质[\s\S]*na.json[\s\S]+calendar day P10\/50\/90 1\/3\/6in/);
  z.ensAt = '2026-12-29T12:00:00Z';
  assert.doesNotMatch(handoff(a), /1\/3\/6in/);
});
