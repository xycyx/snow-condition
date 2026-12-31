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
    hourly: 'temperature_2m,wet_bulb_temperature_2m,dew_point_2m,direct_normal_irradiance,diffuse_radiation,precipitation,wind_gusts_10m,shortwave_radiation,cloud_cover,wind_speed_850hPa,wind_speed_700hPa',
    temperature_unit: 'fahrenheit', precipitation_unit: 'inch', wind_speed_unit: 'mph',
    timezone: 'GMT', past_days: '14', forecast_days: '8',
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

/**
 * Rain or snow in one hour, and how light the snow is. The wet bulb decides when known (twF), else the air
 * temperature. → { snowIn, rainIn, ratio }
 */
export function hourPhase(tF, twF, p, gust = 0) {
  let snowIn, rainIn, ratio;
  if (twF != null) {
    const twC = (twF - 32) * 5 / 9;
    const mixed = twC > 0.5 && twC <= 1;
    ratio = slrFromTw(twC, gust ?? 0);
    rainIn = twC > 1 ? p : mixed ? p * 0.5 : 0;
    snowIn = (p - rainIn) * (ratio || 0);
  } else {
    ratio = slr(tF);
    snowIn = p * ratio;
    rainIn = tF >= 34 ? p : tF >= 32 ? p * 0.5 : 0;
  }
  return { snowIn, rainIn, ratio };
}

/**
 * Wind that moves snow. The 10 m model gust is far too weak on ridges, so an hour also counts as windy when the
 * ridge wind (0.8 × free-air wind at the zone's top, as in models.mjs) is 20 mph or more, or a zone station
 * measured a gust of 40 mph or more (obsGust, from blendStations).
 */
export const windyHour = h => (h.gust ?? 0) >= 40 || (h.obsGust ?? 0) >= 40 || (h.ridge ?? 0) >= 20;

/** Open-Meteo hourly → [{t (end of hour, ms), tF, pIn, snowIn, rainIn, gust, ridge, sw, cloud}] */
export function parseHistory(json, topFt = 6000) {
  const h = json?.hourly;
  if (!h?.time) return [];
  const fr = Math.min(1, Math.max(0, (topFt - 4800) / (9900 - 4800)));
  return h.time.map((s, i) => {
    const tF = h.temperature_2m?.[i], p = h.precipitation?.[i] ?? 0;
    if (tF == null) return null;
    const twF = h.wet_bulb_temperature_2m?.[i];
    const gust = h.wind_gusts_10m?.[i] ?? 0;
    const { snowIn, rainIn, ratio } = hourPhase(tF, twF, p, gust);
    return {
      t: Date.parse(s + 'Z'), tF, pIn: p, slr: p >= 0.01 ? ratio : null,
      twF: twF ?? null, dewF: h.dew_point_2m?.[i] ?? null, dni: h.direct_normal_irradiance?.[i] ?? null, dif: h.diffuse_radiation?.[i] ?? null,
      snowIn, rainIn,
      gust: h.wind_gusts_10m?.[i] ?? null,
      ridge: (() => { const a = h.wind_speed_850hPa?.[i], b = h.wind_speed_700hPa?.[i]; return a != null && b != null ? r1(0.8 * (a + (b - a) * fr)) : null; })(),
      sw: h.shortwave_radiation?.[i] ?? 0, cloud: h.cloud_cover?.[i] ?? null,
    };
  }).filter(Boolean);
}

