// Ensembles (ECMWF ENS 51 members + GEFS 31 members via Open-Meteo) for the mid and long range,
// and an agreement measure used for every forecast shown on the page.

import { slrFromTw } from './lib.mjs';

const r1 = v => (v == null ? null : Math.round(v * 10) / 10);

export const ENS_MODELS = ['ecmwf_ifs025', 'gfs025'];

export function ensembleUrl(lat, lon, elevM) {
  const p = new URLSearchParams({
    latitude: lat, longitude: lon, elevation: Math.round(elevM),
    models: ENS_MODELS.join(','),
    daily: 'snowfall_sum,precipitation_sum,rain_sum,temperature_2m_max,temperature_2m_min,wind_gusts_10m_max',
    hourly: 'snowfall,wet_bulb_temperature_2m',
    timezone: 'America/Los_Angeles', forecast_days: '16',
    precipitation_unit: 'inch', temperature_unit: 'fahrenheit', wind_speed_unit: 'mph',
  });
  return `https://ensemble-api.open-meteo.com/v1/ensemble?${p}`;
}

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
    const s = (adj.length ? adj.map(([, v]) => v.snow) : col('snowfall_sum', i)).sort((a, b) => a - b);
    if (!s.length) return null;
    const slrs = adj.filter(([, v]) => v.water >= 0.05).map(([, v]) => v.snow / v.water).sort((a, b) => a - b);
    const adjMed = m => { const a = adj.filter(([k]) => k.includes(m)).map(([, v]) => v.snow).sort((x, y) => x - y); return a.length ? quantile(a, 0.5) : null; };
    const rain = col('rain_sum', i);
    const med = (v, m) => { const a = (m ? colModel(v, i, m) : col(v, i)).sort((x, y) => x - y); return quantile(a, 0.5); };
    return {
      date, n: s.length,
      snow: { p10: r1(quantile(s, 0.1)), p50: r1(quantile(s, 0.5)), p90: r1(quantile(s, 0.9)) },
      pSnow6: Math.round(100 * s.filter(x => x >= 6).length / s.length),
      pRain: rain.length ? Math.round(100 * rain.filter(x => x >= 0.1).length / rain.length) : null,
      rainP50: r1(quantile(rain.sort((a, b) => a - b), 0.5)),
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

/** Weekly totals from ensemble days, using member-independent medians (approximate). */
export function weekTotals(days) {
  const wk = (a) => a.length ? {
    from: a[0].date, to: a[a.length - 1].date,
    p10: r1(a.reduce((s, d) => s + d.snow.p10, 0)), p50: r1(a.reduce((s, d) => s + d.snow.p50, 0)), p90: r1(a.reduce((s, d) => s + d.snow.p90, 0)),
    rainDays: a.filter(d => d.pRain >= 40).length,
  } : null;
  return [wk(days.slice(1, 8)), wk(days.slice(8, 16))];
}
