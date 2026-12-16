// Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { tableGrid, parseMountainWeather, nwacWeatherFor } from '../scripts/nwac-weather.mjs';
import { parseOpenMeteo, parseWindy, summariseModel } from '../scripts/models.mjs';
import { dayWindows, blendWx } from '../scripts/lib.mjs';

const PAGE = `
<dl><dt>Issued</dt><dd class="x">Tuesday, December 15, 2026 - 2:00PM</dd><dt>Author</dt><dd>Test Forecaster</dd></dl>
<section aria-labelledby="afternoon-synopsis"><h3>Weather Synopsis</h3><p>A front arrives Thursday.</p></section>
<section aria-labelledby="afternoon-precip-snow-24"><table><thead>
<tr><th rowSpan="3">Zone</th><th rowSpan="3">Station</th><th colSpan="2">Tue Dec 15 – Wed Dec 16</th><th colSpan="2">Wed Dec 16 – Thu Dec 17</th><th colSpan="2">Total</th></tr>
<tr><th colSpan="2">Night + Day</th><th colSpan="2">Night + Day</th><th colSpan="2">48 hrs</th></tr>
<tr><th>Precip</th><th>Snow @ 5000&#x27;</th><th>Precip</th><th>Snow @ 5000&#x27;</th><th>Precip</th><th>Snow @ 5000&#x27;</th></tr>
</thead><tbody>
<tr><th rowSpan="2">West Slopes South</th><td>Crystal Mountain</td><td>0.02&quot;</td><td>T–1&quot;</td><td>0.4&quot;</td><td>3–5&quot;</td><td>0.42&quot;</td><td>3–6&quot;</td></tr>
<tr><td>Paradise</td><td>0.06&quot;</td><td>T–1&quot;</td><td>0.5&quot;</td><td>4–6&quot;</td><td>0.56&quot;</td><td>5–7&quot;</td></tr>
</tbody></table></section>
<section aria-labelledby="afternoon-snow-level"><table><thead>
<tr><th rowSpan="2">Zone</th><th colSpan="2">Tue Dec 15 Night</th><th colSpan="2">Wed Dec 16 Day</th></tr>
<tr><th>Evening</th><th>Night</th><th>Morning</th><th>Afternoon</th></tr></thead><tbody>
<tr><th>West Slopes South</th><td>4,000 &#x27; snow level</td><td>3,000 &#x27; freezing level</td><td>4,500 &#x27; snow level</td><td>5,000 &#x27; snow level</td></tr>
</tbody></table></section>
<section aria-labelledby="afternoon-wind"><table><thead>
<tr><th rowSpan="2">Zone</th><th colSpan="2">Wed Dec 16 Day</th></tr><tr><th>Morning</th><th>Afternoon</th></tr></thead><tbody>
<tr><th>West Slopes South</th><td>SSW 20–30 Moderate to Strong</td><td>SW 25–35 Strong</td></tr>
</tbody></table></section>
<section aria-labelledby="morning-synopsis"><p>Older issuance — must be ignored.</p></section>
<script>self.__next_f.push([1,"3a:[\\"$\\",\\"$L44\\",null,{\\"headingId\\":\\"afternoon-sensible\\",\\"days\\":[{\\"key\\":\\"afternoon\\",\\"label\\":\\"Tomorrow\\",\\"date\\":\\"Wed Dec 16\\"}],\\"rows\\":[{\\"key\\":\\"wss\\",\\"zone\\":\\"West Slopes South\\",\\"text\\":{\\"afternoon\\":\\"Mostly cloudy.Strong ridgeline winds.\\"}}]}]"])</script>
`;

test('tableGrid expands rowspan and colspan', () => {
  const g = tableGrid(PAGE.match(/<table>[\s\S]*?<\/table>/)[0]);
  assert.equal(g.body[1][0], 'West Slopes South');
  assert.equal(g.body[1][1], 'Paradise');
  assert.equal(g.head[0][3], 'Tue Dec 15 – Wed Dec 16');
});