// NWAC forecast / observation wording → surface hints.
const HINTS = [
  [/rain[- ]crust|rain[- ]on[- ]snow/i, 'rain', 'rain crust', 'rain crust'],
  [/breakable/i, 'breakable', '可破壳', 'breakable crust'],
  [/sun[- ]crust|solar crust/i, 'sun', '向阳坡 sun crust', 'sun crust'],
  [/melt[- ]freeze|refroz/i, 'meltfreeze', 'melt-freeze crust', 'melt-freeze crust'],
  [/\bcrust/i, 'crust', '雪壳', 'crust'],
  [/wind[- ](board|crust|scour|affected|pressed|slab)|scoured/i, 'wind', '风吹雪/wind slab', 'wind effect'],
  [/\bcorn\b/i, 'corn', '玉米雪', 'corn'],
  [/wet (snow|loose|slab)|moist|slush/i, 'wet', '湿雪', 'wet snow'],
  [/graupel/i, 'graupel', 'graupel', 'graupel'],
  [/surface hoar/i, 'hoar', 'surface hoar', 'surface hoar'],
  [/facet|near[- ]surface facets/i, 'facets', 'near-surface facets', 'near-surface facets'],
  [/(dry|cold|light|soft) (powder|snow)|powder/i, 'powder', '干粉', 'powder'],
];
export function surfaceHints(text) {
  const out = [];
  for (const [re, k, zh, en] of HINTS) if (re.test(text || '')) out.push({ k, zh, en });
  // "crust" alone is redundant when a specific crust matched.
  return out.filter(h => h.k !== 'crust' || !out.some(o => ['rain', 'breakable', 'sun', 'meltfreeze'].includes(o.k)));
}

/**
 * Surface at time `T` (ms), from hourly history `hrs` (oldest first). `obs` = NWAC station last 24 h
 * ({snow24In, rainIn, densityPct}) used when T is within a day of now. Returns label, score and evidence.
 */
