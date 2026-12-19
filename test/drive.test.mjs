import test from 'node:test';
import assert from 'node:assert/strict';
import { driveTable, driveUrl } from '../scripts/drive.mjs';

const origins = [{ id: 'a', name: 'A', lat: 47.5, lon: -122.2 }, { id: 'b', name: 'B', zh: '乙', lat: 48, lon: -122.5 }];
const zones = [{ id: 'z1', point: [47.4, -121.4], driveMin: 60 }, { id: 'z2', point: [46.8, -121.7], driveMin: 120 }];

test('driveUrl asks for origins × zones durations in lon,lat order', () => {
  const u = driveUrl(origins, zones);
  assert.match(u, /driving\/-122\.2000,47\.5000;-122\.5000,48\.0000;-121\.4000,47\.4000;-121\.7000,46\.8000\?sources=0;1&destinations=2;3/);
});

test('driveTable keeps the base times and scales the others by the same per-zone factor', () => {
  // OSRM: base 50 min to z1 (config says 60 → ×1.2), 100 min to z2 (config 120 → ×1.2); B is 90 / 150 min raw.
  const t = driveTable(origins, zones, [[3000, 6000], [5400, 9000]]);
  assert.deepEqual(t.min.a, { z1: 60, z2: 120 });
  assert.deepEqual(t.min.b, { z1: 110, z2: 180 });
  assert.equal(t.origins[1].zh, '乙');
  // A wild ratio is clamped (0.8–1.6) and a missing route stays missing.
  const w = driveTable(origins, zones, [[600, null], [1200, 9000]]);
  assert.equal(w.min.b.z1, 30); // 20 min × 1.6
  assert.equal(w.min.b.z2, undefined);
});