test('NWAC mountain weather: latest panel, station snow, snow level, ridge wind, summary', () => {
  const m = parseMountainWeather(PAGE);
  assert.equal(m.author, 'Test Forecaster');
  assert.equal(m.synopsis, 'A front arrives Thursday.');
  const wed = nwacWeatherFor(m, 'West Slopes South', 'Paradise', '2026-12-16');
  assert.deepEqual(wed.snow, [0, 1]);
  assert.equal(wed.snowLevelMaxFt, 5000);   // Tue night 4000 and Wed day 4500/5000
  assert.equal(wed.windHiMph, 35);
  assert.deepEqual(wed.sensible, ['Mostly cloudy. Strong ridgeline winds.']);
  const thu = nwacWeatherFor(m, 'West Slopes South', 'Crystal Mountain', '2026-12-17');
  assert.deepEqual(thu.snow, [3, 5]);
  assert.equal(thu.snowMid, 4);
  assert.equal(parseMountainWeather('<html>changed</html>').zones.constructor, Object);
});

test('Open-Meteo and Windy parse to the same shape', () => {
  const now = new Date('2026-12-16T13:00:00Z');
  const wins = [dayWindows(now, 0)];
  const time = [], snow = [], temp = [];
  for (let h = -30; h < 96; h++) {
    time.push(new Date(now.getTime() + h * 3600e3).toISOString().slice(0, 16));
    snow.push(1); temp.push(-5); // 1 cm/h
  }
  const om = parseOpenMeteo({ hourly: { time, snowfall_ecmwf_ifs: snow, precipitation_ecmwf_ifs: snow.map(() => 1), temperature_2m_ecmwf_ifs: temp, wind_gusts_10m_ecmwf_ifs: snow.map(() => 40) } });
  const s = summariseModel(om.ecmwf_ifs, wins, now);
  assert.equal(s.days[0].snowIn, Math.round(20 / 2.54 * 10) / 10); // 16:00 → 12:00 = 20 h
  assert.equal(s.days[0].rainIn, 0);
  assert.equal(s.days[0].gustMaxMph, 25);

  const ts = Array.from({ length: 40 }, (_, i) => now.getTime() - 24 * 3600e3 + i * 3 * 3600e3);
  const w = parseWindy({ ts, units: { 'past3hprecip-surface': 'm', 'past3hsnowprecip-surface': 'm', 'temp-surface': 'K', 'gust-surface': 'm*s-1' },
    'past3hprecip-surface': ts.map(() => 0.001), 'past3hsnowprecip-surface': ts.map(() => 0.001),
    'temp-surface': ts.map(() => 268.15), 'gust-surface': ts.map(() => 10) }, 'namConus');
  const ws = summariseModel(w, wins, now);
  assert.match(w.note, /10:1/);
  assert.ok(Math.abs(ws.days[0].snowIn - 20 / 3 * 0.001 / 0.0254 * 10) < 0.2);
  assert.equal(ws.days[0].gustMaxMph, 22);

  // Without a snow field, snow is derived from cold precipitation.
  const d = parseWindy({ ts, units: { 'past3hprecip-surface': 'm', 'temp-surface': 'K' },
    'past3hprecip-surface': ts.map(() => 0.001), 'temp-surface': ts.map(() => 268.15) }, 'namConus');
  assert.match(d.note, /估算/);
  assert.ok(Math.abs(summariseModel(d, wins, now).days[0].snowIn - ws.days[0].snowIn) < 0.01);
});

test('blend prefers NWAC snow, falls back to model median', () => {
  const models = [3, 5, 9].map(v => ({ days: [{ snowIn: v, rainIn: 0 }] }));
  const a = blendWx({ nws: { snowIn: 4 }, nwac: { snow: [6, 8], snowMid: 7 }, models, i: 0 });
  assert.equal(a.snowIn, 7);
  assert.equal(a.snowSrc, 'NWAC');
  assert.equal(a.modelMedianIn, 4.5);
  const b = blendWx({ nws: { snowIn: 4 }, nwac: null, models, i: 0 });
  assert.equal(b.snowIn, 4.5);
  assert.equal(b.nwsSnowIn, 4);
});
