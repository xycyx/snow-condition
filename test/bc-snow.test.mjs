import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBcStation } from '../scripts/bc-snow.mjs';

const head = 'Location ID,Location Name,Status,Latitude,Longitude,Elevation,DateTime,SW,Unit_SW,Grade_SW,SD,Unit_SD,Grade_SD,TA,Unit_TA,Grade_TA';
const row = (t, sw, sd, ta) => `1C45P,July Mountain,Active,49.707639,-121.085472,1860,${t},${sw},mm,Undefined,${sd},cm,Undefined,${ta},degC,Undefined`;
const now = Date.parse('2026-12-27T03:00:00Z');

test('BC ASWS station: depth in inches, 24 h change, elevation in feet', () => {
  const s = parseBcStation([head, row('2026-12-26T02:00:00+00:00', 290, 100, -6), row('2026-12-27T02:00:00+00:00', 316, 114, -5)].join('\n'), now);
  assert.equal(s.name, 'July Mountain');
  assert.equal(s.snowElev, 6102);
  assert.equal(s.depthIn, 45);
  assert.equal(s.snow24In, 6);
  assert.equal(s.sweIn, 12.4);
  assert.equal(s.tempF, 23);
});

test('BC ASWS station: a depth below what the water allows is dropped; an old station is left out', () => {
  const broken = parseBcStation([head, row('2026-12-27T01:00:00+00:00', 513, 10, -3)].join('\n'), now);
  assert.equal(broken.depthIn, null);
  assert.equal(broken.sweIn, 20.2);
  assert.equal(parseBcStation([head, row('2026-12-24T01:00:00+00:00', 300, 100, -3)].join('\n'), now), null);
});
