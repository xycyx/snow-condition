// Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dayWindows, parseDuration, gridSeries, sumOver, parsePass, pickCameras, parseSynoptic, scoreZone, wsdotDate,
} from '../scripts/lib.mjs';

test('day windows follow Pacific time, including DST', () => {
  const w = dayWindows(new Date('2026-12-16T13:00:00Z'), 0); // 05:00 PST
  assert.equal(w.date, '2026-12-16');
  assert.equal(new Date(w.tour[0]).toISOString(), '2026-12-16T15:00:00.000Z');
  assert.equal(new Date(w.accum[0]).toISOString(), '2026-12-16T00:00:00.000Z');
  const s = dayWindows(new Date('2026-07-01T13:00:00Z'), 1); // PDT
  assert.equal(s.date, '2026-07-02');
  assert.equal(new Date(s.tour[0]).toISOString(), '2026-07-02T14:00:00.000Z');
});

test('grid accumulation is prorated over the window', () => {
  assert.equal(parseDuration('P1DT6H'), 30 * 3600e3);
  const s = gridSeries({ values: [{ validTime: '2026-12-16T00:00:00+00:00/PT6H', value: 60 }] }, v => v);
  const t = Date.parse('2026-12-16T03:00:00Z');
  assert.equal(sumOver(s, [t, t + 6 * 3600e3]), 30);
});

test('WSDOT pass parsing detects closures and chains', () => {
  const p = parsePass({
    MountainPassName: 'Snoqualmie Pass I-90', RoadCondition: 'Compact snow and ice',
    WeatherCondition: 'Snowing', TemperatureInFahrenheit: 28, ElevationInFeet: 3022,
    RestrictionOne: { TravelDirection: 'Eastbound', RestrictionText: 'Chains are required on all vehicles except all wheel drive.' },
    RestrictionTwo: { TravelDirection: 'Westbound', RestrictionText: 'No restrictions' },
    DateUpdated: '/Date(1765900000000-0800)/',
  });
  assert.equal(p.chains, true);
  assert.equal(p.closed, false);
  assert.equal(p.restrictions.length, 1);
  assert.equal(p.updated, new Date(1765900000000).toISOString());
  const c = parsePass({ MountainPassName: 'North Cascade Hwy SR 20', RoadCondition: 'The highway is closed for the season.',
    RestrictionOne: { RestrictionText: 'Pass Closed' } });
  assert.equal(c.closed, true);
  assert.equal(wsdotDate(null), null);
});

test('cameras are picked by distance', () => {
  const cams = [
    { Title: 'far', ImageURL: 'http://x/far.jpg', CameraLocation: { Latitude: 48, Longitude: -121 }, IsActive: true },
    { Title: 'near', ImageURL: 'http://x/near.jpg', CameraLocation: { Latitude: 47.426, Longitude: -121.41 }, IsActive: true },
    { Title: 'off', ImageURL: 'http://x/off.jpg', CameraLocation: { Latitude: 47.425, Longitude: -121.413 }, IsActive: false },
  ];
  const r = pickCameras(cams, [47.425, -121.413], 8);
  assert.deepEqual(r.map(c => c.title), ['near']);
  assert.match(r[0].img, /^https:/);
});

test('Synoptic time series → latest values and snow depth change', () => {
  const base = Date.parse('2026-12-16T12:00:00Z');
  const times = [], depth = [], temp = [];
  for (let h = 72; h >= 0; h--) {
    times.push(new Date(base - h * 3600e3).toISOString());
    depth.push(60 + (72 - h) * 0.1); // +7.2in over 72h
    temp.push(25);
  }
  const r = parseSynoptic({ STATION: [{ STID: 'SNO30', NAME: 'Snoqualmie Pass', ELEVATION: '3010', DISTANCE: 1.2,
    OBSERVATIONS: { date_time: times, snow_depth_set_1: depth, air_temp_set_1: temp } }] }, base);
  assert.equal(r[0].depthIn, 67.2);
  assert.equal(r[0].depth24In, 2.4);
  assert.equal(r[0].depth72In, 7.2);
  assert.equal(r[0].tempF, 25);
  assert.equal(r[0].elevFt, 3010);
});

