import test from 'node:test';
import assert from 'node:assert/strict';
import { freezingLevelFt, parseEnsExtras } from '../scripts/ensemble.mjs';

test('freezing level from a temperature profile', () => {
  assert.equal(freezingLevelFt([[4500, 40], [4800, 38], [9900, 20]]), 6500);
  assert.ok(freezingLevelFt([[4500, 30], [4800, 29], [9900, 10]]) < 4500); // already freezing: below the ground
  assert.ok(freezingLevelFt([[5400, 45], [9900, 40]]) > 9900);             // warm aloft: above 700 hPa
});

test('ensemble ridge wind and snow level per day', () => {
  const time = Array.from({ length: 24 }, (_, h) => `2026-12-17T${String(h).padStart(2, '0')}:00`);
  const hourly = { time };
  for (let m = 1; m <= 10; m++) {
    const s = `member${String(m).padStart(2, '0')}_ecmwf_ifs025_ensemble`;
    hourly[`temperature_2m_${s}`] = time.map(() => 34);
    hourly[`temperature_850hPa_${s}`] = time.map(() => 33);
    hourly[`temperature_700hPa_${s}`] = time.map(() => 15);
    hourly[`precipitation_${s}`] = time.map(() => 0.02);
    hourly[`wind_speed_850hPa_${s}`] = time.map(() => 30 + m);
    hourly[`wind_speed_700hPa_${s}`] = time.map(() => 50 + m);
    hourly[`wind_direction_850hPa_${s}`] = time.map(() => 225);
    hourly[`wind_direction_700hPa_${s}`] = time.map(() => 270);
  }
  const d = parseEnsExtras({ hourly }, { elevFt: 4500, topFt: 6000 })['2026-12-17'];
  assert.equal(d.wind.dir, 225);                       // top nearer 850 hPa
  assert.ok(d.wind.p50 > 28 && d.wind.p50 < 34);       // 0.8 × ~38 mph
  // 0 °C at ~5,100 ft (33 °F at 4,800 → 15 °F at 9,900), snow level ~1,000 ft lower
  assert.ok(d.snowLevel.p50 >= 3900 && d.snowLevel.p50 <= 4300, String(d.snowLevel.p50));
});
