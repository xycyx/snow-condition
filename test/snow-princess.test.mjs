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

test('Snow Princess answers today from measured recap after the board moved to tomorrow, and points to the remote workflow', () => {
  const z = { ...area, recap: [{ date: '2026-12-31', snowIn: 15.6, slr: 11.8, tMinF: 23, tMaxF: 31, gustMax: 40 }],
    nwacStations: [{ name: 'Green Valley', snow24In: 7, snowElev: 5940, time: '2026-12-31T16:00:00Z', text: 'NEVER_INCLUDE' }] };
  const q = handoff({ ...opts, zones: [z], date: '2026-12-31' });
  assert.match(q, /so far .*snow 15.6in.*Green Valley 7in\/24h at 5940ft/);
  assert.match(q, /snow-princess\/SKILL\.md/);
  assert.doesNotMatch(q, /\.zip|NEVER_INCLUDE/);
});

test('Snow Princess avalanche question gives danger by elevation and the bulletin problems; all zones; no safety disclaimer line', () => {
  const z = { ...area, days: [{ ...area.days[0], danger: { atl: 3, ntl: 3, btl: 2 } }],
    nwac: { zone: 'West Slopes South', expires: '2027-01-02T02:00:00Z', link: 'https://nwac.us/x', problems: [{ name: 'Storm Slab', likelihood: 'likely', size: ['1', '2'], elev: ['upper'], aspects: ['north upper'] }] } };
  const q = handoff({ ...opts, zones: [z, { ...z, name: 'Stevens' }], focus: 8, all: true });
  assert.match(q, /avalanche forecast/);
  assert.match(q, /3 Considerable \/ 3 Considerable \/ 2 Moderate/);
  assert.match(q, /Storm Slab \(likely, size 1-2, upper, 1 of 24/);
  assert.match(q, /all Washington zones/);
  assert.match(q, /Stevens/);
  assert.doesNotMatch(q, /safety calls|NEVER_INCLUDE/);
  const n = handoff({ ...opts, zones: [z, z], na: true, all: true, focus: 8 });
  assert.match(n, /All 2 zones: read .*na\.json/);
  assert.match(handoff({ ...opts, zones: [z], focus: 8, date: '2027-01-02', feed: { generated }, now: Date.parse(generated) }), /not in this snapshot/);
});
