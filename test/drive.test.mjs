import test from 'node:test';
import assert from 'node:assert/strict';
import { driveTable, driveUrl } from '../scripts/drive.mjs';

const origins = [{ id: 'a', name: 'A', lat: 47.5, lon: -122.2 }, { id: 'b', name: 'B', zh: '乙', lat: 48, lon: -122.5 }];
const zones = [{ id: 'z1', point: [47.4, -121.4], driveMin: 60 }, { id: 'z2', point: [46.8, -121.7], driveMin: 120 }];

test('driveUrl asks for origins × zones durations in lon,lat order', () => {
  const u = driveUrl(origins, zones);
  assert.match(u, /driving\/-122\.2000,47\.5000;-122\.5000,48\.0000;-121\.4000,47\.4000;-121\.7000,46\.8000\?sources=0;1&destinations=2;3/);
});

test('driveTable keeps the base times and adds the routed difference for the others', () => {
  // OSRM: base 50 / 100 min, B 90 / 150 min → B = config + 40 / + 50 min.
  const t = driveTable(origins, zones, [[3000, 6000], [5400, 9000]]);
  assert.deepEqual(t.min.a, { z1: 60, z2: 120 });
  assert.deepEqual(t.min.b, { z1: 100, z2: 170 });
  assert.equal(t.origins[1].zh, '乙');
  // Never below 15 min; a missing route stays missing.
  const w = driveTable(origins, zones, [[9000, null], [600, 9000]]);
  assert.equal(w.min.b.z1, 15);
  assert.equal(w.min.b.z2, undefined);
});

test('driveTable scales by the ratio for a zone whose base route is far from the hand-checked time', () => {
  const t = driveTable(origins, zones, [[3000, 18000], [5400, 9000]]); // z2: OSRM 300 min vs config 120 → × 0.4
  assert.deepEqual(t.scaled, ['z2']);
  assert.equal(t.min.a.z2, 120);
  assert.equal(t.min.b.z2, 60);
});
