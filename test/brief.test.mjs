import test from 'node:test';
import assert from 'node:assert/strict';
import { aiBrief, briefMarkdown } from '../scripts/ai-brief.mjs';

test('aiBrief keeps the essentials and stays small', () => {
  const day = { date: '2026-12-18', danger: { atl: 3, ntl: 3, btl: 2 }, snow: 60, safety: 36, verdict: 'ok', wx: { snowRange: [5, 7], slr: 10, fzlFt: { mid: 4100 }, windMph: 30, vis: { level: 'whiteout' } }, snowReasons: [{ t: '中', en: 'New snow about 6:1' }], safetyReasons: [] };
  const data = { generated: '2026-12-18T20:00:00Z', zones: [{ id: 'baker', name: 'Mt Baker', nwac: { zone: 'West Slopes North', bottomLine: 'Large avalanches.' }, bands: { ski: 5100 }, depthIn: 64, nwacStations: [{ name: 'Mt Baker Ski Area', snow24In: 12, tempF: 27 }], today: [], days: [day, day, day, day, day] }] };
  const b = aiBrief(data);
  assert.equal(b.zones[0].days.length, 4);
  assert.equal(b.zones[0].days[0].danger.nearTreeline, '3 Considerable');
  const md = briefMarkdown(b);
  assert.match(md, /Mt Baker/); assert.match(md, /5-7″ \(NWAC forecast\)/); assert.match(md, /Credit:/); assert.match(md, /nwac\.us/);
});
