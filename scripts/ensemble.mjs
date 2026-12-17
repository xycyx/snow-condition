// Ensembles (ECMWF ENS 51 members + GEFS 31 members via Open-Meteo) for the mid and long range,
// and an agreement measure used for every forecast shown on the page.

import { slrFromTw } from './lib.mjs';

const r1 = v => (v == null ? null : Math.round(v * 10) / 10);

export const ENS_MODELS = ['ecmwf_ifs025', 'gfs025'];

// lat, lon and elevM may be arrays (several locations in one request: Open-Meteo then returns an array).
const join = v => Array.isArray(v) ? v.join(',') : v;
const elev = v => Array.isArray(v) ? v.map(Math.round).join(',') : Math.round(v);

export function ensembleUrl(lat, lon, elevM, tz = 'America/Los_Angeles') {
  const p = new URLSearchParams({
    latitude: join(lat), longitude: join(lon), elevation: elev(elevM),
    models: ENS_MODELS.join(','),
    daily: 'snowfall_sum,precipitation_sum,rain_sum,temperature_2m_max,temperature_2m_min,wind_gusts_10m_max',
    hourly: 'snowfall,wet_bulb_temperature_2m',
    timezone: tz, forecast_days: '16',
    precipitation_unit: 'inch', temperature_unit: 'fahrenheit', wind_speed_unit: 'mph',
  });
  return `https://ensemble-api.open-meteo.com/v1/ensemble?${p}`;
}

const r2 = x => x == null ? null : Math.round(x * 100) / 100;

export function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** → [{date, n, snow:{p10,p50,p90}, pSnow6, pRain, rainP50, tMaxP50, tMinP50, gustP50, byModel:{ecmwf, gfs}}] */
/**
 * Hourly snowfall per member, re-scaled from Open-Meteo's fixed 7:1 to a wet-bulb based ratio.
 * → { [memberSuffix]: { [date]: {snow, water} } }
 */
export function memberDaySnow(h) {
  const out = {};
  if (!h?.time) return out;
  for (const k of Object.keys(h)) {
    if (!k.startsWith('snowfall_')) continue;
    const suf = k.slice('snowfall'.length);
    const sn = h[k], tw = h['wet_bulb_temperature_2m' + suf] || [];
    const m = out[suf] = {};
    for (let i = 0; i < h.time.length; i++) {
      if (sn[i] == null) continue;
      const date = h.time[i].slice(0, 10);
      const d = m[date] || (m[date] = { snow: 0, water: 0 });
      const water = sn[i] / 7;
      const r = slrFromTw(tw[i] == null ? null : (tw[i] - 32) * 5 / 9); // °F → °C
      d.water += water;
      d.snow += water * (r == null || r === 0 ? 7 : r);
    }
  }
  return out;
}

