import test from 'node:test';
import assert from 'node:assert/strict';
import { fzlBlend } from '../scripts/lib.mjs';
import { freezingLevelFt } from '../scripts/ensemble.mjs';

test('freezing level from a profile: cold all the way down extends below the lowest level; a warm layer over cold air gives its top', () => {
  // 850 hPa (4,800 ft) at 14°F, skiing elevation 6,800 ft at 10°F, 700 hPa 0°F: freezing level well below 4,800 ft.
  assert.ok(freezingLevelFt([[4800, 14], [6800, 10], [9900, 0]]) < 1500);
  // 850 hPa warm (39°F), 6,800 ft at 27°F: the crossing is between them.
  const f = freezingLevelFt([[4800, 39], [6800, 27], [9900, 20]]);
  assert.ok(f > 4800 && f < 6800);
});

test('freezing level across models: spread of the models, peak, and one far-off model left out', () => {
  const r = fzlBlend([{ mid: 2100, hi: 2800 }, { mid: 2300, hi: 2800 }, { mid: 1800, hi: 2200 }, { mid: 6500, hi: 7000 }]);
  assert.equal(r.dropped, 1);
  assert.deepEqual([r.lo, r.mid, r.hi, r.n], [1800, 2100, 2300, 3]);
  assert.equal(r.peak, 2800);
  assert.equal(fzlBlend([]), null);
});