export function surfaceAt(hrs, T, { obs = null, month = 1, hints = [], now = Date.now(), lat = null, lon = null } = {}) {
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
    if ((h.gust ?? 0) >= 35 || windyHour(h)) windHrs++;
  }

  // Station observation in the last day beats the model for what actually happened.
  const recent = obs && T - now < 30 * HOUR && T >= now - 6 * HOUR;
  const ev = [];
  if (recent && obs.rainIn != null && obs.rainIn >= 0.1 && (!event || event.type !== 'rain')) {
    event = { type: 'rain', t: now - 12 * HOUR, frozen: H[H.length - 1].tF <= 30 }; newIn = 0;
    ev.push({ zh: `气象站记录到降雨 ${obs.rainIn}″`, en: `Station recorded ${obs.rainIn}″ of rain` });
  }
  if (recent && obs.snow24In != null && obs.snow24In > snow24 + 2) {
    newIn += obs.snow24In - snow24; ev.push({ zh: `气象站 24 小时新雪 ${obs.snow24In}″（比模型多）`, en: `Station: ${obs.snow24In}″ in 24 h (more than the model)` });
  }
  const nowT = H[H.length - 1].tF;
  const sinceEvt = event ? (T - event.t) / HOUR : null;
  const hasHint = k => hints.some(h => h.k === k);

  // Shaded (north) aspects. Every label in Chinese and English.
  let label, en, score, crust = null, crustEn = null;
  const CR = t => (t === 'rain' ? ['rain crust', 'rain crust'] : ['melt-freeze crust', 'melt-freeze crust']);
  if (event && !event.frozen && sinceEvt < 18 && nowT >= 31) {
    [label, en] = event.type === 'rain' ? ['湿雪（刚下过雨）', 'wet (recent rain)'] : ['湿雪（升温）', 'wet (warm-up)']; score = 12;
  } else if (event && newIn < 2) {
    [crust, crustEn] = CR(event.type);
    label = `${crust}${newIn >= 0.5 ? `，上面只有 ${r1(newIn)}″ 新雪` : ''}`;
    en = `${crustEn}${newIn >= 0.5 ? ` with only ${r1(newIn)}″ on top` : ''}`;
    score = event.type === 'rain' ? 12 : 22;
    if (month >= 3 && month <= 6 && event.type === 'melt') { label = '融冻循环：早上硬，晒软后可能是玉米雪'; en = 'melt-freeze: firm early, corn once it softens'; score = 55; }
  } else if (event && newIn < 6) {
    [crust, crustEn] = CR(event.type);
    label = `${r1(newIn)}″ 新雪盖在${crust}上`; en = `${r1(newIn)}″ of new snow on a ${crustEn}`; score = 30 + newIn * 6;
  } else if (newIn >= 6) {
    const days = lastSnowT ? Math.max(0, Math.round((T - lastSnowT) / (24 * HOUR))) : null;
    const under = event && newIn < 15 ? `，下面是${CR(event.type)[0]}` : '';
    const underEn = event && newIn < 15 ? ` over a ${CR(event.type)[1]}` : '';
    if (snow72 >= 6) {
      label = `近 3 天新雪约 ${Math.round(snow72)}″${under}`; en = `about ${Math.round(snow72)}″ of new snow in 3 days${underEn}`;
      // Diminishing returns, no flat cap: 6″ → 68, 12″ → 81, 18″ → 88, 24″ → 91, 36″ → 95.
      score = 68 + 28 * (1 - Math.exp(-(snow72 - 6) / 10));
    } else {
      const since = `自上次${event ? (event.type === 'rain' ? '下雨' : '融化') : '记录'}以来累计约 ${Math.round(newIn)}″${under}`;
      const sinceEn = `about ${Math.round(newIn)}″ since the last ${event ? (event.type === 'rain' ? 'rain' : 'melt') : 'record'}${underEn}`;
      if (days != null && days >= 2) { label = `${days} 天前的雪，已沉降（${since}）`; en = `snow from ${days} days ago, settled (${sinceEn})`; }
      else { label = `近 3 天新雪 ${r1(snow72)}″（${since}）`; en = `${r1(snow72)}″ in 3 days (${sinceEn})`; }
      score = 52 + snow72 * 3;
    }
  } else {
    const days = lastSnowT ? Math.round((T - lastSnowT) / (24 * HOUR)) : null;
    if (days != null && days <= 2) { label = `近两天新雪约 ${r1(snow72)}″`; en = `about ${r1(snow72)}″ in the last 2 days`; }
    else { label = '旧雪面（冷，已沉降）'; en = 'old snow (cold, settled)'; }
    score = days != null && days <= 2 ? 45 + snow72 * 4 : 40;
  }
  // Wind-affected
  if (windHrs >= 4 && score > 25) { score -= 15; ev.push({ zh: `新雪后有 ${windHrs} 小时阵风超过 35 mph：迎风面可能被吹硬或掏空`, en: `${windHrs} hours of gusts over 35 mph since the snow: wind-packed or scoured on exposed slopes` }); }
  // Density of the newest layer (station)
  if (recent && obs.densityPct != null && newIn >= 2) {
    if (obs.densityPct < 8) { score += 6; ev.push({ zh: `新雪 SLR 约 ${Math.round(100 / obs.densityPct)}:1：轻`, en: `New snow about ${Math.round(100 / obs.densityPct)}:1: light` }); }
    else if (obs.densityPct >= 13) { score -= 8; ev.push({ zh: `新雪 SLR 约 ${Math.round(100 / obs.densityPct)}:1：偏重`, en: `New snow about ${Math.round(100 / obs.densityPct)}:1: dense` }); }
  }
  // NWAC wording
  if (hints.length) ev.push({ zh: `NWAC 提到：${hints.map(h => h.zh).join('、')}`, en: `NWAC mentions: ${hints.map(h => h.en).join(', ')}` });
  if (!crust && (hasHint('rain') || hasHint('breakable')) && newIn < 6) {
    score = Math.min(score, 25);
    [crust, crustEn] = hasHint('rain') ? ['rain crust', 'rain crust'] : ['可破壳', 'breakable crust'];
    label += `；NWAC 提到${crust}`; en += `; NWAC mentions a ${crustEn}`;
  }

  score = clamp(Math.round(score), 0, 100);
  // Aspects: the label/score above is for a slope that the sun hasn't touched. Sun and longwave since the
  // last snowfall change it aspect by aspect.
  let aspects = null, solar;
  if (lat != null) {
    aspects = aspectSurface(hrs, T, { lat, lon, lastSnowT: lastSnowT ?? (event ? event.t : null), month })
      .map(x => ({ ...x, score: x.score == null ? score : x.score < 0 ? clamp(score + x.score, 0, 100) : Math.min(score, x.score) }));
    if (hasHint('sun')) for (const x of aspects) if (['SE', 'S', 'SW'].includes(x.a) && x.state === 'dry') Object.assign(x, { state: 'crust', zh: 'sun crust（NWAC）', en: 'sun crust (NWAC)', score: Math.min(x.score, 20) });
    const bad = aspects.filter(x => x.state !== 'dry' && x.state !== 'warmed');
    const S = aspects.find(x => x.a === 'S');
    const w = S.state !== 'dry' ? S : bad[0];
    solar = bad.length
      ? { label: `${bad.map(x => x.a).join('/')} 坡：${w.zh}`, labelEn: `${bad.map(x => x.a).join('/')} aspects: ${w.en}`, score: S.score }
      : { label: '各坡向都还是干雪', labelEn: 'dry snow on every aspect', score: S.score };
  } else {
    solar = { label: '和背阴坡差不多', labelEn: 'same as shaded slopes', score };
    if (solarHrs >= 3 && newIn < 8) solar = month >= 3 && month <= 6 ? { label: '日照后融冻（玉米雪要看时间）', labelEn: 'melt-freeze after sun (corn, timing matters)', score: 50 } : { label: '向阳坡有 sun crust', labelEn: 'sun crust on sunny aspects', score: 22 };
    if (hasHint('sun')) solar = { label: '向阳坡 sun crust（NWAC）', labelEn: 'sun crust on sunny aspects (NWAC)', score: 20 };
  }
  // Skiers choose their aspect: weight the best (shaded) side more than the average of all eight.
  const total = aspects
    ? Math.round(0.6 * Math.max(...aspects.map(x => x.score)) + 0.4 * aspects.reduce((s, x) => s + x.score, 0) / aspects.length)
    : Math.round(0.7 * score + 0.3 * clamp(solar.score, 0, 100));
  return {
    label, labelEn: en, score: total, shaded: { label, labelEn: en, score }, solar, aspects: aspects?.map(({ a, meltFh, tEffMaxF, sunKWh, state, zh, en, score }) => ({ a, meltFh, tEffMaxF, sunKWh, state, zh, en, score })) ?? null,
    crust, newIn: r1(newIn), snow24In: r1(snow24), snow72In: r1(snow72),
    lastEvent: event ? { type: event.type, t: new Date(event.t).toISOString(), frozen: event.frozen } : null,
    evidence: ev,
    events: log.map(e => ({ ...e, t: new Date(e.t).toISOString() })),
  };
}

