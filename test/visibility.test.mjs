import test from 'node:test';
import assert from 'node:assert/strict';
import { visibilitySeries } from '../scripts/models.mjs';
import { visBlend } from '../scripts/lib.mjs';
import { slrEstimate } from '../scripts/lib.mjs';

const H = 3600e3;
const mk = ({ rh, snow = 0, gust = 10, cc = 100, vis, pr = 0, low }) => {
  const t = Array.from({ length: 30 }, (_, i) => i * H);
  const h = { relative_humidity_850hPa_x: t.map(() => rh), relative_humidity_700hPa_x: t.map(() => rh), cloud_cover_x: t.map(() => cc), visibility_x: t.map(() => vis ?? null),
    precipitation_x: t.map(() => pr), cloud_cover_low_x: t.map(() => low ?? null) };
  return visibilitySeries({ t, elevFt: 5500, snow: t.map(e => ({ start: e - H, end: e, value: snow })), h, id: 'x', gust: t.map(() => gust), temp: t.map(() => 25) }).map(p => p.value);
};

test('visibility: in cloud with snow is a whiteout, in cloud alone is poor, overcast below cloud is flat light', () => {
  assert.equal(mk({ rh: 98, snow: 0.4 }).at(-1), 3);
  assert.equal(mk({ rh: 98 }).at(-1), 2);
  assert.equal(mk({ rh: 80 }).at(-1), 1);
  assert.equal(mk({ rh: 60, cc: 30 }).at(-1), 0);
  assert.equal(mk({ rh: 80, snow: 0.1, gust: 40 }).at(-1), 2); // blowing snow after 3″ in 24 h
  assert.equal(mk({ rh: null, cc: 30, vis: 300 }).at(-1), 3); // visibility only: under 400 m
  // Crystal, 2026-12-18: snowing all day in cloud at 86–94 % RH; models rarely reach 95 % in a grid cell.
  assert.equal(mk({ rh: 91 }).at(-1), 2);
  assert.equal(mk({ rh: 86, pr: 1, low: 100 }).at(-1), 2);      // precipitating under low cloud
  assert.equal(mk({ rh: 86, pr: 1, low: 100, snow: 0.35 }).at(-1), 3);
  assert.equal(mk({ rh: 86, pr: 1, low: 20, cc: 90 }).at(-1), 1); // rain/snow from higher cloud, below it: flat
});

test('visibility blend: median across models, index and level', () => {
  const v = visBlend([{ poor: 100, whiteout: 80, flat: 100 }, { poor: 90, whiteout: 60, flat: 100 }, { poor: 20, whiteout: 0, flat: 100 }]);
  assert.equal(v.level, 'whiteout');
  assert.equal(v.index, Math.round(100 - 45 - 21 - 1.5));
  assert.equal(visBlend([{ poor: 0, whiteout: 0, flat: 10 }]).level, 'good');
});

test('station SLR: loose bounds lean on temperature, tight bounds keep the measurement', () => {
  assert.equal(slrEstimate({ snowIn: 4, sweIn: 0.2, tempF: 31 }).slr, 10); // SNOTEL 4″/0.2″ at 31 °F: not 20:1
  const big = slrEstimate({ snowIn: 12, sweIn: 1, tempF: 28 });
  assert.equal(big.src, 'obs'); assert.equal(big.slr, 12);
});

import { npsGate } from '../scripts/lib.mjs';
test('NPS gate: dated and undated closures', () => {
  const g = npsGate(['Paradise Road Status: Gate closed at Longmire, projected to remain closed',
    'The road is open to Longmire. The gate at Longmire to Paradise is closed for the night to support public safety and is NOT projected to open tomorrow, Thursday 12-17-2026'], '2026-12-17T03:19:00Z');
  assert.deepEqual([...g.closed].sort(), ['2026-12-16', '2026-12-17']);
  assert.match(g.note, /12\/17/);
  assert.equal(npsGate(['Nisqually Entrance to Longmire OPEN'], '2026-12-17T03:19:00Z').closed.size, 0);
});
