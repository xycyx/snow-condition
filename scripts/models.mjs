// Numerical weather models: Open-Meteo (ECMWF IFS/AIFS, GFS, ICON, HRDPS, HRRR, NBM) and the Windy Point Forecast API.
import { sumOver, valuesOver, max, conv, slrFromTw } from './lib.mjs';
import { freezingLevelFt } from './ensemble.mjs';

const HOUR = 3600e3;
const FT850 = 4800, FT700 = 9900; // standard-atmosphere heights of 850 and 700 hPa

export const OPEN_METEO_MODELS = [
  { id: 'ecmwf_ifs', label: 'ECMWF IFS', note: '欧洲中期预报中心主模型，9 km' },
  { id: 'ecmwf_aifs025_single', label: 'ECMWF AIFS', note: 'ECMWF 的 AI 模型，25 km' },
  // gfs_global, not gfs_seamless: in the US the seamless GFS is HRRR for the first two days, which counted HRRR twice.
  { id: 'gfs_global', label: 'GFS', note: '美国全球模型' },
  { id: 'icon_seamless', label: 'ICON', note: '德国气象局模型' },
  { id: 'gem_hrdps_continental', label: 'HRDPS', note: '加拿大 2.5 km 高分辨率，约 48 小时' },
  { id: 'ncep_hrrr_conus', label: 'HRRR', note: '美国 3 km 快速更新，约 48 小时' },
  { id: 'ncep_nbm_conus', label: 'NBM', note: 'NWS 多模型混合' },
];

/** elevM may be a list: one request returns one result per elevation (an array). */
export function openMeteoUrl(lat, lon, elevM) {
  const el = [].concat(elevM);
  const p = new URLSearchParams({
    latitude: el.map(() => lat).join(','), longitude: el.map(() => lon).join(','), elevation: el.map(Math.round).join(','),
    hourly: 'snowfall,precipitation,temperature_2m,wind_gusts_10m,wind_speed_850hPa,wind_direction_850hPa,wind_speed_700hPa,wind_direction_700hPa,wet_bulb_temperature_2m,temperature_850hPa,temperature_700hPa,cloud_cover,cloud_cover_low,relative_humidity_850hPa,relative_humidity_700hPa,visibility',
    models: OPEN_METEO_MODELS.map(m => m.id).join(','),
    timezone: 'GMT', past_days: '1', forecast_days: '9',
  });
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}