export function parseEnsemble(json) {
  const d = json?.daily;
  if (!d?.time) return [];
  const mem = memberDaySnow(json.hourly);
  const memKeys = Object.keys(mem);
  // Keys look like snowfall_sum_ecmwf_ifs025_ensemble (control) and snowfall_sum_member07_ecmwf_ifs025_ensemble.
  const keys = v => Object.keys(d).filter(k => k.startsWith(v + '_'));
  const col = (v, i) => keys(v).map(k => d[k][i]).filter(x => x != null);
  const colModel = (v, i, m) => Object.keys(d).filter(k => k.startsWith(v + '_') && k.includes(m)).map(k => d[k][i]).filter(x => x != null);
  return d.time.map((date, i) => {
    const adj = memKeys.map(k => [k, mem[k][date]]).filter(([, v]) => v);
    // Each member's snow this day, kept so weekly totals can add up members (not quantiles).
    const byMember = adj.length ? Object.fromEntries(adj.map(([k, v]) => [k, v.snow]))
      : Object.fromEntries(keys('snowfall_sum').filter(k => d[k][i] != null).map(k => [k, d[k][i]]));
    const s = Object.values(byMember).sort((a, b) => a - b);
    if (!s.length) return null;
    const slrs = adj.filter(([, v]) => v.water >= 0.05).map(([, v]) => v.snow / v.water).sort((a, b) => a - b);
    const adjMed = m => { const a = adj.filter(([k]) => k.includes(m)).map(([, v]) => v.snow).sort((x, y) => x - y); return a.length ? quantile(a, 0.5) : null; };
    const rain = col('rain_sum', i);
    const med = (v, m) => { const a = (m ? colModel(v, i, m) : col(v, i)).sort((x, y) => x - y); return quantile(a, 0.5); };
    return {
      date, n: s.length,
      snow: { p10: r1(quantile(s, 0.1)), p25: r1(quantile(s, 0.25)), p50: r1(quantile(s, 0.5)), p75: r1(quantile(s, 0.75)), p90: r1(quantile(s, 0.9)) },
      members: byMember,
      pSnow6: Math.round(100 * s.filter(x => x >= 6).length / s.length),
      pRain: rain.length ? Math.round(100 * rain.filter(x => x >= 0.1).length / rain.length) : null,
      rainP50: r1(quantile(rain.sort((a, b) => a - b), 0.5)),
      waterP50: r2(quantile(col('precipitation_sum', i).sort((a, b) => a - b), 0.5)),
      tMaxP50: Math.round(med('temperature_2m_max')),
      tMinP50: Math.round(med('temperature_2m_min')),
      gustP50: Math.round(med('wind_gusts_10m_max')),
      slr: slrs.length >= 5 ? r1(quantile(slrs, 0.5)) : null,
      byModel: adj.length ? { ECMWF: r1(adjMed('ecmwf')), GEFS: r1(adjMed('gefs')) } : { ECMWF: r1(med('snowfall_sum', 'ecmwf')), GEFS: r1(med('snowfall_sum', 'gefs')) },
    };
  }).filter(Boolean);
}

/**
 * Agreement between forecasts of new snow: lo/hi = min/max of the models (or p10/p90 of an ensemble).
 * → { level: 'good'|'fair'|'poor', zh }
 */
export function agreement({ lo, mid, hi, rainSplit = false }) {
  if (mid == null || lo == null || hi == null) return null;
  if (rainSplit) return { level: 'poor', zh: '雨雪分歧', en: 'rain/snow split' };
  if (hi < 2) return { level: 'good', zh: '一致：基本无雪', en: 'agree: little snow' };
  const spread = hi - lo;
  const rel = spread / Math.max(mid, 3);
  if (spread <= 3 || rel <= 0.8) return { level: 'good', zh: '一致', en: 'agree' };
  if (rel <= 1.6) return { level: 'fair', zh: '有分歧', en: 'some spread' };
  return { level: 'poor', zh: '分歧大', en: 'disagree' };
}

/**
 * Weekly totals: each member's snow added up over the week, then the quantiles of those totals. (Adding the daily
 * 10% and 90% instead made the range far too wide: a member's dry days and snowy days don't line up like that.)
 * Falls back to adding daily quantiles when the members aren't there.
 */
export function weekTotals(days) {
  const wk = a => {
    if (!a.length) return null;
    const ids = Object.keys(a[0].members || {}).filter(k => a.every(d => d.members?.[k] != null));
    const base = { from: a[0].date, to: a[a.length - 1].date, rainDays: a.filter(d => d.pRain >= 40).length };
    if (ids.length >= 5) {
      const t = ids.map(k => a.reduce((s, d) => s + d.members[k], 0)).sort((x, y) => x - y);
      return { ...base, p10: r1(quantile(t, 0.1)), p25: r1(quantile(t, 0.25)), p50: r1(quantile(t, 0.5)), p75: r1(quantile(t, 0.75)), p90: r1(quantile(t, 0.9)), n: ids.length };
    }
    const sum = k => r1(a.reduce((s, d) => s + (d.snow[k] ?? 0), 0));
    return { ...base, p10: sum('p10'), p25: sum('p25'), p50: sum('p50'), p75: sum('p75'), p90: sum('p90'), approx: true };
  };
  return [wk(days.slice(1, 8)), wk(days.slice(8, 16))];
}

