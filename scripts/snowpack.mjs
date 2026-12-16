// Snow-surface model: walks the last 7 days of hourly weather (plus the forecast) to guess what the
// surface is like on a given morning: fresh powder, thin snow over a crust, rain crust, melt-freeze crust,
// sun crust on solar aspects, wind-affected, wet. It is a rule of thumb, not a snowpack model, and is
// combined with NWAC station observations, NWAC forecast wording and NWAC public observations.

import { slrFromTw } from './lib.mjs';

const HOUR = 3600e3;
const r1 = v => (v == null ? null : Math.round(v * 10) / 10);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function historyUrl(lat, lon, elevM) {
  const p = new URLSearchParams({
    latitude: lat, longitude: lon, elevation: Math.round(elevM),
    hourly: 'temperature_2m,wet_bulb_temperature_2m,precipitation,wind_gusts_10m,shortwave_radiation,cloud_cover',
    temperature_unit: 'fahrenheit', precipitation_unit: 'inch', wind_speed_unit: 'mph',
    timezone: 'GMT', past_days: '7', forecast_days: '8',
  });
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}

/** Snow-to-liquid ratio by air temperature (°F). */
export function slr(tF) {
  if (tF >= 34) return 0;
  if (tF >= 32) return 6;
  if (tF >= 28) return 8.5;
  if (tF >= 22) return 10.5;
  if (tF >= 14) return 12;
  return 11;
}

/** Open-Meteo hourly → [{t (end of hour, ms), tF, pIn, snowIn, rainIn, gust, sw, cloud}] */
export function parseHistory(json) {
  const h = json?.hourly;
  if (!h?.time) return [];
  return h.time.map((s, i) => {
    const tF = h.temperature_2m?.[i], p = h.precipitation?.[i] ?? 0;
    if (tF == null) return null;
    const twF = h.wet_bulb_temperature_2m?.[i];
    const gust = h.wind_gusts_10m?.[i] ?? 0;
    let snowIn, rainIn, ratio;
    if (twF != null) {
      // Wet bulb decides rain vs snow and how light the snow is.
      const twC = (twF - 32) * 5 / 9;
      const mixed = twC > 0.5 && twC <= 1;
      ratio = slrFromTw(twC, gust);
      rainIn = twC > 1 ? p : mixed ? p * 0.5 : 0;
      snowIn = (p - rainIn) * (ratio || 0);
    } else {
      ratio = slr(tF);
      snowIn = p * ratio;
      rainIn = tF >= 34 ? p : tF >= 32 ? p * 0.5 : 0;
    }
    return {
      t: Date.parse(s + 'Z'), tF, pIn: p, slr: p >= 0.01 ? ratio : null,
      snowIn, rainIn,
      gust: h.wind_gusts_10m?.[i] ?? null, sw: h.shortwave_radiation?.[i] ?? 0, cloud: h.cloud_cover?.[i] ?? null,
    };
  }).filter(Boolean);
}

// NWAC forecast / observation wording → surface hints.
const HINTS = [
  [/rain[- ]crust|rain[- ]on[- ]snow/i, 'rain', '雨壳'],
  [/breakable/i, 'breakable', '可破壳'],
  [/sun[- ]crust|solar crust/i, 'sun', '向阳坡日照壳'],
  [/melt[- ]freeze|refroz/i, 'meltfreeze', '融冻壳'],
  [/\bcrust/i, 'crust', '雪壳'],
  [/wind[- ](board|crust|scour|affected|pressed|slab)|scoured/i, 'wind', '风吹雪/风板'],
  [/\bcorn\b/i, 'corn', '玉米雪'],
  [/wet (snow|loose|slab)|moist|slush/i, 'wet', '湿雪'],
  [/graupel/i, 'graupel', '霰'],
  [/surface hoar/i, 'hoar', '表面霜'],
  [/facet|near[- ]surface facets/i, 'facets', '近表面多面体'],
  [/(dry|cold|light|soft) (powder|snow)|powder/i, 'powder', '干粉'],
];
export function surfaceHints(text) {
  const out = [];
  for (const [re, k, zh] of HINTS) if (re.test(text || '')) out.push({ k, zh });
  // "crust" alone is redundant when a specific crust matched.
  return out.filter(h => h.k !== 'crust' || !out.some(o => ['rain', 'breakable', 'sun', 'meltfreeze'].includes(o.k)));
}

/**
 * Surface at time `T` (ms), from hourly history `hrs` (oldest first). `obs` = NWAC station last 24 h
 * ({snow24In, rainIn, densityPct}) used when T is within a day of now. Returns label, score and evidence.
 */