/** Open-Meteo hourly values are totals for the preceding hour. → { [modelId]: {snow, precip, gust, temp} series } */
export function parseOpenMeteo(json) {
  const h = json?.hourly;
  if (!h?.time) return {};
  const t = h.time.map(s => Date.parse(s + 'Z'));
  const series = (key, f) => {
    const a = h[key];
    if (!a || !a.some(v => v != null)) return null;
    return a.map((v, i) => ({ start: t[i] - HOUR, end: t[i], value: v == null ? null : f(v) })).filter(x => x.value != null);
  };
  const out = {};
  for (const m of OPEN_METEO_MODELS) {
    // Open-Meteo snowfall is water × 7 (a fixed 7:1). Turn it back into water and apply a
    // snow-to-liquid ratio from the wet-bulb temperature and wind instead.
    const water = series(`snowfall_${m.id}`, v => v / 0.7 / 25.4); // cm of 7:1 snow → inches of water
    if (!water) continue;
    const tw = h[`wet_bulb_temperature_2m_${m.id}`] || [];
    const gu = h[`wind_gusts_10m_${m.id}`] || [];
    const idx = new Map(t.map((x, i) => [x, i]));
    const snow = water.map(p => {
      const i = idx.get(p.end);
      const r = slrFromTw(tw[i], gu[i] != null ? conv.kmhToMph(gu[i]) : 0);
      return { ...p, value: p.value * (r == null ? 7 : r || 7) };
    });
    // Freezing level from each model's own temperature profile (2 m at this elevation, 850 and 700 hPa), the same
    // way for every model. Open-Meteo's freezing_level_height differs by model: with a warm layer over cold air GFS
    // reports the low crossing and ICON the high one, and GFS reads 0 whenever the ground is frozen.
    const elevFt = (json.elevation ?? 0) * 3.28084;
    const t2 = h[`temperature_2m_${m.id}`] || [], t85 = h[`temperature_850hPa_${m.id}`] || [], t70 = h[`temperature_700hPa_${m.id}`] || [];
    const cf = c => (c == null ? null : c * 9 / 5 + 32);
    const fz = t85.some(v => v != null) ? t.map((x, i) => {
      if (t85[i] == null || t70[i] == null) return null;
      const prof = [[elevFt, cf(t2[i])], [FT850, cf(t85[i])], [FT700, cf(t70[i])]].sort((a, b) => a[0] - b[0]);
      const v = freezingLevelFt(prof);
      return v == null ? null : { start: x - HOUR, end: x, value: v };
    }).filter(Boolean) : null;
    const vis = visibilitySeries({
      t, elevFt, snow, h, id: m.id,
      gust: gu.map(v => (v == null ? null : conv.kmhToMph(v))), temp: t2.map(cf),
    });
    out[m.id] = {
      label: m.label, note: m.note, source: 'Open-Meteo',
      vis,
      snow, water,
      fzl: fz || [],
      precip: series(`precipitation_${m.id}`, conv.mmToIn) || [],
      gust: series(`wind_gusts_10m_${m.id}`, conv.kmhToMph) || [],
      w85: series(`wind_speed_850hPa_${m.id}`, conv.kmhToMph) || [], d85: series(`wind_direction_850hPa_${m.id}`, v => v) || [],
      w70: series(`wind_speed_700hPa_${m.id}`, conv.kmhToMph) || [], d70: series(`wind_direction_700hPa_${m.id}`, v => v) || [],
      temp: series(`temperature_2m_${m.id}`, conv.cToF) || [],
      cloud: series(`cloud_cover_${m.id}`, v => v) || [],
      end: snow[snow.length - 1].end,
    };
  }
  return out;
}

/**
 * Visibility at the skiing elevation, hour by hour: 0 good, 1 flat light (overcast), 2 poor, 3 whiteout.
 * In cloud = the relative humidity at this height (850/700 hPa, interpolated) is 90 % or more, or the model's
 * visibility is under 1 km, or it is precipitating (0.3 mm/h or more) under 80 %+ low cloud (total cloud when a model
 * has no low cloud). Models rarely reach 95 % in a grid cell even inside cloud, and their visibility is at the grid's
 * (lower) ground: on 2026-12-18 at Crystal it snowed all day in cloud while the RH read 86–94 % and ECMWF showed
 * 2.5–7 km, so the old 95 % rule gave 10 % poor hours against about 90 % with these rules. Poor = in cloud, or snowing 0.5″/h or more, or blowing snow (gusts 30+ mph on snow
 * from the last 24 h, at or below 30 °F). Whiteout = in cloud and snowing 0.3″/h or more or blowing snow,
 * or visibility under 400 m. Models with neither humidity aloft nor visibility give nothing.
 */