// ---- Ridge wind and snow level from the ECMWF ensemble (51 members) ----
// GEFS on Open-Meteo has no pressure levels, and freezing_level_height is empty for both ensembles, so:
//   ridge wind = 0.8 × free-air wind at the zone's top, interpolated between 850 hPa (≈ 4,800 ft) and
//     700 hPa (≈ 9,900 ft), the same rule as scripts/wind.mjs; direction from the nearer level;
//   freezing level = where the temperature profile (2 m at the skiing elevation, 850, 700 hPa) crosses 32 °F;
//   snow level ≈ freezing level − 1,000 ft (snow usually reaches ~1,000 ft below the 0 °C level before melting).
// Daytime hours (6–18) for wind; hours with precipitation (else daytime) for the snow level.
const XVARS = ['temperature_2m', 'precipitation', 'cloud_cover', 'wind_speed_850hPa', 'wind_direction_850hPa', 'wind_speed_700hPa', 'wind_direction_700hPa', 'temperature_850hPa', 'temperature_700hPa'];
const FT850 = 4800, FT700 = 9900;
export const SNOW_BELOW_FZL_FT = 1000;

export function ensExtrasUrl(lat, lon, elevM, tz = 'America/Los_Angeles') {
  const p = new URLSearchParams({
    latitude: join(lat), longitude: join(lon), elevation: elev(elevM), models: 'ecmwf_ifs025',
    hourly: XVARS.join(','), timezone: tz, forecast_days: '16',
    precipitation_unit: 'inch', temperature_unit: 'fahrenheit', wind_speed_unit: 'mph',
  });
  return `https://ensemble-api.open-meteo.com/v1/ensemble?${p}`;
}

/** Height (ft) where a profile [[ft, °F], …] (ascending) first drops to 32 °F; extrapolated below the ground if it is already freezing. */
export function freezingLevelFt(profile) {
  const p = profile.filter(([, t]) => t != null);
  if (p.length < 2) return null;
  // Outside the profile, extend it with the lowest (or highest) layer's lapse rate, held between a moist
  // (3.5 °F / 1,000 ft) and a dry adiabat (5.4 °F / 1,000 ft). A 2 m temperature only a few hundred feet from
  // 850 hPa can give an unphysical gradient (a cold surface layer under milder air: 16 °F at 850 hPa, 4 °F at
  // 2 m 300 ft higher reads as 40 °F / 1,000 ft), which would leave the freezing level stuck near 850 hPa.
  const lapseOf = (a, b) => Math.min(5.4, Math.max(3.5, (a[1] - b[1]) / ((b[0] - a[0]) / 1000)));
  if (p[0][1] <= 32) { // freezing at the lowest point: extend downward
    const lapse = lapseOf(p[0], p[p.length - 1]);
    return Math.max(0, Math.round(p[0][0] - (32 - p[0][1]) / lapse * 1000));
  }
  for (let i = 1; i < p.length; i++) {
    const [z0, t0] = p[i - 1], [z1, t1] = p[i];
    if (t1 <= 32) return Math.round(z0 + (t0 - 32) / (t0 - t1) * (z1 - z0));
  }
  const [z0, t0] = p[p.length - 2], [z1, t1] = p[p.length - 1]; // still above freezing at 700 hPa
  const lapse = lapseOf([z0, t0], [z1, t1]);
  return Math.round(z1 + (t1 - 32) / lapse * 1000);
}

const circMean = pairs => {
  let x = 0, y = 0;
  for (const [w, d] of pairs) if (w != null && d != null) { x += w * Math.sin(d * Math.PI / 180); y += w * Math.cos(d * Math.PI / 180); }
  return x || y ? Math.round((Math.atan2(x, y) * 180 / Math.PI + 360) % 360) : null;
};

