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

test('stacking: heavier snow on lighter is upside down; lighter on heavier is right side up', async () => {
  const { stacking } = await import('../scripts/layers.mjs');
  const storm = (slrA, slrB) => {
    const H = [];
    // 8″ at slrB, a 14-hour break, then 6″ at slrA.
    for (let i = 0; i < 8; i++) H.push(hr(i, { pIn: 1 / slrB, snowIn: 1, slr: slrB, tF: 22 }));
    for (let i = 8; i < 22; i++) H.push(hr(i, { tF: 22 }));
    for (let i = 22; i < 28; i++) H.push(hr(i, { pIn: 1 / slrA, snowIn: 1, slr: slrA, tF: 30 }));
    for (let i = 28; i < 34; i++) H.push(hr(i, { tF: 26 }));
    return snowpackAt(H, H[H.length - 1].t);
  };
  const ud = storm(8, 15);
  assert.equal(ud.stack?.kind, 'upsideDown');
  assert.equal(ud.stack.upper, 8); assert.equal(ud.stack.lower, 15);
  assert.ok(ud.concerns.some(c => c.k === 'upsideDown'));
  assert.equal(storm(16, 9).stack?.kind, 'rightSideUp');
  assert.equal(storm(12, 12).stack, null);
  assert.equal(stacking([]), null);
});

test('layers: a storm that warms as it goes splits into a lighter and a heavier layer', () => {
  const H = [];
  for (let i = 0; i < 8; i++) H.push(hr(i, { pIn: 1 / 16, snowIn: 1, slr: 16, tF: 18 }));
  for (let i = 8; i < 14; i++) H.push(hr(i, { pIn: 1 / 7, snowIn: 1, slr: 7, tF: 31 }));
  for (let i = 14; i < 20; i++) H.push(hr(i, { tF: 26 }));
  const sp = snowpackAt(H, H[H.length - 1].t);
  const snow = sp.layers.filter(l => l.kind === 'snow');
  assert.equal(snow.length, 2);
  assert.ok(snow[0].slr0 < snow[1].slr0, `${snow[0].slr0} over ${snow[1].slr0}`);
  assert.equal(sp.stack?.kind, 'upsideDown');
});

test('blendStations: a warm wet day the model missed becomes rain and a crust', async () => {
  const { blendStations } = await import('../scripts/snowpack.mjs');
  // Model: 24 h dry at 30 °F, then cold. Station 400 ft lower: 37 °F with 0.04″/h for 12 h, then 25 °F.
  const H = [];
  for (let i = 0; i < 24; i++) H.push(hr(i, { tF: 30, twF: 29, dewF: 28 }));
  for (let i = 24; i < 40; i++) H.push(hr(i, { tF: 24, twF: 23, dewF: 20 }));
  const rows = H.map((h, i) => [h.t, i >= 6 && i < 18 ? 37 : i < 24 ? 33 : 25, null, i >= 6 && i < 18 ? 0.04 : 0, null]);
  const B = blendStations(H, [{ elevFt: 4800, rows }], 5200);
  assert.equal(B.length, H.length);
  assert.ok(Math.abs(B[10].tF - (37 - 3.3 * 0.4)) < 0.11, `temp ${B[10].tF}`);
  const rain = B.reduce((s, h) => s + h.rainIn, 0);
  assert.ok(rain > 0.3, `rain ${rain}`);
  assert.equal(H[10].rainIn, 0); // the input is not changed
  const L = replay(B, B[B.length - 1].t, { init: { sweIn: 10, depthIn: 30 } });
  assert.ok(L.some(x => x.kind === 'crust' && x.type === 'rain'));
  // No stations, or none within 2000 ft: the model hours come back as they were.
  assert.equal(blendStations(H, [], 5200), H);
  assert.equal(blendStations(H, [{ elevFt: 2000, rows }], 5200), H);
});

test('periods: past hours marked observed, sums, SLR, snow times and sunshine', async () => {
  const { periods } = await import('../scripts/snowpack.mjs');
  const H = [];
  for (let i = 0; i < 12; i++) H.push(hr(i, { pIn: i < 4 ? 0.05 : 0, snowIn: i < 4 ? 0.6 : 0, obsP: true, dni: i >= 8 ? 300 : 0, gust: 10 + i }));
  const now = H[5].t;
  const [a, b] = periods(H, [{ key: 'a', t0: T0 - HOUR, t1: H[5].t }, { key: 'b', t0: H[5].t, t1: H[11].t }], now);
  assert.equal(a.src, 'obs'); assert.equal(a.gauge, true);
  assert.equal(a.snowIn, 2.4); assert.equal(a.sweIn, 0.2); assert.equal(a.slr, 12);
  assert.equal(a.snowFrom, new Date(T0 - HOUR).toISOString()); assert.equal(a.snowTo, new Date(H[3].t).toISOString());
  assert.equal(b.src, 'fc'); assert.equal(b.snowIn, 0); assert.equal(b.slr, null); assert.equal(b.sunHrs, 4); assert.equal(b.gustMax, 21);
});

test('layers: ridge wind or a station gust marks the newest snow even when the 10 m model gust is weak', () => {
  const base = o => { const H = scenario().map(h => ({ ...h, gust: Math.min(h.gust, 20) })); return H.map((h, i) => (i > 85 && i < 92 ? { ...h, ...o } : h)); };
  const flagged = H => snowpackAt(H, H[H.length - 1].t, { depthIn: 60 }).layers[0].flags.includes('wind');
  assert.equal(flagged(base({})), false);
  assert.equal(flagged(base({ ridge: 26 })), true);
  assert.equal(flagged(base({ obsGust: 52 })), true);
});
