// BC River Forecast Centre automated snow weather stations (ASWS), for the BC zones' snowpack depth.
// https://www.env.gov.bc.ca/wsd/data_searches/snow/asws/data/SnowAll/<id>.csv: one file a station, the last
// ~2 days, with its own location and elevation. SD = snow depth (cm), SW = water equivalent (mm), TA = air (°C).
const BASE = 'https://www.env.gov.bc.ca/wsd/data_searches/snow/asws/data/SnowAll/';

/** CSV text of one station → station record in the shape the SNOTEL ones use, or null if it isn't reporting. */
export function parseBcStation(csv, now = Date.now()) {
  const lines = String(csv || '').trim().split(/\r?\n/);
  if (lines.length < 2) return null;
  const head = lines[0].split(',');
  const col = k => head.indexOf(k);
  const rows = lines.slice(1).map(l => l.split(',')).filter(r => r.length >= head.length - 1);
  const num = (r, k) => { const i = col(k); const v = i < 0 ? NaN : parseFloat(r[i]); return Number.isFinite(v) ? v : null; };
  const pts = rows.map(r => ({ t: Date.parse(r[col('DateTime')]), sd: num(r, 'SD'), sw: num(r, 'SW'), ta: num(r, 'TA') })).filter(p => p.t).sort((a, b) => a.t - b.t);
  const withSd = pts.filter(p => p.sd != null);
  const last = withSd.at(-1);
  // Not reporting in the last 36 hours: treat as broken.
  if (!last || now - last.t > 36 * 3600e3) return null;
  const at = t => { let b = null; for (const p of withSd) if (p.t <= t) b = p; return b && t - b.t < 3 * 3600e3 ? b : null; };
  const d24 = at(last.t - 24 * 3600e3);
  const sw = pts.filter(p => p.sw != null), sw24 = sw.filter(p => p.t <= last.t - 24 * 3600e3).at(-1);
  const temps = pts.filter(p => p.ta != null && p.t >= last.t - 24 * 3600e3).map(p => p.ta * 9 / 5 + 32);
  const r0 = rows[0];
  const inch = cm => Math.round(cm / 2.54);
  // A depth sensor that reads less than the water in the pillow allows (density over ~60 %) is broken
  // (e.g. 10 cm over 513 mm of water): keep the station, drop its depth.
  const swNow = sw.at(-1)?.sw;
  const depthOk = !(swNow != null && last.sd * 10 < swNow / 0.6);
  return {
    source: 'BC ASWS', slug: `bc-${r0[col('Location ID')]}`, name: r0[col('Location Name')],
    lat: +r0[col('Latitude')], lon: +r0[col('Longitude')], snowElev: Math.round(+r0[col('Elevation')] * 3.28084),
    time: new Date(last.t).toISOString(), depthIn: depthOk ? inch(last.sd) : null, snowDerived: true,
    snow24In: depthOk && d24 ? Math.max(0, inch(last.sd - d24.sd)) : null,
    sweIn: sw.length ? Math.round(sw.at(-1).sw / 25.4 * 10) / 10 : null,
    swe24In: sw.length && sw24 ? Math.max(0, Math.round((sw.at(-1).sw - sw24.sw) / 25.4 * 10) / 10) : null,
    tempF: temps.length ? Math.round(temps.at(-1)) : null,
    tempMin24F: temps.length ? Math.round(Math.min(...temps)) : null, tempMax24F: temps.length ? Math.round(Math.max(...temps)) : null,
    url: 'https://www2.gov.bc.ca/gov/content/environment/air-land-water/water/drought-flooding-dikes-dams/river-forecast-centre/snow-survey-water-supply-bulletin',
    dataUrl: `${BASE}${r0[col('Location ID')]}.csv`,
  };
}

/** Stations by id (zones.json `bcSnow`). */
export async function fetchBcSnow(get, ids, now = Date.now()) {
  const out = [];
  for (const id of [...new Set(ids)]) {
    const s = parseBcStation(await get(`${BASE}${id}.csv`, { json: false }), now);
    if (s) out.push(s);
  }
  return out;
}