export function visibilitySeries({ t, elevFt, snow, h, id, gust, temp }) {
  const r85 = h[`relative_humidity_850hPa_${id}`] || [], r70 = h[`relative_humidity_700hPa_${id}`] || [];
  const vv = h[`visibility_${id}`] || [], cc = h[`cloud_cover_${id}`] || [];
  const lo = h[`cloud_cover_low_${id}`] || [], pr = h[`precipitation_${id}`] || [];
  const hasRh = r85.some(v => v != null), hasVis = vv.some(v => v != null);
  if (!hasRh && !hasVis) return [];
  const snowAt = new Map(snow.map(p => [p.end, p.value]));
  const f = Math.min(1, Math.max(0, (elevFt - FT850) / (FT700 - FT850)));
  const out = [];
  for (let i = 0; i < t.length; i++) {
    const rh = r85[i] != null && r70[i] != null ? r85[i] + (r70[i] - r85[i]) * f : r85[i] ?? null;
    const vis = vv[i];
    if (rh == null && vis == null) continue;
    const sn = snowAt.get(t[i]) ?? 0;
    let recent = 0;
    for (let k = Math.max(0, i - 23); k <= i; k++) recent += snowAt.get(t[k]) ?? 0;
    const blowing = (gust[i] ?? 0) >= 30 && recent >= 2 && (temp[i] ?? 99) <= 30;
    const wetCloud = (pr[i] ?? 0) >= 0.3 && (lo[i] ?? cc[i] ?? 0) >= 80;
    const inCloud = (rh != null && rh >= 90) || (vis != null && vis < 1000) || wetCloud;
    let cat = 0;
    if ((vis != null && vis < 400) || (inCloud && (sn >= 0.3 || blowing))) cat = 3;
    else if (inCloud || sn >= 0.5 || blowing) cat = 2;
    else if ((cc[i] ?? 0) >= 85) cat = 1;
    out.push({ start: t[i] - HOUR, end: t[i], value: cat });
  }
  return out;
}

export const WINDY_MODELS = {
  namConus: 'NAM 3 km', hrrrConus: 'HRRR', canHrdps: 'HRDPS', gfs: 'GFS', icon: 'ICON', iconEu: 'ICON-EU', arome: 'AROME',
};

export const WINDY_PARAM_SETS = [
  ['temp', 'precip', 'snowPrecip', 'windGust'],
  ['temp', 'precip', 'windGust'],
  ['temp', 'precip'],
];

export function windyBody(lat, lon, model, key, parameters = WINDY_PARAM_SETS[0]) {
  return { lat, lon, model, parameters, levels: ['surface'], key };
}

const unitConv = (u) => {
  u = String(u || '').toLowerCase();
  if (u === 'k') return v => (v - 273.15) * 9 / 5 + 32;
  if (u === 'm') return v => v / 0.0254;
  if (u === 'mm') return v => v / 25.4;
  if (u.startsWith('m*s') || u === 'm/s') return v => v * 2.236936;
  return v => v;
};

/** Windy v2 response → same shape as parseOpenMeteo entries. Accumulations are "past 3 h". */
export function parseWindy(json, model) {
  const ts = json?.ts;
  if (!Array.isArray(ts) || !ts.length) return null;
  const u = json.units || {};
  const series = (key, accum) => {
    const a = json[key];
    if (!Array.isArray(a)) return [];
    const f = unitConv(u[key]);
    return a.map((v, i) => {
      const step = i > 0 ? ts[i] - ts[i - 1] : 3 * HOUR;
      return { start: accum ? ts[i] - step : ts[i] - step / 2, end: accum ? ts[i] : ts[i] + step / 2, value: v == null ? null : f(v) };
    }).filter(x => x.value != null);
  };
  const precip = series('past3hprecip-surface', true);
  let snow = series('past3hsnowprecip-surface', true);
  // snowPrecip may be water equivalent: if it never exceeds total precipitation, convert at 10:1.
  const sp = snow.reduce((s, x) => s + x.value, 0), pp = precip.reduce((s, x) => s + x.value, 0);
  const isWE = snow.length && sp <= pp * 1.05 + 1e-6;
  if (isWE) snow = snow.map(x => ({ ...x, value: x.value * 10 }));
  const temp = series('temp-surface', false);
  let derived = false;
  if (!snow.length && precip.length && temp.length) {
    // No snow field: count precipitation as snow (10:1) when it is at or below 33°F.
    snow = precip.map(p => {
      const tt = temp.filter(t => t.end > p.start && t.start < p.end).map(t => t.value);
      return { ...p, value: tt.length && Math.max(...tt) <= 33 ? p.value * 10 : 0 };
    });
    derived = true;
  }
  if (!snow.length) return null;
  return {
    label: WINDY_MODELS[model] || model, source: 'Windy',
    note: derived ? '由降水和气温估算，10:1' : isWE ? 'SWE 按 10:1 换算成雪深' : '',
    snow, precip,
    gust: series('gust-surface', false),
    temp,
    end: snow[snow.length - 1].end,
  };
}