// ---- Slope and aspect: effective snow-surface temperature ----
// After Ullr's Secret (github.com/jangsutsr888/ullrs-secret): T_eff = wet bulb + shortwave and longwave
// radiation on the slope expressed as an equivalent temperature (K_rad = 8 W/m² per °F). Melt integral
// = degree-hours with T_eff above 32 °F. One warm spell of 15 F-hrs or more since the last snowfall
// ruins powder on that aspect; once it refreezes it is a crust. New snow resets the clock.
const K_RAD = 8, SIGMA = 5.67e-8;
export const ASPECTS = [['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SW', 225], ['W', 270], ['NW', 315]];

export function sunPosition(lat, lon, t) {
  const d = new Date(t);
  const doy = Math.floor((t - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5);
  const hr = d.getUTCHours() + d.getUTCMinutes() / 60;
  const b = 2 * Math.PI / 365 * (doy - 81);
  const dec = (23.45 * Math.sin(b)) * Math.PI / 180;
  const eot = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const lst = ((hr + lon / 15 + eot / 60) % 24 + 24) % 24;
  const ha = 15 * (lst - 12) * Math.PI / 180, la = lat * Math.PI / 180;
  const se = Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha);
  const el = Math.asin(se);
  let az = Math.acos(clamp((Math.sin(dec) - se * Math.sin(la)) / (Math.cos(el) * Math.cos(la)), -1, 1));
  if (ha > 0) az = 2 * Math.PI - az;
  return { el, az };
}

const esat = c => 6.112 * Math.exp(17.67 * c / (c + 243.5));

