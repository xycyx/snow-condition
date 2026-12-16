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