const r1 = v => (v == null ? null : Math.round(v * 10) / 10);

/** Per-model summary for each day window, plus next-72h total. */
export function summariseModel(m, wins, now) {
  const days = wins.map(w => {
    const covered = m.end >= w.accum[1];
    const snowIn = covered ? sumOver(m.snow, w.accum) : null;
    // Rain: precipitation falling while it's above ~33°F at the zone's elevation.
    let rainIn = null;
    if (covered && m.precip.length && m.temp.length) {
      rainIn = 0;
      for (const p of m.precip) {
        if (p.end <= w.accum[0] || p.start >= w.tour[1]) continue;
        const tt = valuesOver(m.temp, [p.start, p.end]);
        if (tt.length && max(tt) > 33.5) rainIn += p.value;
      }
    }
    const waterIn = covered && m.water ? sumOver(m.water, w.accum) : null;
    const fz = covered && m.fzl?.length ? valuesOver(m.fzl, [w.accum[0], w.tour[1]]).sort((a, b) => a - b) : [];
    return {
      snowIn: r1(snowIn),
      slr: waterIn >= 0.05 ? r1(snowIn / waterIn) : null,
      // This model's freezing level over the window: the middle hour and the highest hour.
      fzlFt: fz.length ? { mid: Math.round(fz[fz.length >> 1] / 100) * 100, hi: Math.round(fz[fz.length - 1] / 100) * 100 } : null,
      rainIn: r1(rainIn),
      gustMaxMph: covered ? Math.round(max(valuesOver(m.gust, w.tour)) ?? NaN) || null : null,
      tempMaxF: covered ? Math.round(max(valuesOver(m.temp, w.tour)) ?? NaN) || null : null,
      // Mean cloud cover (%) over touring hours.
      cloudPct: covered && m.cloud?.length ? (v => (v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null))(valuesOver(m.cloud, w.tour)) : null,
      // Share of touring hours (%) with poor visibility (in cloud, heavy or blowing snow), whiteout, flat light or worse.
      vis: covered && m.vis?.length ? (v => (v.length >= 5 ? {
        poor: Math.round(100 * v.filter(x => x >= 2).length / v.length),
        whiteout: Math.round(100 * v.filter(x => x >= 3).length / v.length),
        flat: Math.round(100 * v.filter(x => x >= 1).length / v.length),
      } : null))(valuesOver(m.vis, w.tour)) : null,
    };
  });
  const t0 = now.getTime();
  const end72 = t0 + 72 * HOUR;
  return {
    label: m.label, note: m.note, source: m.source,
    days,
    next72In: m.end >= end72 ? r1(sumOver(m.snow, [t0, end72])) : null,
    next48In: m.end >= t0 + 48 * HOUR ? r1(sumOver(m.snow, [t0, t0 + 48 * HOUR])) : null,
  };
}

export function median(a) {
  const v = a.filter(x => x != null).sort((x, y) => x - y);
  if (!v.length) return null;
  const k = Math.floor(v.length / 2);
  return v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2;
}

/**
 * Day (06–18) and night (18–06 next morning) for each date, Pacific time: model median of new snow, freezing level
 * and rain (water falling above ~33.5°F) at one elevation. wins: [{date, day:[t0,t1], night:[t0,t1]}].
 * → [{date, day:{snow, fzl, rain, n}, night:{…}}]
 */
