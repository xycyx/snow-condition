// Wind by elevation band, the low-level flow direction, and the wind penalty on the snow index.
//
// Model 10 m wind is a grid-cell average over smoothed terrain (Open-Meteo's `elevation` setting only
// adjusts temperature), so it says little about a ridge. Free-air wind at 850 hPa (≈ 4,800 ft) and
// 700 hPa (≈ 9,900 ft), interpolated to the band's height, does. Each band mixes the two by exposure:
//   base (in the trees)  = 10 m wind
//   skiing elevation     = ½ (10 m + free air at that height)
//   top (ridges, alpine) = 0.8 × free air at the top, or NWAC's ridgeline forecast when it has one
// The flow direction is the 850 hPa wind: the low-level flow that decides who gets the snow and which
// aspects get loaded (easterly gap flow through the passes vs. onshore westerly, and so on).

const HOUR = 3600e3;
const MODELS = ['ecmwf_ifs', 'gfs_seamless'];
const VARS = ['wind_speed_10m', 'wind_gusts_10m', 'wind_speed_850hPa', 'wind_direction_850hPa', 'wind_speed_700hPa', 'wind_direction_700hPa'];
const FT850 = 4800, FT700 = 9900;
const ASP = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const ASP_ZH = { N: '北', NE: '东北', E: '东', SE: '东南', S: '南', SW: '西南', W: '西', NW: '西北' };
const interp = (x, pts) => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [a, fa] = pts[i - 1], [b, fb] = pts[i]; return fa + (fb - fa) * (x - a) / (b - a); }
  return pts[pts.length - 1][1];
};

export function windUrl(lat, lon) {
  const p = new URLSearchParams({
    latitude: lat, longitude: lon, hourly: VARS.join(','), models: MODELS.join(','),
    wind_speed_unit: 'mph', timezone: 'GMT', past_days: '1', forecast_days: '8',
  });
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}

