import test from 'node:test';
import assert from 'node:assert/strict';
import { replay, snowpackAt, depthChange, thick } from '../scripts/layers.mjs';

const HOUR = 3600e3, T0 = Date.UTC(2026, 11, 1, 8);
// Hourly rows like parseHistory's. `night` = sun down (UTC 1–15 h ≈ Pacific evening to morning).
const hr = (i, o = {}) => {
  const t = T0 + i * HOUR, u = new Date(t).getUTCHours();
  return { t, tF: 25, pIn: 0, snowIn: 0, rainIn: 0, slr: null, twF: null, dewF: 20, dni: 0, dif: 0, gust: 10, sw: u >= 16 && u <= 23 ? 200 : 0, cloud: 90, ...o };
};
// 0–23 h: 8″ of snow (10:1) · 24–47: settle · 48–53: rain 0.6″ at 38 °F · 54–77: cold, clear and calm
// nights (crust, then hoar) · 78–89: 12″ of light snow (15:1) with wind in the last hours · then cold.
function scenario() {
  const H = [];
  for (let i = 0; i < 24; i++) H.push(hr(i, { pIn: 1 / 30, snowIn: 1 / 3, slr: 10, tF: 26 }));
  for (let i = 24; i < 48; i++) H.push(hr(i));
  for (let i = 48; i < 54; i++) H.push(hr(i, { pIn: 0.1, rainIn: 0.1, tF: 38, dewF: 37 }));
  for (let i = 54; i < 78; i++) H.push(hr(i, { tF: 18, dewF: 15, cloud: 5, gust: 4 }));
  for (let i = 78; i < 90; i++) H.push(hr(i, { pIn: 1 / 15, snowIn: 1, slr: 15, tF: 22, gust: i > 85 ? 45 : 15 }));
  for (let i = 90; i < 120; i++) H.push(hr(i, { tF: 20 }));
  return H;
}

test('layers: snow, rain crust, buried hoar under a windy storm', () => {
  const H = scenario();
  const sp = snowpackAt(H, H[H.length - 1].t, { depthIn: 60 });
  const kinds = sp.layers.map(l => l.kind === 'crust' ? `crust:${l.type}` : 'snow');
  assert.deepEqual(kinds, ['snow', 'crust:rain', 'snow']);
  const [top, , bottom] = sp.layers;
  // 12″ of 15:1 snow, 30 h old, has settled but not too much.
  assert.ok(top.thickIn < 12 && top.thickIn > 7, `top ${top.thickIn}`);
  assert.ok(top.flags.includes('wind'));
  assert.ok(top.flags.includes('buriedHoar'));
  // The older layer is denser and was soaked by rain.
  assert.ok(bottom.densityPct > top.densityPct);
  assert.ok(bottom.flags.includes('wet'));
  assert.ok(sp.concerns.some(c => c.k === 'crust'));
  assert.ok(sp.concerns.some(c => c.k === 'hoar'));
  assert.equal(sp.oldIn, Math.round(60 - sp.modelIn));
});

test('layers: fresh snow settles about a third in a day, slower in the cold', () => {
  const H = [];
  for (let i = 0; i < 10; i++) H.push(hr(i, { pIn: 0.1, snowIn: 1.4, slr: 14, tF: 28 }));
  for (let i = 10; i < 34; i++) H.push(hr(i, { tF: 28 }));
  const L = replay(H, H[H.length - 1].t).filter(x => x.kind === 'snow');
  const th = thick(L[0]);
  assert.ok(th > 8 && th < 11, `14″ fresh → ${th.toFixed(1)}″ after a day`);
  const cold = H.map(h => ({ ...h, tF: 5 }));
  assert.ok(thick(replay(cold, cold[cold.length - 1].t).find(x => x.kind === 'snow')) > th);
});

test('depthChange: forecast snow adds, settlement of recent snow subtracts', () => {
  const H = scenario();
  const now = H[89].t; // just after the storm
  const later = H[H.length - 1].t;
  const d0 = depthChange(H, now, later, 0);
  assert.ok(d0 < 0, `settling only: ${d0}`);
  const d10 = depthChange(H, now, later, 10);
  assert.ok(d10 > d0 && d10 < 10 + d0 + 0.01);
});