export function surfaceAt(hrs, T, { obs = null, month = 1, hints = [], now = Date.now() } = {}) {
  const H = hrs.filter(h => h.t <= T);
  if (H.length < 24) return null;
  let newIn = 0;                 // snow on top of the last surface-changing event
  let event = null;              // { type: 'rain'|'melt', t, frozen }
  let rainRun = 0, dryRun = 0, warmRun = 0, coldRun = 0;
  let solarHrs = 0, windHrs = 0; // since the newest real snowfall (≥ 2″ in a day)
  let lastSnowT = null, snow24 = 0, snow72 = 0;
  const log = [];
  for (const h of H) {
    const age = T - h.t;
    if (age <= 24 * HOUR) snow24 += h.snowIn;
    if (age <= 72 * HOUR) snow72 += h.snowIn;
    // Rain on snow: wets everything; the new snow on top is gone into the crust.
    // A rain spell: consecutive hours of rain (a dry or snowy hour or two in between is allowed).
    if (h.rainIn >= 0.01) { rainRun += h.rainIn; dryRun = 0; } else if (++dryRun > 2) rainRun = 0;
    if (h.rainIn >= 0.01 && rainRun >= 0.1) {
      if (!event || event.type !== 'rain' || h.t - event.t > 12 * HOUR) log.push({ t: h.t, what: 'rain' });
      event = { type: 'rain', t: h.t, frozen: false }; newIn = 0; solarHrs = 0; windHrs = 0;
    }
    // Melt: several hours above freezing at the zone's middle elevation.
    warmRun = h.tF >= 34 ? warmRun + 1 : 0;
    if (warmRun >= 4 && (!event || event.type !== 'rain' || event.frozen)) {
      if (!event || h.t - event.t > 12 * HOUR) log.push({ t: h.t, what: 'melt' });
      event = { type: 'melt', t: h.t, frozen: false }; newIn = 0;
    }
    // Refreeze after rain or melt.
    coldRun = h.tF <= 29 ? coldRun + 1 : 0;
    if (event && !event.frozen && coldRun >= 3) event.frozen = true;
    // New snow.
    if (h.snowIn > 0) newIn += h.snowIn;
    if (h.snowIn >= 0.15) {
      // A real snowfall resets sun and wind exposure for the new surface.
      const daySnow = H.filter(x => x.t > h.t - 24 * HOUR && x.t <= h.t).reduce((s, x) => s + x.snowIn, 0);
      if (daySnow >= 2) { lastSnowT = h.t; solarHrs = 0; windHrs = 0; }
    }
    // Sun on solar aspects, wind.
    if (h.sw >= 450 && h.tF >= 25) solarHrs++;
    if (h.gust != null && h.gust >= 35) windHrs++;
  }

  // Station observation in the last day beats the model for what actually happened.
  const recent = obs && T - now < 30 * HOUR && T >= now - 6 * HOUR;
  const ev = [];
  if (recent && obs.rainIn != null && obs.rainIn >= 0.1 && (!event || event.type !== 'rain')) {
    event = { type: 'rain', t: now - 12 * HOUR, frozen: H[H.length - 1].tF <= 30 }; newIn = 0;
    ev.push(`气象站记录到降雨 ${obs.rainIn}″`);
  }
  if (recent && obs.snow24In != null && obs.snow24In > snow24 + 2) {
    newIn += obs.snow24In - snow24; ev.push(`气象站 24 小时新雪 ${obs.snow24In}″（比模型多）`);
  }
  const nowT = H[H.length - 1].tF;
  const sinceEvt = event ? (T - event.t) / HOUR : null;
  const hasHint = k => hints.some(h => h.k === k);

  // Shaded (north) aspects.
  let label, score, crust = null;
  if (event && !event.frozen && sinceEvt < 18 && nowT >= 31) {
    label = event.type === 'rain' ? '湿雪（刚下过雨）' : '湿雪（升温）'; score = 12;
  } else if (event && newIn < 2) {
    crust = event.type === 'rain' ? '雨壳' : '融冻壳';
    label = `${crust}${newIn >= 0.5 ? `，上面只有 ${r1(newIn)}″ 新雪` : ''}`;
    score = event.type === 'rain' ? 12 : 22;
    if (month >= 3 && month <= 6 && event.type === 'melt') { label = '融冻循环：早上硬，晒软后可能是玉米雪'; score = 55; }
  } else if (event && newIn < 6) {
    crust = event.type === 'rain' ? '雨壳' : '融冻壳';
    label = `${r1(newIn)}″ 新雪盖在${crust}上`; score = 30 + newIn * 6;
  } else if (newIn >= 6) {
    const days = lastSnowT ? Math.max(0, Math.round((T - lastSnowT) / (24 * HOUR))) : null;
    const under = event && newIn < 15 ? `，下面是${event.type === 'rain' ? '雨壳' : '融冻壳'}` : '';
    if (snow72 >= 6) {
      label = `近 3 天新雪约 ${Math.round(snow72)}″${under}`;
      score = clamp(68 + (snow72 - 6) * 2.5, 68, 96);
    } else {
      const since = `自上次${event ? (event.type === 'rain' ? '下雨' : '融化') : '记录'}以来累计约 ${Math.round(newIn)}″${under}`;
      label = days != null && days >= 2 ? `${days} 天前的雪，已沉降（${since}）` : `近 3 天新雪 ${r1(snow72)}″（${since}）`;
      score = 52 + snow72 * 3;
    }
  } else {
    const days = lastSnowT ? Math.round((T - lastSnowT) / (24 * HOUR)) : null;
    label = days != null && days <= 2 ? `近两天新雪约 ${r1(snow72)}″` : '旧雪面（冷，已沉降）';
    score = days != null && days <= 2 ? 45 + snow72 * 4 : 40;
  }
  // Wind-affected
  if (windHrs >= 4 && score > 25) { score -= 15; ev.push(`新雪后有 ${windHrs} 小时阵风超过 35 mph：迎风面可能被吹硬或掏空`); }
  // Density of the newest layer (station)
  if (recent && obs.densityPct != null && newIn >= 2) {
    if (obs.densityPct < 8) { score += 6; ev.push(`新雪密度约 ${obs.densityPct}%：轻`); }
    else if (obs.densityPct >= 13) { score -= 8; ev.push(`新雪密度约 ${obs.densityPct}%：偏重`); }
  }
  // NWAC wording
  const hintTxt = hints.map(h => h.zh);
  if (hintTxt.length) ev.push(`NWAC 提到：${hintTxt.join('、')}`);
  if (!crust && (hasHint('rain') || hasHint('breakable')) && newIn < 6) { score = Math.min(score, 25); crust = hasHint('rain') ? '雨壳' : '可破壳'; label += `；NWAC 提到${crust}`; }

  // Solar aspects: sun since the last snowfall makes a crust once it refreezes.
  let solar = { label: '和背阴坡差不多', score };
  if (solarHrs >= 3 && newIn < 8) solar = { label: month >= 3 && month <= 6 ? '日照后融冻（玉米雪要看时间）' : '向阳坡有日照壳', score: month >= 3 && month <= 6 ? 50 : 22 };
  if (hasHint('sun')) solar = { label: '向阳坡日照壳（NWAC）', score: 20 };

  score = clamp(Math.round(score), 0, 100);
  const total = Math.round(0.7 * score + 0.3 * clamp(solar.score, 0, 100));
  return {
    label, score: total, shaded: { label, score }, solar,
    crust, newIn: r1(newIn), snow24In: r1(snow24), snow72In: r1(snow72),
    lastEvent: event ? { type: event.type, t: new Date(event.t).toISOString(), frozen: event.frozen } : null,
    evidence: ev,
    events: log.map(e => ({ ...e, t: new Date(e.t).toISOString() })),
  };
}

