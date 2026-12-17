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

test('board rises over 3″/h count when the gauge or depth sensor backs them up; a dry jump does not', () => {
  const H = 3600e3, t0 = Date.UTC(2026, 11, 10);
  // 30 h: steady 1″/h, then two 6″/h hours, then calm. Last 12 h dry.
  const board = [0, 0, 1, 2, 3, 9, 15, 16, 17, ...Array(21).fill(17)];
  const mk = (pcp, depthUp) => board.map((b, i) => [t0 + i * H, 25, 40 + (depthUp ? b : 0), i < 9 ? pcp(i) : 0, b]);
  const wet = stormStats(mk(i => (i === 5 || i === 6 ? 0.4 : 0.08), false), t0 + 30 * H);
  assert.equal(wet.stormSnowIn, 17); // gauge shows the water: heavy snow is real
  const depth = stormStats(mk(() => 0.02, true), t0 + 30 * H);
  assert.equal(depth.stormSnowIn, 17); // depth sensor rose too
  const dry = stormStats(mk(() => 0.02, false), t0 + 30 * H);
  assert.equal(dry.stormSnowIn, 5); // no water, no depth change: the 6″ steps are dropped
});