/** Shortwave absorbed (W/m², hour mean) by a slope (deg) facing `aspect` (deg). */
export function absorbedSW(h, lat, lon, slope, aspect, albedo) {
  const s = slope * Math.PI / 180, a = aspect * Math.PI / 180;
  const { el, az } = sunPosition(lat, lon, h.t - HOUR / 2);
  if (el <= 0) return 0;
  const svf = Math.cos(s / 2) ** 2;
  const cosI = Math.cos(s) * Math.sin(el) + Math.sin(s) * Math.cos(el) * Math.cos(az - a);
  const dni = h.dni ?? (h.sw != null ? h.sw * 0.7 / Math.max(0.1, Math.sin(el)) : 0);
  const dif = h.dif ?? (h.sw != null ? h.sw * 0.3 : 0);
  return (Math.max(0, cosI) * dni + dif * svf) * (1 - albedo);
}

/** Effective surface temperature (°F) for one hour on a slope (deg) facing `aspect` (deg). */
export function effTempF(h, lat, lon, slope, aspect, albedo) {
  const tw = h.twF ?? h.tF;
  const s = slope * Math.PI / 180;
  const svf = Math.cos(s / 2) ** 2;
  const sw = absorbedSW(h, lat, lon, slope, aspect, albedo);
  const c = (h.cloud ?? 50) / 100;
  const ta = (h.tF - 32) * 5 / 9 + 273.15;
  const ea = esat(((h.dewF ?? h.tF - 4) - 32) * 5 / 9);
  const epsAtm = (1 - c) * (0.51 + 0.066 * Math.sqrt(ea)) + c;
  const lw = SIGMA * (svf * epsAtm * ta ** 4 + (1 - svf) * 0.98 * ta ** 4 - 273.15 ** 4);
  return tw + sw / K_RAD + lw / K_RAD;
}

/**
 * For each aspect: melt since the last real snowfall (≥ 2″ in 24 h) up to T.
 * → [{a, deg, meltFh (largest single warm spell), refrozen, state, zh, score}]
 */
