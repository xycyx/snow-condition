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
  for (let h = 6; h >= 0; h--) rows.push([`12/16 ${String(h).padStart(2, '0')}:00`, 24, h, 40 + h, 0.1]);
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

const brd = a => a.map((v, i) => [i * HR, v]);
const snowOf = async a => {
  const { cleanBoard, boardSnow } = await import('../scripts/nwac-stations.mjs');
  return boardSnow(cleanBoard(brd(a)), 0, (a.length - 1) * HR)?.snowIn ?? null;
};

test('boardSnow: nights from December 2026, 6 pm to 6 am, sensor faults included', async () => {
  assert.equal(await snowOf([2, 46, 5, 6, 5, 8, 9, 46, 46, 10, 10, 11, 0]), 9);          // Mt Baker 12/30 (the site said 56)
  assert.equal(await snowOf([0, 0, 0, 0, 0, 23, 1, 46, 2, 24, 46, 25, 0]), 2);           // Mt Baker 12/29 (said 25)
  assert.equal(await snowOf([3, 23, 5, 6, 5, 6, 6, 25, 25, 25, 25, 26, 0]), 3);          // Alpental 12/27 (said 23)
  assert.equal(await snowOf([2, 2, 3, 4, 6, 6, 7, 5, 7, 7, 7, 7, 7]), 5);                // Stevens Brooks 12/30: flicker (said 7)
  assert.equal(await snowOf([4, 5, 46, 6, 6, 6, 7, 7, 8, 8, 8, 8, 7]), 4);               // Crystal Green Valley 12/30
  assert.equal(await snowOf([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 0);                // White Pass 12/23 (said 11.6)
});

test('boardSnow: clearings, and boards that cannot be read', async () => {
  assert.equal(await snowOf([1, 2, 3, 4, 0, 0, 1, 2]), 5);         // cleared in the middle: 3 + 2
  assert.equal(await snowOf([6, 6, 5]), 0);                        // old snow on an uncleared board
  assert.equal(await snowOf([47, 47, 47, 32, 32, 47]), null);      // Paradise 12/23-25: stuck
  assert.equal(await snowOf([5, 0, 5, 6]), 1);                     // a one-reading dip is not a clearing
  assert.equal(await snowOf([1, 6, 11, 12]), 11);                  // 5″ an hour happens (Stevens 12/11)
});

test('boardPeriods: the board wins over the model either way; now adds the forecast left; next board when one fails', async () => {
  const { boardPeriods } = await import('../scripts/snowpack.mjs');
  const { boardSnow, cleanBoard } = await import('../scripts/nwac-stations.mjs');
  const iso = h => new Date(h * HR).toISOString(), at = (name, a) => ({ name, ft: 5000, rows: cleanBoard(brd(a)) });
  const pers = [{ key: 'night', from: iso(0), to: iso(6), src: 'obs', snowIn: 11.6, slr: 12 }, { key: 'am', from: iso(6), to: iso(12), src: 'mix', snowIn: 1 }, { key: 'pm', from: iso(12), to: iso(18), src: 'fc', snowIn: 1 }];
  const good = at('A', [0, 1, 1, 2, 3, 3, 3, 4, 4]), bad = at('B', Array(9).fill(47));
  const out = boardPeriods(pers, [bad, good], 8 * HR, boardSnow, () => 2);
  assert.equal(out[0].snowIn, 3); assert.equal(out[0].board, 'A'); assert.equal(out[0].slr, null);
  assert.deepEqual(out[0].segs, [[0, 3]]);
  assert.equal(out[1].snowIn, 3); assert.equal(out[1].boardIn, 1);
  assert.deepEqual(out[2], pers[2]);
  assert.deepEqual(boardPeriods(pers, [bad], 8 * HR, boardSnow), pers);
});

test('boardHourly: flicker adds nothing, clearings restart, snow after settling counts', async () => {
  const { boardHourly } = await import('../scripts/nwac-stations.mjs');
  const sum = a => [...boardHourly(brd(a)).values()].reduce((s, v) => s + v, 0);
  assert.equal(sum([4, 5, 7, 5, 7, 6, 7, 7]), 3);
  assert.equal(sum([2, 8, 0, 0, 3]), 9);
  assert.equal(sum([8, 6, 6, 6, 6, 6, 6, 8]), 2);
});

test('boardHours: board snowfall replaces the model, except where the board is too warm or silent', async () => {
  const { boardHours } = await import('../scripts/snowpack.mjs');
  const { boardHourly } = await import('../scripts/nwac-stations.mjs');
  const hrs = Array.from({ length: 24 }, (_, i) => ({ t: i * HR, tF: 25, pIn: 0.1, rainIn: 0, snowIn: 1, slr: 10 }));
  const gains = boardHourly(brd([0, 0, 0, 1, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3]));
  const at = (o, a, b, k) => Math.round(o.slice(a, b).reduce((s, h) => s + h[k], 0) * 100) / 100;
  const o = boardHours(hrs, [{ gains, tempF: new Map([[13, 35]]) }], 23 * HR);
  assert.equal(at(o, 0, 6, 'snowIn'), 3); assert.equal(at(o, 0, 6, 'pIn'), 0.29);  // 10.5:1 at 25 °F, whatever the gauge caught
  assert.equal(at(o, 6, 12, 'snowIn'), 0); assert.equal(at(o, 6, 12, 'pIn'), 0);
  assert.equal(at(o, 12, 18, 'snowIn'), 6);  // 35 °F at the board
  assert.equal(at(o, 18, 24, 'snowIn'), 6);  // no readings
  assert.equal(hrs[7].snowIn, 1);            // the input is not changed
});