/** Vector mean of directions (deg, "from") weighted by speed. */
function meanDir(pairs) {
  let u = 0, v = 0;
  for (const [s, d] of pairs) { if (s == null || d == null) continue; u += s * Math.sin(d * Math.PI / 180); v += s * Math.cos(d * Math.PI / 180); }
  if (!u && !v) return null;
  return (Math.atan2(u, v) * 180 / Math.PI + 360) % 360;
}
const mean = a => { const v = a.filter(x => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };

/** Open-Meteo → hourly rows, averaged over the models: {t, w10, g10, w850, d850, w700, d700}. */
export function parseWind(json) {
  const h = json?.hourly;
  if (!h?.time) return [];
  const get = (k, m, i) => h[`${k}_${m}`]?.[i] ?? null;
  return h.time.map((s, i) => {
    const row = { t: Date.parse(s + 'Z') };
    row.w10 = mean(MODELS.map(m => get('wind_speed_10m', m, i)));
    row.g10 = mean(MODELS.map(m => get('wind_gusts_10m', m, i)));
    row.w850 = mean(MODELS.map(m => get('wind_speed_850hPa', m, i)));
    row.w700 = mean(MODELS.map(m => get('wind_speed_700hPa', m, i)));
    row.d850 = meanDir(MODELS.map(m => [get('wind_speed_850hPa', m, i), get('wind_direction_850hPa', m, i)]));
    row.d700 = meanDir(MODELS.map(m => [get('wind_speed_700hPa', m, i), get('wind_direction_700hPa', m, i)]));
    return row;
  }).filter(r => r.w10 != null || r.w850 != null);
}

const freeAir = (r, ft) => {
  if (r.w850 == null) return r.w700;
  if (r.w700 == null) return r.w850;
  return interp(ft, [[FT850, r.w850], [FT700, r.w700]]);
};
export const compass = d => (d == null ? null : ASP[Math.round(d / 45) % 8]);
const COMPASS_DEG = { N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5, S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5 };

/** Lee (loading) aspects for wind from `deg`: the three aspects facing away from it. */
export function leeAspects(deg) {
  if (deg == null) return [];
  const c = Math.round(((deg + 180) % 360) / 45) % 8;
  return [ASP[(c + 7) % 8], ASP[c], ASP[(c + 1) % 8]];
}

/** Flow type from the 850 hPa direction (deg the wind comes from). */
export function flowType(deg, mph, zoneId = '') {
  if (deg == null) return null;
  if (mph != null && mph < 8) return { k: 'light', zh: '低层风很弱，没有明显的气流方向', en: 'Light low-level wind, no clear flow' };
  if (zoneId === 'baker' && (deg >= 340 || deg < 80)) {
    return { k: 'outflow', zh: '偏北/东北风：Fraser 河谷冷空气外流，Baker 一带冷、风大，西南坡背风积雪', en: 'Northerly / northeasterly: Fraser outflow, cold and windy around Baker, loading on southwest aspects' };
  }
  if (deg >= 45 && deg < 135) {
    return { k: 'east', zh: '东风（离岸气流）：冷空气从东边穿过山口往西灌，Snoqualmie、Stevens 等山口口子上风最大，西坡背风积雪；一般干冷，雪少',
      en: 'Easterly (offshore) flow: cold air pushes west through the passes, strongest gap winds at Snoqualmie and Stevens, loading on west aspects; usually cold and dry' };
  }
  if (deg >= 135 && deg < 200) {
    return { k: 'south', zh: '南风：锋面前的暖湿气流，雪线往往上升，山脊风大', en: 'Southerly flow: warm, moist pre-frontal air; snow levels tend to rise, windy ridges' };
  }
  if (deg >= 200 && deg < 290) {
    return { k: 'west', zh: '西风/西南风（向岸气流）：太平洋水汽，西坡迎风多雪，东坡背风；wind slab 多在东北到东南坡',
      en: 'Westerly / southwesterly (onshore) flow: Pacific moisture, most snow on the windward west slopes; wind slabs on NE–SE aspects' };
  }
  return { k: 'north', zh: '西北风/北风：锋后冷空气，常有阵雪和普吉特湾汇聚带（PSCZ），雪轻', en: 'Northwesterly / northerly: post-frontal cold air, showers and the Puget Sound Convergence Zone, light snow' };
}

// Wind penalty on the ski index: fixed steps on the touring-hours sustained wind, one table for the skiing
// elevation (what you ski in) and a gentler one for the ridges (wind crust, scoured and loaded slopes; you can stay
// off them). The penalty is the LARGER of the two, not their sum. The steps follow the blowing-snow threshold:
// dry snow starts to drift at a 10 m wind of about 7.7 m/s ≈ 17 mph (Li & Pomeroy 1997, J. Geophys. Res.), so
// above ~17 mph the surface is being rearranged (wind slab, wind crust, sastrugi) and the penalty climbs quickly.
// Storm days take 40% off (deep new snow in the trees still skis), but not when the skiing elevation itself is at
// 25 mph or more. Wind that keeps changing direction (or opposite low-level and upper winds) leaves no sheltered
// aspect, so it costs up to 8 more.
export const WIND_STEPS = {
  ski: [[10, 0], [17, 5], [25, 12], [32, 22], [40, 32], [Infinity, 45]], // [below mph, points]
  top: [[20, 0], [30, 5], [40, 10], [50, 18], [Infinity, 26]],
};
export const stepOf = (mph, steps) => mph == null ? null : steps.find(([lim]) => mph < lim)[1];

/** Wind for one day's touring hours (plus the night before for the flow that brought the snow). */
export function windDay(rows, win, B, { nwacHi = null, nwacDir = null, zoneId = '' } = {}) {
  const H = rows.filter(r => r.t > win.tour[0] && r.t <= win.tour[1]);
  if (!H.length) return null;
  const mx = a => { const v = a.filter(x => x != null); return v.length ? Math.round(Math.max(...v)) : null; };
  const avg = a => { const v = mean(a); return v == null ? null : Math.round(v); };
  const ski = H.map(r => (r.w10 != null && freeAir(r, B.ski) != null ? 0.5 * (r.w10 + freeAir(r, B.ski)) : r.w10 ?? freeAir(r, B.ski)));
  const top = H.map(r => (freeAir(r, B.top) != null ? 0.8 * freeAir(r, B.top) : null));
  const bands = {
    base: { ft: B.base, mph: avg(H.map(r => r.w10)), max: mx(H.map(r => r.w10)), gust: mx(H.map(r => r.g10)) },
    ski: { ft: B.ski, mph: avg(ski), max: mx(ski), gust: mx(H.map(r => r.g10)) },
    top: { ft: B.top, mph: avg(top), max: mx(top), src: 'model' },
  };
  if (nwacHi != null) Object.assign(bands.top, { mph: Math.round(nwacHi * 0.8), max: nwacHi, src: 'NWAC' });
  // Flow: over the snowfall window and the touring day.
  const F = rows.filter(r => r.t > win.accum[0] && r.t <= win.tour[1]);
  const d850 = meanDir(F.map(r => [r.w850, r.d850])), d700 = meanDir(F.map(r => [r.w700, r.d700]));
  const w850 = mean(F.map(r => r.w850));
  const flow = flowType(d850, w850, zoneId);
  const shear = d850 != null && d700 != null && Math.abs(((d700 - d850 + 540) % 360) - 180) > 90;
  // How much the wind direction wanders over the snowfall window and the day: 1 = steady, 0 = all over the place
  // (speed-weighted mean resultant length of the 850 and 700 hPa winds above 10 mph).
  const vec = F.flatMap(r => [[r.w850, r.d850], [r.w700, r.d700]]).filter(([sp, d]) => sp != null && d != null && sp >= 10);
  let su = 0, sv = 0, sw = 0;
  for (const [sp, d] of vec) { su += sp * Math.sin(d * Math.PI / 180); sv += sp * Math.cos(d * Math.PI / 180); sw += sp; }
  const steady = vec.length >= 4 && sw ? Math.round(Math.hypot(su, sv) / sw * 100) / 100 : null;
  const ridgeDeg = nwacDir && COMPASS_DEG[nwacDir.toUpperCase()] != null ? COMPASS_DEG[nwacDir.toUpperCase()] : d700 ?? d850;
  return {
    bands,
    flow: flow && { ...flow, deg: d850 == null ? null : Math.round(d850), dir: compass(d850), mph: w850 == null ? null : Math.round(w850) },
    aloft: d700 == null ? null : { deg: Math.round(d700), dir: compass(d700), mph: Math.round(mean(F.map(r => r.w700)) ?? 0) },
    shear, steady,
    ridgeDir: compass(ridgeDeg), ridgeDirSrc: nwacDir ? 'NWAC' : 'model',
    lee: leeAspects(ridgeDeg),
  };
}

/** → { total, ski: {mph, pts}, top: {mph, pts}, from: 'ski'|'top'|null, raw, storm, vary: {pts, steady, shear} } */
export function windPenalty(w, { storm = false } = {}) {
  if (!w?.bands) return null;
  const ski = { mph: w.bands.ski?.mph ?? null }, top = { mph: w.bands.top?.mph ?? null };
  ski.pts = stepOf(ski.mph, WIND_STEPS.ski); top.pts = stepOf(top.mph, WIND_STEPS.top);
  if (ski.pts == null && top.pts == null) return null;
  const base = Math.max(ski.pts ?? 0, top.pts ?? 0);
  const from = base === 0 ? null : (ski.pts ?? 0) >= (top.pts ?? 0) ? 'ski' : 'top';
  // Wandering or sheared wind only matters when it is strong enough to move snow.
  const moving = (ski.mph ?? 0) >= 12 || (top.mph ?? 0) >= 25;
  const varyPts = !moving ? 0 : (w.steady != null && w.steady < 0.5) ? 8 : (w.steady != null && w.steady < 0.7) || w.shear ? 4 : 0;
  const raw = base + varyPts;
  const soften = storm && (ski.mph ?? 0) < 25;
  return { total: soften ? Math.round(raw * 0.6) : raw, raw, ski, top, from, storm: soften,
    vary: varyPts ? { pts: varyPts, steady: w.steady ?? null, shear: !!w.shear } : null };
}

export { ASP_ZH };