export function aspectSurface(hrs, T, { lat, lon, slope = 35, lastSnowT = null, month = 1 } = {}) {
  const H = hrs.filter(h => h.t <= T && (lastSnowT == null || h.t > lastSnowT));
  const fresh = lastSnowT != null && T - lastSnowT < 2 * 864e5;
  const albedo = fresh ? 0.85 : 0.75;
  const spring = month >= 3 && month <= 6;
  // Continuous measures for the colour map, so aspects differ even when every one is still "dry":
  // warmest effective surface temperature in the last 24 h, and sunshine absorbed since the last snowfall.
  const D = hrs.filter(h => h.t <= T && h.t > T - 24 * HOUR);
  const S = hrs.filter(h => h.t <= T && h.t > Math.max(T - 7 * 864e5, lastSnowT ?? -Infinity));
  return ASPECTS.map(([a, deg]) => {
    let seg = 0, maxSeg = 0, freezeAfter = 0, wetNow = false;
    const tEffMaxF = D.length ? Math.round(Math.max(...D.map(h => effTempF(h, lat, lon, slope, deg, albedo)))) : null;
    const sunKWh = Math.round(S.reduce((s, h) => s + absorbedSW(h, lat, lon, slope, deg, albedo), 0) / 100) / 10;
    for (const h of H) {
      const te = effTempF(h, lat, lon, slope, deg, albedo);
      if (te > 32) { seg += te - 32; freezeAfter = 0; }
      else { if (seg > maxSeg) maxSeg = seg; seg = 0; if (maxSeg > 0) freezeAfter += 32 - te; }
    }
    wetNow = seg > 5;
    if (seg > maxSeg) maxSeg = seg;
    const refrozen = maxSeg >= 15 && !wetNow && freezeAfter > 30;
    let state, zh, en, score;
    if (maxSeg < 5) { state = 'dry'; zh = '干雪保持'; en = 'still dry'; score = null; }
    else if (maxSeg < 15) { state = 'warmed'; zh = '晒过一点，稍沉'; en = 'a little sun, settling'; score = -8; }
    else if (wetNow) { state = 'wet'; zh = '晒化，湿软'; en = 'sun-softened, wet'; score = spring ? 55 : 30; }
    else if (refrozen) { state = 'crust'; [zh, en] = spring ? ['融冻：早上硬，晒软后玉米雪', 'melt-freeze: firm early, corn later'] : ['sun crust', 'sun crust']; score = spring ? 55 : 20; }
    else { state = 'moist'; zh = '晒过，湿重'; en = 'sun-affected, heavy'; score = 32; }
    return { a, deg, meltFh: Math.round(maxSeg), tEffMaxF, sunKWh, state, zh, en, score };
  });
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

/** Gauge undercatch factor for snow (see blendStations). */
export const UNDERCATCH = 1.3;

/**
 * The model's past hours corrected by what NWAC stations measured. The model can miss a whole warm,
 * wet day: on 12/14/2026 it had Stevens Pass dry at 29–33 °F while the stations read 32–38 °F with
 * 0.2–0.3″ of water (NWAC's "Monday's rain crust"), and it ran 3–5 °F cold through the storms before.
 * - Temperature: the station nearest the skiing elevation that reported that hour, moved to the skiing
 *   elevation at 3.3 °F per 1000 ft (a moist lapse rate). The wet-bulb and dew-point depressions of the
 *   model are kept. Readings 20 °F off the model are not used.
 * - Precipitation, in 6-hour blocks: the mean of the zone's gauges that reported at least 4 of the 6 hours.
 *   The model's hours are scaled to that total (keeping its timing); when the model had none, the total
 *   goes to the hours the gauges had it. Snow is then raised 30 % for gauge undercatch: heated gauges in
 *   wind catch roughly 60–85 % of the snow that falls (WMO solid-precipitation intercomparison), and without
 *   it the replay had 11″ above the 12/11 crust at Stevens on 12/12 where NWAC found about 1.5 ft and the
 *   Brooks depth sensor rose 15″.
 * Stations more than 2000 ft above or below the skiing elevation are left out of both. Then rain or snow,
 * and how light the snow is, are worked out again for the corrected hour.
 * stations: [{ elevFt, rows: [[t ms, tempF, depthIn, precipIn, board], …] }]
 */
export function blendStations(hrs, stations, skiFt, { lapse = 3.3, block = 6 } = {}) {
  const key = t => Math.round(t / HOUR);
  // rows: [t, temp, depth, pcp, board, gust]. Highest measured gust of the hour at any of the zone's stations (ridge-top anemometers sit above the skiing
  // elevation, which is what wind loading is about).
  const gm = new Map();
  for (const s of stations || []) for (const r of s?.rows || []) if (r[5] != null && r[5] >= 0) { const k = key(r[0]); gm.set(k, Math.max(gm.get(k) ?? 0, r[5])); }
  if (gm.size) hrs = hrs.map(h => (gm.has(key(h.t)) ? { ...h, obsGust: gm.get(key(h.t)) } : h));
  const st = (stations || []).filter(s => s?.rows?.length && s.elevFt && Math.abs(skiFt - s.elevFt) <= 2000);
  if (!st.length || !hrs.length || !skiFt) return hrs;
  const maps = st.map(s => ({ dz: skiFt - s.elevFt, m: new Map(s.rows.map(r => [key(r[0]), r])) })).sort((a, b) => Math.abs(a.dz) - Math.abs(b.dz));
  const out = hrs.map(h => ({ ...h }));
  let changed = false;
  for (const h of out) {
    const k = key(h.t);
    for (const s of maps) {
      const v = s.m.get(k)?.[1];
      if (v == null) continue;
      const t = v - lapse * s.dz / 1000;
      if (Math.abs(t - h.tF) > 20) continue;
      const d = t - h.tF;
      h.tF = r1(t); if (h.twF != null) h.twF = r1(h.twF + d); if (h.dewF != null) h.dewF = r1(h.dewF + d);
      h.obsT = true; changed = true;
      break;
    }
  }
  // Precipitation by block.
  const gauges = st.map(s => new Map(s.rows.filter(r => r[3] != null).map(r => [key(r[0]), r[3]])));
  const blocks = new Map();
  for (const h of out) { const b = Math.floor(key(h.t) / block); (blocks.get(b) || blocks.set(b, []).get(b)).push(h); }
  for (const hs of blocks.values()) {
    const tots = [], perHour = hs.map(() => 0);
    for (const g of gauges) {
      const v = hs.map(h => g.get(key(h.t)));
      const n = v.filter(x => x != null).length;
      if (n < Math.min(4, hs.length)) continue;
      tots.push(v.reduce((s, x) => s + Math.max(0, x ?? 0), 0) * hs.length / n);
      v.forEach((x, i) => { perHour[i] += Math.max(0, x ?? 0); });
    }
    if (!tots.length) continue;
    const target = tots.reduce((a, b) => a + b, 0) / tots.length;
    const S = hs.reduce((s, h) => s + h.pIn, 0);
    if (S >= 0.02) { const f = Math.min(4, target / S); for (const h of hs) h.pIn *= f; }
    else if (target >= 0.02) { const ph = perHour.reduce((a, b) => a + b, 0); hs.forEach((h, i) => { h.pIn = ph > 0 ? target * perHour[i] / ph : target / hs.length; }); }
    else for (const h of hs) h.pIn = 0;
    // Gauges catch less snow than falls (wind carries it past the orifice): 1.3× in snow, 1.15× near freezing.
    for (const h of hs) { h.pIn *= h.tF <= 31 ? UNDERCATCH : h.tF < 34 ? 1 + (UNDERCATCH - 1) / 2 : 1; h.obsP = true; }
    changed = true;
  }
  if (!changed) return hrs;
  for (const h of out) if (h.obsT || h.obsP) {
    const { snowIn, rainIn, ratio } = hourPhase(h.tF, h.twF, h.pIn, h.gust ?? 0);
    Object.assign(h, { snowIn, rainIn, slr: h.pIn >= 0.01 ? ratio : null });
  }
  return out;
}

/**
 * Weather in a few windows of the day (last night, this morning, this afternoon, tonight) at the skiing
 * elevation: hours up to `now` are the station-corrected past (blendStations), later hours the forecast.
 * Sunshine hours follow the WMO definition: direct normal irradiance of 120 W/m² or more.
 * windows: [{ key, t0, t1 }] (ms; an hour belongs to a window when t0 < its end ≤ t1)
 * → [{ key, from, to, src: 'obs'|'fc'|'mix', gauge (any hour corrected by a station gauge), snowIn, sweIn,
 *      rainIn, slr, snowFrom, snowTo (first and last hour with snow, ISO), tMinF, tMaxF, gustMax, sunHrs, cloud }]
 */
export function periods(hrs, windows, now) {
  return windows.map(w => {
    const hs = hrs.filter(h => h.t > w.t0 && h.t <= w.t1);
    if (!hs.length) return null;
    const past = hs.filter(h => h.t <= now).length;
    const sum = k => hs.reduce((s, h) => s + (h[k] || 0), 0);
    const snowIn = sum('snowIn'), rainIn = sum('rainIn'), sweIn = Math.max(0, sum('pIn') - rainIn);
    const snowy = hs.filter(h => h.snowIn >= 0.1);
    const temps = hs.map(h => h.tF).filter(v => v != null), gusts = hs.map(h => h.gust).filter(v => v != null);
    const clouds = hs.map(h => h.cloud).filter(v => v != null);
    return {
      key: w.key, from: new Date(w.t0).toISOString(), to: new Date(w.t1).toISOString(),
      src: past === hs.length ? 'obs' : past ? 'mix' : 'fc', gauge: hs.some(h => h.obsP && h.t <= now),
      snowIn: r1(snowIn), sweIn: Math.round(sweIn * 100) / 100, rainIn: Math.round(rainIn * 100) / 100,
      slr: snowIn >= 0.5 && sweIn > 0 ? Math.round(snowIn / sweIn) : null,
      snowFrom: snowy.length ? new Date(snowy[0].t - HOUR).toISOString() : null,
      snowTo: snowy.length ? new Date(snowy[snowy.length - 1].t).toISOString() : null,
      tMinF: temps.length ? Math.round(Math.min(...temps)) : null, tMaxF: temps.length ? Math.round(Math.max(...temps)) : null,
      gustMax: gusts.length ? Math.round(Math.max(...gusts)) : null,
      sunHrs: hs.filter(h => (h.dni ?? 0) >= 120).length,
      cloud: clouds.length ? Math.round(clouds.reduce((a, b) => a + b, 0) / clouds.length) : null,
    };
  }).filter(Boolean);
}

/**
 * Past hours with the snowfall the ski area's own board measured, in 6-hour blocks. The first board with
 * readings for at least half the block is taken; blocks no board covers keep the gauge-corrected model.
 * The snow-to-liquid ratio stays the one the wet bulb and wind give for each hour, and the water follows from it.
 * Board inches over gauge water would be wrong: the gauge is often at another station and elevation, and misses
 * snow in wind (Crystal 12/29/2026: 8″ on the board at 5,940 ft over a lower gauge's water gave 23:1 at 28 °F with
 * strong wind). A block with no snow on the board loses its snow water. Rain is left alone.
 * A board lower down can get rain while it snows at the skiing elevation: blocks where it was above 33 °F at
 * the board are left to the model.
 * boards: [{ gains: Map from boardHourly, tempF: Map(hour key → °F at the board) }]
 */
export function boardHours(hrs, boards, now, block = 6) {
  if (!boards?.length) return hrs;
  const key = t => Math.round(t / HOUR);
  const out = hrs.map(h => ({ ...h })), blocks = new Map();
  for (const h of out) if (h.t <= now) { const b = Math.floor(key(h.t) / block); (blocks.get(b) || blocks.set(b, []).get(b)).push(h); }
  for (const hs of blocks.values()) {
    const b = boards.find(b => hs.filter(h => b.gains.has(key(h.t))).length >= hs.length / 2);
    if (!b) continue;
    const temps = hs.map(h => b.tempF?.get(key(h.t))).filter(v => v != null);
    if (temps.length && Math.max(...temps) > 33) continue;
    const g = hs.map(h => b.gains.get(key(h.t)) || 0);
    hs.forEach((h, i) => {
      const r = hourPhase(h.tF, h.twF, 0, h.gust ?? 0).ratio || 6; // above freezing: wet snow
      Object.assign(h, { snowIn: g[i], pIn: h.rainIn + g[i] / r, slr: g[i] ? r : null, obsB: true });
    });
  }
  return out;
}

/**
 * The past windows as the ski area's own snow board reads them. The board wins whether it shows more or less
 * than the model; the snow-to-liquid ratio is left out (the model's water does not belong to it). In the window
 * we are in now, the forecast for the hours left is added.
 * boards: [{ name, ft, rows }] in order of preference; the first with a usable board for the window is taken.
 * snow: boardSnow; rest(t0, t1): forecast snow in those hours.
 */
export function boardPeriods(pers, boards, now, snow, rest = () => 0) {
  return pers.map(p => {
    if (!p || p.src === 'fc') return p;
    const t0 = Date.parse(p.from), t1 = Date.parse(p.to), end = Math.min(t1, now);
    for (const b of boards) {
      // The newest reading can be an hour or two behind the build.
      const lastT = b.rows.filter(r => r[1] != null).at(-1)?.[0];
      const to = Math.min(end, Math.max(t0, lastT ?? 0));
      const r = to > t0 && end - to <= 3 * 36e5 ? snow(b.rows, t0, to) : null;
      if (!r) continue;
      const left = t1 > now ? rest(to, t1) : 0;
      return { ...p, snowIn: Math.round((r.snowIn + left) * 10) / 10, slr: null, boardIn: r.snowIn, board: b.name, boardFt: b.ft, segs: r.segs };
    }
    return p;
  });
}
