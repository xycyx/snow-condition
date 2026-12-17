import test from 'node:test';
import assert from 'node:assert/strict';
import { stormStats } from '../scripts/storm.mjs';

test('storm stats from the new-snow board: rises add up, clearings and one-hour spikes do not', () => {
  const H = 3600e3, t0 = Date.UTC(2026, 11, 10);
  // 48 h: board climbs 0→6, cleared, climbs 0→5 (one spike to 20 in the middle); depth sensor settles the whole time.
  const board = [...Array(12).fill(0), 1, 2, 3, 4, 5, 6, 6, 6, 0, 0, 1, 2, 20, 3, 4, 5, ...Array(22).fill(5)];
  const rows = board.map((b, i) => [t0 + i * H, 25, 40 + Math.min(i, 20) * 0.2, 0.05, b]);
  const s = stormStats(rows, t0 + 48 * H);
  assert.equal(s.src, 'board');
  assert.equal(s.stormSnowIn, 11);
});
