import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScanweb, iceRisk, nearby, areaSummary, refreeze, alertsNear, dewF } from '../scripts/roads.mjs';

const now = Date.parse('2026-12-21T06:00:00Z');
const st = (id, lat, surfC, extra = {}) => ({ StationId: id, StationName: id, Latitude: lat, Longitude: -122.3, Elevation: 50,
  ReadingTime: '/Date(' + (now - 600000) + '-0800)/', AirTemperature: 0.5, RelativeHumidty: 95, PrecipitationPast3Hours: 1.2,
  SurfaceMeasurements: [{ SensorId: 1, SurfaceTemperature: surfC, RoadFreezingTemperature: -3, RoadSurfaceCondition: 3 }], ...extra });

test('Scanweb: pavement temperature, freezing point with de-icer, stale and sensorless stations dropped', () => {
  const s = parseScanweb([st('A', 47.6, -1), st('B', 47.6, 2, { SurfaceMeasurements: [] }),
    st('C', 47.6, -1, { ReadingTime: '/Date(' + (now - 5 * 3600e3) + ')/' })], now);
  assert.equal(s.length, 1);
  assert.equal(s[0].surfF, 30.2);
  assert.equal(s[0].freezeF, 26.6);
  assert.ok(Math.abs(dewF(33, 95) - 31.6) < 0.3);
});

test('ice risk follows the freezing point of the moisture, not 32 °F, when the road is treated', () => {
  const [treated] = parseScanweb([st('A', 47.6, -1)], now);
  assert.equal(iceRisk(treated), 'watch'); // 30 °F but brine freezes at 27 °F
  const [bare] = parseScanweb([st('A', 47.6, -1, { SurfaceMeasurements: [{ SurfaceTemperature: -1 }] })], now);
  assert.equal(iceRisk(bare), 'ice');
  assert.equal(iceRisk({ surfF: 30, airF: 28, dewF: 31, rh: 80, p3mm: 0 }), 'frost');
  assert.equal(iceRisk({ surfF: 30, airF: 25, dewF: 15, rh: 50, p3mm: 0 }), 'cold');
  assert.equal(iceRisk({ surfF: 40, airF: 38, rh: 95, p3mm: 2 }), 'ok');
});

test('area summary is worst first and keeps distance', () => {
  const s = parseScanweb([st('near', 47.61, 3), st('icy', 47.65, -2, { SurfaceMeasurements: [{ SurfaceTemperature: -2 }] }), st('far', 49, -5)], now);
  const a = areaSummary(nearby(s, [47.6, -122.3], 25));
  assert.equal(a.worst, 'ice');
  assert.equal(a.stations[0].id, 'icy');
  assert.equal(a.n, 2);
});

test('refreeze: a wet evening then the air at freezing overnight', () => {
  const time = Array.from({ length: 30 }, (_, i) => new Date(now + (i - 10) * 3600e3).toISOString().slice(0, 16));
  const t = time.map((_, i) => i < 14 ? 34 : 30), p = time.map((_, i) => i < 10 ? 0.05 : 0), snow = p.map(v => v * 5), cloud = time.map((_, i) => i < 15 ? 100 : 30);
  const r = refreeze({ time, t, p, snow, cloud }, new Date(now).toISOString());
  assert.equal(r.level, 'refreeze');
  assert.equal(r.freezeAt, time[14]);
  assert.equal(r.clearing, true);
});

test('alerts: recent collisions near the point only', () => {
  const a = alertsNear([
    { EventCategory: 'Collision', HeadlineDescription: 'Collision blocking right lane', StartTime: '/Date(' + (now - 3600e3) + ')/', StartRoadwayLocation: { Latitude: 47.6, Longitude: -122.3, RoadName: 'I-5' } },
    { EventCategory: 'Collision', HeadlineDescription: 'old', StartTime: '/Date(' + (now - 20 * 3600e3) + ')/', StartRoadwayLocation: { Latitude: 47.6, Longitude: -122.3 } },
    { EventCategory: 'Collision', HeadlineDescription: 'far', StartTime: '/Date(' + now + ')/', StartRoadwayLocation: { Latitude: 46, Longitude: -122.3 } },
  ], [47.6, -122.3], 25, now);
  assert.equal(a.crashes, 1);
  assert.equal(a.recent[0].road, 'I-5');
});

test('Scanweb local time without an offset is Pacific', () => {
  const s = parseScanweb([{ StationId: '   ', StationName: 'X', Latitude: 47, Longitude: -122, Elevation: 10, ReadingTime: '2026-12-20T21:15:00',
    AirTemperature: -1, RelativeHumidty: 90, SurfaceMeasurements: [{ SurfaceTemperature: -1.3, RoadFreezingTemperature: null }] }], Date.parse('2026-12-21T05:30:00Z'));
  assert.equal(s.length, 1);
  assert.equal(s[0].time, '2026-12-21T05:15:00.000Z');
  assert.equal(s[0].id, 'X');
});
