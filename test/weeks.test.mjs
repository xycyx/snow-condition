import test from 'node:test';
import assert from 'node:assert/strict';
import { weekTotals } from '../scripts/ensemble.mjs';

test('weekly totals add up each member, then take quantiles (narrower than adding daily quantiles)', () => {
  // 20 members; each snows 10″ on one day of the week, a different day per member: every member's week = 10″.
  const days = Array.from({ length: 8 }, (_, i) => {
    const members = Object.fromEntries(Array.from({ length: 20 }, (_, k) => [`m${k}`, i > 0 && k % 7 === i - 1 ? 10 : 0]));
    const v = Object.values(members).sort((a, b) => a - b);
    return { date: `2026-12-${10 + i}`, members, snow: { p10: v[2], p25: v[5], p50: v[10], p75: v[15], p90: v[18] }, pRain: 0 };
  });
  const [w] = weekTotals(days);
  assert.equal(w.p25, 10); assert.equal(w.p75, 10); assert.equal(w.n, 20);
});
