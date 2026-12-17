import { test } from 'node:test';
import assert from 'node:assert/strict';
import { naSafety, naSki } from '../scripts/na-index.mjs';

test('naSafety: bands use the Washington weights, a single level maps directly', () => {
  assert.equal(naSafety({ btl: 1, ntl: 2, atl: 3 }), 60);
  assert.equal(naSafety({ level: 2 }), 72);
  assert.equal(naSafety(null), null);
  assert.equal(naSafety({ level: -1 }), null);
});

test('naSki: light new snow beats rain, wind takes points off', () => {
  const Z = { skiFt: 8000, topFt: 9500 };
  const powder = naSki({ p50: 8 }, { p50: 8, slr: 16, wind: { p50: 10 }, sky: { p50: 95 } }, Z);
  const rain = naSki({ p50: 0 }, { p50: 0.2, rain: 0.6, pRain: 80, water: 0.7, snowLevel: { p50: 9000 } }, Z);
  const windy = naSki({ p50: 8 }, { p50: 8, slr: 16, wind: { p50: 45 }, sky: { p50: 95 } }, Z);
  assert.ok(powder.ski > 75, `powder ${powder.ski}`);
  assert.ok(rain.ski < 40, `rain ${rain.ski}`);
  assert.ok(windy.ski < powder.ski);
  assert.equal(powder.newIn, 8);
});