/** Daily weather recap of the past days, for the UI: [{date, snowIn, rainIn, tMaxF, tMinF, sunHrs, gustMax}] */
export function recapDays(hrs, dayKey, fromT, toT) {
  const by = new Map();
  for (const h of hrs) {
    if (h.t <= fromT || h.t > toT) continue;
    const k = dayKey(new Date(h.t - HOUR));
    const d = by.get(k) || { date: k, snowIn: 0, rainIn: 0, snowWater: 0, tMaxF: -99, tMinF: 99, sunHrs: 0, gustMax: 0 };
    d.snowIn += h.snowIn; d.rainIn += h.rainIn; if (h.snowIn > 0) d.snowWater += h.pIn - h.rainIn;
    d.tMaxF = Math.max(d.tMaxF, h.tF); d.tMinF = Math.min(d.tMinF, h.tF);
    if (h.sw >= 450) d.sunHrs++;
    if (h.gust != null) d.gustMax = Math.max(d.gustMax, h.gust);
    by.set(k, d);
  }
  return [...by.values()].map(({ snowWater, ...d }) => ({ ...d, slr: snowWater >= 0.05 ? r1(d.snowIn / snowWater) : null, snowIn: r1(d.snowIn), rainIn: Math.round(d.rainIn * 100) / 100,
    tMaxF: Math.round(d.tMaxF), tMinF: Math.round(d.tMinF), gustMax: Math.round(d.gustMax) }));
}
