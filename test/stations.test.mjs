import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStationPage, summariseStation, densityLabel } from '../scripts/nwac-stations.mjs';
import { summaryInput, inputKey } from '../scripts/ai-summary.mjs';

// Synthetic station table in the shape nwac.us renders (newest row first).
function page(rows, head = ['Temp °F 5000\'', '24Sno in 5000\'', 'SnoHt in 5000\'', 'Pcp1 in 5000\'']) {
  return `<table><thead><tr><th>Time</th>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${
    rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
const now = new Date('2026-12-16T15:00:00Z'); // 07:00 Pacific

test('station: new snow, SWE and density', () => {
  const rows = [];
  for (let h = 6; h >= 0; h--) rows.push([`12/16 ${String(h).padStart(2, '0')}:00`, 24, 6, 40 + (6 - h), 0.1]);
  const s = summariseStation(parseStationPage(page(rows), now));
  assert.equal(s.snow24In, 6);
  assert.equal(s.swe24In, 0.7);
  assert.equal(s.densityPct, 11.7);
  assert.equal(s.density, densityLabel(11.7));
  assert.equal(s.rainIn, 0);
  assert.equal(s.tempF, 24);
});

test('station: rain when the gauge is warm', () => {
  const rows = [];
  for (let h = 6; h >= 0; h--) rows.push([`12/16 ${String(h).padStart(2, '0')}:00`, 36, 0, 40, 0.1]);
  const s = summariseStation(parseStationPage(page(rows), now));
  assert.equal(s.rainIn, 0.7);
  assert.equal(s.densityPct, null);
});

test('station: snow-depth spikes are not new snow', () => {
  const head = ['Temp °F 3400\'', 'SnoHt in 3400\''];
  const rows = [];
  for (let h = 6; h >= 0; h--) rows.push([`12/16 ${String(h).padStart(2, '0')}:00`, 29, h === 0 ? 212 : 7]);
  const s = summariseStation(parseStationPage(page(rows, head), now));
  assert.ok(s.snowDerived);
  assert.equal(s.snow24In, 0);
});

test('AI input is compact and the key ignores the build time', () => {
  const data = {
    generated: '2026-12-16T15:00:00Z', days: ['2026-12-16', '2026-12-17'], mwf: { issued: 'x', synopsis: 'a'.repeat(5000) },
    zones: [{ name: 'Stevens Pass', baseFt: 4000, topFt: 5800, nwac: { zone: 'Stevens Pass', published: 'p', problems: [] },
      nwacStations: [{ name: 'Brooks', time: '2026-12-16T14:00:00Z', snow24In: 3, swe24In: 0.7, densityPct: 23.3, hourly: [[1, 2, 3]] }],
      days: [{ date: '2026-12-16', score: 68, verdict: '可以考虑', danger: { btl: 1, ntl: 2, atl: 2 }, wx: {} }] }],
  };
  const inp = summaryInput(data);
  assert.ok(inp.nwacWeather.synopsis.length <= 1501);
  assert.equal(inp.zones[0].stations[0].hoursAgo, 1);
  assert.equal(inp.zones[0].stations[0].hourly, undefined);
  assert.equal(inputKey(data), inputKey({ ...data, generated: '2026-12-16T16:00:00Z' }));
});

import { surfaceAt, surfaceHints } from '../scripts/snowpack.mjs';
import { agreement, parseEnsemble } from '../scripts/ensemble.mjs';

const HR = 3600e3;
function hours(spec) { // spec: [[n, {tF, pIn, gust, sw}], ...]
  const out = []; let t = Date.UTC(2026, 11, 10);
  for (const [n, h] of spec) for (let i = 0; i < n; i++) {
    t += HR;
    const p = h.pIn || 0;
    out.push({ t, tF: h.tF, pIn: p, snowIn: h.tF < 34 ? p * (h.tF >= 32 ? 7 : h.tF >= 28 ? 10 : 13) : 0, rainIn: h.tF >= 34 ? p : 0, gust: h.gust ?? 10, sw: h.sw ?? 0 });
  }
  return out;
}

test('surface: rain then a cold night makes a rain crust', () => {
  const H = hours([[24, { tF: 25 }], [10, { tF: 37, pIn: 0.05 }], [20, { tF: 24 }]]);
  const s = surfaceAt(H, H[H.length - 1].t, { now: 0 });
  assert.equal(s.crust, 'rain crust');
  assert.ok(s.score < 25, `score ${s.score}`);
});

test('surface: a foot of cold snow on the crust is good skiing', () => {
  const H = hours([[24, { tF: 25 }], [10, { tF: 37, pIn: 0.05 }], [10, { tF: 24 }], [20, { tF: 22, pIn: 0.05 }], [6, { tF: 20 }]]);
  const s = surfaceAt(H, H[H.length - 1].t, { now: 0 });
  assert.ok(s.newIn >= 12);
  assert.ok(s.score >= 75, `score ${s.score}`);
  assert.match(s.label, /rain crust/);
});

test('surface: NWAC wording is picked up', () => {
  const h = surfaceHints('Expect a breakable crust on solar aspects and wind-affected snow near ridges');
  assert.deepEqual(h.map(x => x.k).sort(), ['breakable', 'wind']);
});

test('agreement levels', () => {
  assert.equal(agreement({ lo: 0, mid: 0.5, hi: 1 }).level, 'good');
  assert.equal(agreement({ lo: 4, mid: 6, hi: 8 }).level, 'good');
  assert.equal(agreement({ lo: 0, mid: 3, hi: 12 }).level, 'poor');
  assert.equal(agreement({ lo: 1, mid: 1, hi: 1, rainSplit: true }).level, 'poor');
});

test('ensemble parsing gives quantiles and probabilities', () => {
  const daily = { time: ['2026-12-18'] };
  for (let m = 0; m < 10; m++) {
    daily[`snowfall_sum_member${String(m).padStart(2, '0')}_ecmwf_ifs025_ensemble`] = [m];
    daily[`rain_sum_member${String(m).padStart(2, '0')}_ecmwf_ifs025_ensemble`] = [m >= 8 ? 0.2 : 0];
    daily[`temperature_2m_max_member${String(m).padStart(2, '0')}_ecmwf_ifs025_ensemble`] = [30];
  }
  const [d] = parseEnsemble({ daily });
  assert.equal(d.snow.p50, 4.5);
  assert.equal(d.pSnow6, 40);
  assert.equal(d.pRain, 20);
});

import { slrFromTw } from '../scripts/lib.mjs';
import { keyPoints, afdSections } from '../scripts/brief.mjs';

test('snow-to-liquid ratio: warm is heavy, cold is light, wind packs it', () => {
  assert.equal(slrFromTw(2), 0);
  assert.ok(slrFromTw(0) < 8);
  assert.equal(slrFromTw(-2), 10);
  assert.ok(slrFromTw(-8) > 16);
  assert.ok(slrFromTw(-8, 40) < slrFromTw(-8));
});

test('weather brief: AFD sections and Chinese key points', () => {
  const afd = '.SYNOPSIS...\nAn atmospheric river arrives Friday with snow levels rising to 6,500 feet.\n\n&&\n\n.SHORT TERM /TONIGHT/...\nDry.\n&&\n';
  const sec = afdSections(afd);
  assert.match(sec.SYNOPSIS, /atmospheric river/);
  const pts = keyPoints(sec.SYNOPSIS);
  assert.ok(pts.some(p => /大气河/.test(p.zh) && /周五/.test(p.zh) && /Friday/.test(p.en)));
  assert.ok(pts.some(p => /6,500 ft/.test(p.zh)));
});

test('SNOTEL: 24 h depth/SWE change, and silent stations are dropped', async () => {
  const { parseSnotelStation } = await import('../scripts/snotel.mjs');
  const meta = { stationId: '1', name: 'Test', latitude: 47, longitude: -121, elevation: 4000, dataTimeZone: -8 };
  const hrs = n => Array.from({ length: n }, (_, i) => `2026-12-${String(14 + Math.floor(i / 24)).padStart(2, '0')} ${String(i % 24).padStart(2, '0')}:00`);
  const t = hrs(48);
  const series = (code, f) => ({ stationElement: { elementCode: code }, values: t.map((date, i) => ({ date, value: f(i) })) });
  const data = { data: [series('SNWD', i => (i < 24 ? 40 : 40 + (i - 23) * 0.5)), series('WTEQ', i => (i < 24 ? 10 : 10 + (i - 23) * 0.05)), series('TOBS', () => 25)] };
  const lastMs = Date.parse('2026-12-15T23:00:00Z') + 8 * 3600e3;
  const s = parseSnotelStation(meta, data, lastMs + 3600e3);
  assert.equal(s.depthIn, 52);
  assert.equal(s.snow24In, 12);
  assert.equal(s.swe24In, 1.2);
  assert.equal(s.densityPct, 10);
  assert.equal(parseSnotelStation(meta, data, lastMs + 48 * 3600e3), null);
});

test('storm stats: snow since the storm began, its ratio, and snow above a rain crust', async () => {
  const { stormStats, mergeHistory } = await import('../scripts/storm.mjs');
  const H = 3600e3, t0 = Date.parse('2026-12-10T00:00:00Z');
  const rows = [];
  // 24 h of rain at 36 °F (crust), 24 h dry and cold, then 24 h of snow: 12″ from 0.8″ of water.
  for (let i = 0; i < 72; i++) {
    const rain = i < 24, snow = i >= 48;
    rows.push([t0 + i * H, rain ? 36 : 25, 40 + (snow ? (i - 47) * 0.5 : 0), rain ? 0.05 : snow ? 0.8 / 24 : 0]);
  }
  const s = stormStats(rows, t0 + 72 * H);
  assert.equal(s.stormSnowIn, 12);
  assert.ok(s.stormSlr > 12 && s.stormSlr < 18, `slr ${s.stormSlr}`);
  assert.equal(s.ongoing, true);
  assert.equal(s.crustKind, 'rain');
  assert.equal(s.aboveCrustIn, 12);
  const m = mergeHistory(rows.slice(0, 40), rows.slice(30), t0 + 72 * H);
  assert.equal(m.length, 72);
});

test('boardTotal: a cleared board still counts the night\'s snow (Crystal 12/18)', async () => {
  const { boardTotal } = await import('../scripts/nwac-stations.mjs');
  // Green Valley 5940 ft, 12/17 17:00 → 12/18 11:00 (oldest first).
  const gv = [1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 2, 3, 3, 3, 3, 2, 4, 0, 0];
  assert.equal(boardTotal(gv), 5);
  assert.equal(boardTotal([0, 2, 4, 6]), 6);
  assert.equal(boardTotal([6, 6, 5]), 5);   // old snow on an uncleared board: the last reading
  assert.equal(boardTotal([null, null]), null);
});

test('boardTotal: a one-hour spike does not throw the day away (Crystal Green Valley 12/19: …12, 46, 14, 16)', async () => {
  const { boardTotal } = await import('../scripts/nwac-stations.mjs');
  assert.equal(boardTotal([1, 2, 3, 3, 4, 5, 6, 7, 8, 11, 12, 46, 14, 16]), 16);
});

test('boardTotal with the depth cap drops runs of error values (Mt Baker 12/19)', async () => {
  const { boardTotal } = await import('../scripts/nwac-stations.mjs');
  const b = [14, 0, 0, 0, 0, 1, 0, 46, 2, 5, 6, 7, 8, 8, 11, 12, 46, 30, 30, 46, 46, 15, 15, 46];
  const cap = 12 * 1.5 + 6;
  assert.equal(boardTotal(b.map(v => v > cap ? null : v)), 16);
});

test('boardPeriods: the board replaces a gauge total that wind cut short', async () => {
  const { boardPeriods } = await import('../scripts/snowpack.mjs');
  const { boardRise } = await import('../scripts/nwac-stations.mjs');
  const t = h => new Date(Date.UTC(2026, 11, 21, h)).toISOString();
  // Board cleared at 18Z the day before (7 → 1), then 10″ overnight, 1 spike.
  const rows = [[t(-7), 0, 0, 0, 0, 7], [t(-6), 0, 0, 0, 0, 1], [t(2), 0, 0, 0, 0, 10], [t(6), 0, 0, 0, 0, 40], [t(8), 0, 0, 0, 0, 12], [t(14), 0, 0, 0, 0, 13]];
  const pers = [{ key: 'night', from: t(2), to: t(14), src: 'obs', snowIn: 4, sweIn: 0.21, slr: 16 }, { key: 'pm', from: t(20), to: t(26), src: 'fc', snowIn: 1 }];
  const out = boardPeriods(pers, rows, 'Board', Date.parse(t(15)), boardRise);
  assert.equal(out[0].snowIn, 4); // 10 → 12 → 13 = 3″: the gauge's 4″ stands
  const out2 = boardPeriods([{ ...pers[0], snowIn: 1 }], rows, 'Board', Date.parse(t(15)), boardRise);
  assert.equal(out2[0].snowIn, 3); assert.equal(out2[0].board, 'Board'); assert.equal(out2[0].slr, null);
  assert.deepEqual(out[1], pers[1]);
});