test('scoring: the score is the snow index; danger is reported beside it, not mixed in', () => {
  const zone = { baseFt: 3000, topFt: 5500, driveMin: 50 };
  const wx = { snowIn: 8, snowLevelMaxFt: 1500, gustMaxMph: 20, skyAvg: 50, popMax: 40, tempMaxF: 25 };
  const good = scoreZone({ zone, danger: { btl: 1, ntl: 2, atl: 2 }, wx, month: 12, depthIn: 90 });
  assert.equal(good.score, good.snow);
  const bad = scoreZone({ zone, danger: { btl: 3, ntl: 4, atl: 4 }, wx, month: 12, depthIn: 90 });
  assert.equal(bad.score, good.score);
  assert.ok(bad.safety < good.safety);
  const none = scoreZone({ zone, danger: { btl: -1, ntl: -1, atl: -1 }, wx, month: 12 });
  assert.equal(none.safety, null);
  assert.ok(none.score > 0, 'scored without an avalanche rating');
  const rain = scoreZone({ zone, danger: { btl: 1, ntl: 2, atl: 2 }, wx: { ...wx, snowLevelMaxFt: 7000 }, month: 12, depthIn: 90 });
  assert.ok(rain.parts.surface < good.parts.surface - 20);
  assert.ok(rain.snow < good.snow);
});

test('closed pass with a seasonal alternative lengthens the drive', () => {
  const zone = { baseFt: 5000, topFt: 7700, driveMin: 195, seasonalClosure: { months: [12], altDriveMin: 285, note: 'x' } };
  const r = scoreZone({ zone, danger: { btl: 1, ntl: 1, atl: 1 }, wx: null, month: 12 });
  assert.equal(r.driveMin, 285);
  const open = scoreZone({ zone, danger: { btl: 1, ntl: 1, atl: 1 }, wx: null, month: 12,
    pass: { name: 'SR 20', closed: false } });
  assert.equal(open.driveMin, 195);
});

test('safety: alpine and near treeline weigh most; problems rank within a level', async () => {
  const { problemPoints, PROBLEM_MAX } = await import('../scripts/lib.mjs');
  const zone = { id: 'z', baseFt: 4000, topFt: 6000 };
  const wx = { snowIn: 0 };
  const s = (danger, problems = []) => scoreZone({ zone, danger, problems, wx, month: 12, depthIn: 90 }).safety;
  assert.ok(s({ btl: 2, ntl: 2, atl: 3 }) < s({ btl: 3, ntl: 2, atl: 2 }));  // alpine 3 is worse than below-treeline 3
  const slab = { name: 'Wind Slab', likelihood: 'likely', size: ['1', '2'], elev: ['upper', 'middle'], aspects: ['north upper', 'northeast upper', 'east upper'] };
  const pwl = { name: 'Persistent Slab', likelihood: 'possible', size: ['2', '3'], elev: ['upper', 'middle', 'lower'], aspects: ['north upper', 'northeast upper', 'east upper', 'southeast upper', 'south upper', 'southwest upper', 'west upper', 'northwest upper'] };
  assert.ok(problemPoints(pwl) > problemPoints(slab));
  const mod = s({ btl: 2, ntl: 2, atl: 2 }, [slab, pwl, pwl]), cons = s({ btl: 3, ntl: 3, atl: 3 });
  assert.ok(mod >= s({ btl: 2, ntl: 2, atl: 2 }) - PROBLEM_MAX && mod > cons);
  assert.ok(s({ btl: 2, ntl: 2, atl: 2 }, [slab]) < s({ btl: 2, ntl: 2, atl: 2 }));
});

test('scoreZone: upside down costs the surface, right side up adds', async () => {
  const { scoreZone } = await import('../scripts/lib.mjs');
  const zone = { id: 'x', baseFt: 4000, topFt: 6000, driveMin: 90 };
  const wx = { snowIn: 6, slr: 12 };
  const base = scoreZone({ zone, wx, month: 1 });
  const ud = scoreZone({ zone, wx, month: 1, stack: { kind: 'upsideDown', depth: 6, upper: 8, lower: 15 } });
  const deep = scoreZone({ zone, wx, month: 1, stack: { kind: 'upsideDown', depth: 20, upper: 8, lower: 15 } });
  const rs = scoreZone({ zone, wx, month: 1, stack: { kind: 'rightSideUp', depth: 6, upper: 16, lower: 10 } });
  assert.equal(ud.parts.surface, base.parts.surface - 8);
  assert.equal(deep.parts.surface, base.parts.surface);
  assert.equal(rs.parts.surface, base.parts.surface + 5);
  assert.ok(ud.snowReasons.some(r => /upside down/.test(r.t) && r.good === false));
  assert.ok(rs.snowReasons.some(r => /right side up/.test(r.t) && r.good === true));
  const nw = scoreZone({ zone, wx, month: 1, stack: { kind: 'rightSideUp', src: 'NWAC' } });
  assert.equal(nw.parts.surface, base.parts.surface + 5);
  assert.ok(nw.snowReasons.some(r => /^NWAC/.test(r.t)));
});
