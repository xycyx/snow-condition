import test from 'node:test';
import assert from 'node:assert/strict';
import { omWeight } from '../scripts/om-weight.mjs';
import { ensembleUrl, ensExtrasUrl } from '../scripts/ensemble.mjs';

test('omWeight: the examples on the Open-Meteo pricing page', () => {
  const v = n => Array.from({ length: n }, (_, i) => `v${i}`).join(',');
  assert.equal(omWeight(`https://api.open-meteo.com/v1/forecast?latitude=1&longitude=1&hourly=${v(15)}&forecast_days=14`), 1.5);
  assert.equal(omWeight(`https://api.open-meteo.com/v1/forecast?latitude=1&longitude=1&hourly=${v(15)}&forecast_days=28`), 3);
  assert.equal(omWeight('https://api.open-meteo.com/v1/forecast?latitude=1,2&longitude=1,2&hourly=temperature_2m'), 2);
});

test('omWeight: ensembles count every member', () => {
  // 8 variables × (51 + 31) members / 10 × 17 / 14 days
  assert.ok(Math.abs(omWeight(ensembleUrl(1, 1, 1000, 'auto') + '&past_days=1') - 8 * 82 / 10 * 17 / 14) < 1e-9);
  assert.ok(Math.abs(omWeight(ensExtrasUrl([1, 2], [1, 2], [1000, 1000], 'auto')) - 2 * 9 * 51 / 10 * 16 / 14) < 1e-9);
});
