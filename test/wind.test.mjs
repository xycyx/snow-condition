import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWind, windDay, windPenalty, flowType, leeAspects } from '../scripts/wind.mjs';
import { scoreZone } from '../scripts/lib.mjs';

const HOUR = 3600e3, T0 = Date.UTC(2026, 11, 20, 0);
// Two models, 36 hours, steady wind: 10 m 15 mph (gust 30), 850 hPa 30 mph from `d850`, 700 hPa 50 mph.
function json(d850 = 250, d700 = 260) {
  const n = 36, time = Array.from({ length: n }, (_, i) => new Date(T0 + i * HOUR).toISOString().slice(0, 16));
  const hourly = { time };
  for (const m of ['ecmwf_ifs', 'gfs_seamless']) {
    Object.assign(hourly, {
      [`wind_speed_10m_${m}`]: Array(n).fill(15), [`wind_gusts_10m_${m}`]: Array(n).fill(30),
      [`wind_speed_850hPa_${m}`]: Array(n).fill(30), [`wind_direction_850hPa_${m}`]: Array(n).fill(d850),
      [`wind_speed_700hPa_${m}`]: Array(n).fill(50), [`wind_direction_700hPa_${m}`]: Array(n).fill(d700),
    });
  }
  return { hourly };
}
const win = { accum: [T0, T0 + 20 * HOUR], tour: [T0 + 15 * HOUR, T0 + 24 * HOUR] };
const B = { base: 3000, ski: 5000, top: 7000 };

test('wind: bands grow with height, westerly flow loads the east side', () => {
  const w = windDay(parseWind(json()), win, B);
  assert.equal(w.bands.base.mph, 15);
  assert.ok(w.bands.ski.mph > w.bands.base.mph && w.bands.top.mph > w.bands.ski.mph, JSON.stringify(w.bands));
  assert.equal(w.flow.k, 'west');
  assert.deepEqual(w.lee, ['NE', 'E', 'SE']);
  assert.equal(w.shear, false);
});

test('wind: easterly flow, shear against westerlies aloft, NWAC ridge forecast wins up top', () => {
  const w = windDay(parseWind(json(90, 260)), win, B, { nwacHi: 45, nwacDir: 'E' });
  assert.equal(w.flow.k, 'east');
  assert.equal(w.shear, true);
  assert.equal(w.bands.top.src, 'NWAC');
  assert.deepEqual(w.lee, ['SW', 'W', 'NW']);
  assert.equal(flowType(30, 20, 'baker').k, 'outflow');
  assert.equal(flowType(30, 20, 'stevens').k, 'north');
  assert.deepEqual(leeAspects(0), ['SE', 'S', 'SW']);
});

test('wind penalty: research steps, the larger of skiing elevation and ridge, softened on storm days, wandering wind', () => {
  const B = (ski, top, extra = {}) => ({ bands: { base: { mph: 5 }, ski: { mph: ski }, top: { mph: top } }, ...extra });
  assert.equal(windPenalty(B(8, 15)).total, 0);
  assert.equal(windPenalty(B(8, 15)).from, null);
  const p = windPenalty(B(22, 35));            // ski 17–25 → 12, ridge 30–40 → 10
  assert.deepEqual([p.ski.pts, p.top.pts, p.total, p.from], [12, 10, 12, 'ski']);
  const r = windPenalty(B(12, 55));            // ski 10–17 → 5, ridge 50+ → 26
  assert.deepEqual([r.total, r.from], [26, 'top']);
  assert.equal(windPenalty(B(45, 60)).total, 45);
  assert.equal(windPenalty(B(45, 60), { storm: true }).total, 45);   // too windy to soften
  assert.equal(windPenalty(B(20, 35), { storm: true }).total, 7);    // 12 × 0.6
  assert.equal(windPenalty(B(20, 35, { steady: 0.4 })).total, 20);   // + 8 wandering
  assert.equal(windPenalty(B(8, 15, { steady: 0.3 })).total, 0);     // too light to matter
});

test('wind penalty comes off the snow index', () => {
  const zone = { id: 'x', name: 'X', baseFt: 3000, topFt: 6000, driveMin: 60 };
  const surface = { score: 80, shaded: { label: 'x' }, evidence: [] };
  const base = { snowIn: 1, rainLikely: false, skyAvg: 50 };
  const a = scoreZone({ zone, wx: { ...base }, surface, month: 1, depthIn: 90 });
  const b = scoreZone({ zone, wx: { ...base, wind: { bands: { base: { mph: 20, max: 25 }, ski: { mph: 30, max: 40 }, top: { mph: 45, max: 55 } } } }, surface, month: 1, depthIn: 90 });
  assert.ok(b.snow < a.snow - 15, `${a.snow} → ${b.snow}`);
  assert.ok(b.parts.wind < -15);
});