export function halvesOf(parsed, wins, topFt = 6000) {
  // Ridge wind the same way as the ensemble's (ensemble.mjs): 0.8 × free-air wind at the zone's top, interpolated
  // between 850 hPa (≈ 4,800 ft) and 700 hPa (≈ 9,900 ft); direction from the nearer level.
  const fr = Math.min(1, Math.max(0, (topFt - 4800) / (9900 - 4800)));
  const ms = Object.values(parsed || {});
  const med = a => { const v = a.filter(x => x != null).sort((x, y) => x - y); return v.length ? (v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null; };
  const half = w => {
    const cov = ms.filter(m => m.end >= w[1]);
    if (!cov.length) return null;
    const snow = cov.map(m => sumOver(m.snow, w));
    const fzl = cov.map(m => { const v = m.fzl?.length ? valuesOver(m.fzl, w).sort((a, b) => a - b) : []; return v.length ? v[v.length >> 1] : null; });
    const rain = cov.map(m => {
      if (!m.precip?.length || !m.temp?.length) return null;
      let r = 0;
      for (const p of m.precip) {
        if (p.end <= w[0] || p.start >= w[1]) continue;
        const tt = valuesOver(m.temp, [p.start, p.end]);
        if (tt.length && max(tt) > 33.5) r += p.value;
      }
      return r;
    });
    const f = med(fzl);
    const over = k => cov.map(m => (m[k]?.length ? valuesOver(m[k], w) : [])).filter(v => v.length);
    const rnd = v => (v == null ? null : Math.round(v));
    const tt = over('temp'), gg = over('gust'), cc = over('cloud'), vv = over('vis');
    const ridge = m => { const a = m.w85?.length ? valuesOver(m.w85, w) : [], b = m.w70?.length ? valuesOver(m.w70, w) : [];
      return a.length && a.length === b.length ? a.map((x, k) => 0.8 * (x + (b[k] - x) * fr)) : []; };
    const ww = cov.map(ridge).filter(v => v.length);
    // Wind direction: average of each model's hourly vectors (speed-weighted), so 350° and 10° average to 0°, not 180°.
    let u = 0, v = 0;
    for (const m of cov) {
      const sp = ridge(m), ds = fr < 0.5 ? m.d85 : m.d70, dd = ds?.length ? valuesOver(ds, w) : [];
      for (let k = 0; k < Math.min(sp.length, dd.length); k++) { u += sp[k] * Math.sin(dd[k] * Math.PI / 180); v += sp[k] * Math.cos(dd[k] * Math.PI / 180); }
    }
    const dir = u || v ? Math.round((Math.atan2(u, v) * 180 / Math.PI + 360) % 360) : null;
    const sm = snow.filter(x => x != null).map(r1).sort((a, b) => a - b);
    return { snow: r1(med(snow)), snowM: sm.length >= 3 ? sm : undefined, fzl: f == null ? null : Math.round(f / 100) * 100, rain: r1(med(rain)), n: cov.length,
      // Median across models of each model's coldest / warmest hour, strongest gust, mean cloud and share of hours
      // in cloud or heavy / blowing snow (vis ≥ 2) and in whiteout (vis 3).
      tMin: rnd(med(tt.map(v => Math.min(...v)))), tMax: rnd(med(tt.map(v => Math.max(...v)))),
      gust: rnd(med(gg.map(v => Math.max(...v)))),
      // Mean sustained ridge wind (see above) and the direction it blows from.
      wind: rnd(med(ww.map(v => v.reduce((a, b) => a + b, 0) / v.length))), dir,
      cloud: rnd(med(cc.map(v => v.reduce((a, b) => a + b, 0) / v.length))),
      poor: rnd(med(vv.map(v => 100 * v.filter(x => x >= 2).length / v.length))),
      whiteout: rnd(med(vv.map(v => 100 * v.filter(x => x >= 3).length / v.length))) };
  };
  return wins.map(w => ({ date: w.date, day: half(w.day), night: half(w.night) }));
}
