import { stormStats } from './storm.mjs';
import { slrEstimate } from './lib.mjs';
// NRCS SNOTEL stations (USDA AWDB REST API, no key). Map supplement only: NWAC stations stay the
// source for zone scores, and a SNOTEL site within a few km of an NWAC station is dropped.
const API = 'https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1';

const km = (a, b) => {
  const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

// AWDB hourly times are local standard time (UTC−8 in Washington).
const toMs = (s, tz = -8) => Date.parse(s.replace(' ', 'T') + ':00Z') - tz * 3600e3;

/** One station's hourly data → the same shape as an NWAC map station. */
export function parseSnotelStation(meta, data, now = Date.now()) {
  const el = {};
  for (const e of data?.data || []) el[e.stationElement.elementCode] = (e.values || []).filter(v => v.value != null).map(v => [toMs(v.date, meta.dataTimeZone ?? -8), v.value]);
  const last = Math.max(...Object.values(el).map(v => v.at(-1)?.[0] ?? 0), 0);
  // Not reporting in the last 36 hours: treat as broken and leave it off the map.
  if (!last || now - last > 36 * 3600e3) return null;
  const at = (k, t) => { const v = el[k]; if (!v?.length) return null; let best = null; for (const p of v) if (p[0] <= t) best = p; return best && t - best[0] < 3 * 3600e3 ? best[1] : null; };
  const nowV = k => el[k]?.at(-1)?.[1] ?? null;
  const depth = nowV('SNWD'), depth24 = at('SNWD', last - 24 * 3600e3);
  const swe = nowV('WTEQ'), swe24 = at('WTEQ', last - 24 * 3600e3);
  const temps = (el.TOBS || []).filter(p => p[0] >= last - 24 * 3600e3).map(p => p[1]);
  const snow24In = depth != null && depth24 != null ? Math.max(0, depth - depth24) : null;
  const swe24In = swe != null && swe24 != null ? Math.max(0, Math.round((swe - swe24) * 10) / 10) : null;
  // Depth (±1″) and the SWE pillow (0.1″ steps) are coarse: a small snowfall bounds the ratio only loosely,
  // so the temperature while the pillow was gaining decides within those bounds (slrEstimate).
  const wetT = (() => {
    const W = el.WTEQ || [], Tm = new Map((el.TOBS || []).map(p => [p[0], p[1]]));
    const t = [];
    for (let i = 1; i < W.length; i++) if (W[i][0] >= last - 24 * 3600e3 && W[i][1] > W[i - 1][1] && Tm.has(W[i][0])) t.push(Tm.get(W[i][0]));
    const use = t.length ? t : temps;
    return use.length ? use.reduce((a, b) => a + b, 0) / use.length : null;
  })();
  const est = snow24In >= 3 && swe24In >= 0.1 ? slrEstimate({ snowIn: snow24In, sweIn: swe24In, tempF: wetT, snowRes: 1, sweRes: 0.1 }) : null;
  const densityPct = est && est.slr >= 4 && est.slr <= 30 ? Math.round((est.src === 'obs' ? swe24In / snow24In * 100 : 100 / est.slr) * 10) / 10 : null;
  const hours = [...new Set(Object.values(el).flat().map(p => p[0]))].filter(t => t >= last - 48 * 3600e3).sort((a, b) => a - b);
  const byT = k => new Map((el[k] || []).map(p => [p[0], p[1]]));
  const T = byT('TOBS'), D = byT('SNWD');
  const id = meta.stationId;
  // Storm and crust from the 10-day series; SWE-pillow increments stand in for hourly precipitation.
  const W = byT('WTEQ');
  let prevW = null;
  const hist = [...new Set(Object.values(el).flat().map(p => p[0]))].sort((a, b) => a - b).map(t => {
    const w = W.get(t);
    const pcp = w != null && prevW != null ? Math.max(0, Math.round((w - prevW) * 100) / 100) : null;
    if (w != null) prevW = w;
    return [t, T.get(t) ?? null, D.get(t) ?? null, pcp];
  });
  const storm = stormStats(hist, now, { snowRes: 1, sweRes: 0.1 });
  return {
    storm,
    source: 'SNOTEL', slug: `snotel-${id}`, name: meta.name, lat: meta.latitude, lon: meta.longitude,
    snowElev: Math.round(meta.elevation), time: new Date(last).toISOString(),
    depthIn: depth, snow24In, snowDerived: true, swe24In, densityPct, sweIn: swe,
    slrSrc: densityPct != null ? est.src : null, slrRange: densityPct != null ? [est.lo, est.hi] : null,
    tempF: nowV('TOBS') != null ? Math.round(nowV('TOBS')) : null,
    tempMin24F: temps.length ? Math.round(Math.min(...temps)) : null,
    tempMax24F: temps.length ? Math.round(Math.max(...temps)) : null,
    rainIn: null, gustMax24Mph: null, windMph: null,
    url: `https://wcc.sc.egov.usda.gov/nwcc/site?sitenum=${id}`,
    hourly: hours.map(t => [new Date(t).toISOString(), T.get(t) ?? null, D.get(t) ?? null, null, null]),
  };
}

/** Active SNOTEL sites: all of Washington, and in `near.states` (e.g. Oregon) those within `near.km` of one of
 *  `near.points` (the zones there), minus those within `minKm` of an NWAC station. */
export async function fetchSnotel(get, nwacStations = [], { minKm = 6, now = Date.now(), near = null } = {}) {
  const metas = await get(`${API}/stations?stationTriplets=*:WA:SNTL&returnStationElements=false&activeOnly=true`);
  for (const st of near?.states || []) {
    const m2 = await get(`${API}/stations?stationTriplets=*:${st}:SNTL&returnStationElements=false&activeOnly=true`);
    metas.push(...m2.filter(m => m.latitude && near.points.some(p => km([m.latitude, m.longitude], p) <= near.km)));
  }
  const keep = metas.filter(m => m.latitude && !nwacStations.some(s => s.lat != null && km([m.latitude, m.longitude], [s.lat, s.lon]) < minKm));
  const day = ms => new Date(ms - 8 * 3600e3).toISOString().slice(0, 10);
  const out = [];
  // Ten days of hourly data is slow to serve: small batches, and one failed batch doesn't lose the rest.
  let failed = 0;
  for (let i = 0; i < keep.length; i += 8) {
    const chunk = keep.slice(i, i + 8);
    let rows;
    try {
      rows = await get(`${API}/data?stationTriplets=${chunk.map(m => m.stationTriplet).join(',')}&elements=SNWD,WTEQ,TOBS&duration=HOURLY&beginDate=${day(now - 10 * 864e5)}&endDate=${day(now + 864e5)}&periodRef=END`);
    } catch (e) { failed++; continue; }
    for (const m of chunk) {
      const s = parseSnotelStation(m, rows.find(r => r.stationTriplet === m.stationTriplet), now);
      if (s) out.push(s);
    }
  }
  if (!out.length && failed) throw new Error(`SNOTEL: all ${failed} batches failed`);
  return out;
}