/** → { [date]: { wind: {p25, p50, p75, dir}, sky: {p25, p50, p75, pClear, pOvercast}, snowLevel: {p25, p50, p75} } } */
export function parseEnsExtras(json, { elevFt, topFt }) {
  const h = json?.hourly;
  if (!h?.time) return {};
  const sufs = Object.keys(h).filter(k => k.startsWith('temperature_850hPa_')).map(k => k.slice('temperature_850hPa_'.length));
  const v = (name, s, i) => h[`${name}_${s}`]?.[i] ?? null;
  const byDate = {};
  for (let i = 0; i < h.time.length; i++) (byDate[h.time[i].slice(0, 10)] ||= []).push(i);
  const useLow = topFt < (FT850 + FT700) / 2;
  const out = {};
  for (const [date, idx] of Object.entries(byDate)) {
    const day = idx.filter(i => { const hr = +h.time[i].slice(11, 13); return hr >= 6 && hr <= 18; });
    const winds = [], dirs = [], levels = [], skies = [];
    // Sky: each member's mean cloud cover over touring hours (7–16).
    const tour = idx.filter(i => { const hr = +h.time[i].slice(11, 13); return hr >= 7 && hr <= 16; });
    for (const s of sufs) {
      const cc = tour.map(i => v('cloud_cover', s, i)).filter(x => x != null);
      if (cc.length >= 5) skies.push(cc.reduce((x, y) => x + y) / cc.length);
    }
    for (const s of sufs) {
      const sp = day.map(i => {
        const a = v('wind_speed_850hPa', s, i), b = v('wind_speed_700hPa', s, i);
        if (a == null || b == null) return null;
        return 0.8 * (a + (b - a) * Math.min(1, Math.max(0, (topFt - FT850) / (FT700 - FT850))));
      }).filter(x => x != null);
      if (sp.length) winds.push(sp.reduce((x, y) => x + y) / sp.length);
      const lvl = useLow ? '850hPa' : '700hPa';
      dirs.push(...day.map(i => [v(`wind_speed_${lvl}`, s, i), v(`wind_direction_${lvl}`, s, i)]));
      const wet = idx.filter(i => (v('precipitation', s, i) ?? 0) >= 0.01);
      const hrs = wet.length >= 2 ? wet : day;
      const fz = hrs.map(i => freezingLevelFt([[elevFt, v('temperature_2m', s, i)], [FT850, v('temperature_850hPa', s, i)], [FT700, v('temperature_700hPa', s, i)]].sort((a, b) => a[0] - b[0]))).filter(x => x != null);
      if (fz.length) levels.push(fz.reduce((x, y) => x + y) / fz.length - SNOW_BELOW_FZL_FT);
    }
    if (winds.length < 5 && levels.length < 5 && skies.length < 5) continue;
    winds.sort((a, b) => a - b); levels.sort((a, b) => a - b); skies.sort((a, b) => a - b);
    const q = (a, p) => a.length >= 5 ? quantile(a, p) : null;
    const r5 = x => x == null ? null : Math.round(x / 5) * 5, r100 = x => x == null ? null : Math.max(0, Math.round(x / 100) * 100);
    out[date] = {
      wind: winds.length >= 5 ? { p25: r5(q(winds, 0.25)), p50: Math.round(q(winds, 0.5)), p75: r5(q(winds, 0.75)), dir: circMean(dirs) } : null,
      // pClear: share of members with a mostly clear day (under 40 % cloud); pOvercast: over 85 %.
      sky: skies.length >= 5 ? { p25: Math.round(q(skies, 0.25)), p50: Math.round(q(skies, 0.5)), p75: Math.round(q(skies, 0.75)),
        pClear: Math.round(100 * skies.filter(x => x < 40).length / skies.length), pOvercast: Math.round(100 * skies.filter(x => x > 85).length / skies.length) } : null,
      snowLevel: levels.length >= 5 ? { p25: r100(q(levels, 0.25)), p50: r100(q(levels, 0.5)), p75: r100(q(levels, 0.75)) } : null,
    };
  }
  return out;
}
