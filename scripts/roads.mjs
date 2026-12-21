// Road ice: WSDOT road-weather stations (Scanweb: pavement temperature and the freezing point of the
// moisture on the pavement given the de-icer in use), WSDOT highway alerts (collisions, closures) and the
// next hours' air temperature, for the drive from each start point and on each zone's access road.
// A snapshot, not live: it is as old as the build. Rules, not a model of the pavement heat balance.

const R = 6371;
const km = (a, b) => {
  const t = x => x * Math.PI / 180;
  const h = Math.sin(t(b[0] - a[0]) / 2) ** 2 + Math.cos(t(a[0])) * Math.cos(t(b[0])) * Math.sin(t(b[1] - a[1]) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const fOf = c => (c == null || !Number.isFinite(+c) ? null : Math.round((+c * 9 / 5 + 32) * 10) / 10);
const msDate = s => { // WCF "/Date(1734567890000-0800)/" or ISO
  if (!s) return null;
  const m = String(s).match(/Date\((-?\d+)/);
  let t = m ? +m[1] : Date.parse(s);
  // Scanweb gives local Pacific time with no offset ("2026-12-20T21:15:00"): read it as Pacific.
  if (!m && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(String(s))) {
    const u = Date.parse(s + 'Z'), d = new Date(u);
    const off = (Date.parse(d.toLocaleString('en-US', { timeZone: 'UTC' })) - Date.parse(d.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })));
    t = u + off;
  }
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
// Dew point (°F) from air temperature (°F) and relative humidity (%), Magnus formula.
export function dewF(airF, rh) {
  if (airF == null || !rh) return null;
  const c = (airF - 32) * 5 / 9, g = Math.log(rh / 100) + 17.62 * c / (243.12 + c);
  return Math.round((243.12 * g / (17.62 - g) * 9 / 5 + 32) * 10) / 10;
}

/** WSDOT Scanweb readings → stations with a pavement sensor. */
export function parseScanweb(list, now = Date.now()) {
  return (list || []).map(s => {
    const surf = (s.SurfaceMeasurements || []).filter(m => m.SurfaceTemperature != null);
    if (!surf.length || s.Latitude == null) return null;
    const time = msDate(s.ReadingTime);
    if (!time || now - Date.parse(time) > 3 * 3600e3) return null; // stale sensor
    const surfF = Math.min(...surf.map(m => fOf(m.SurfaceTemperature)));
    const fz = surf.map(m => fOf(m.RoadFreezingTemperature)).filter(v => v != null && v > 0 && v <= 33);
    const airF = fOf(s.AirTemperature), rh = s.RelativeHumidty ?? null;
    return {
      id: (s.StationId || '').trim() || String(s.WeatherStationId ?? s.StationName), name: s.StationName, lat: +s.Latitude, lon: +s.Longitude,
      elevFt: s.Elevation != null ? Math.round(s.Elevation * 3.281) : null, time,
      surfF, freezeF: fz.length ? Math.max(...fz) : null, airF, rh, dewF: dewF(airF, rh),
      p3mm: s.PrecipitationPast3Hours ?? null, p12mm: s.PrecipitationPast12Hours ?? null,
      cond: [...new Set(surf.map(m => m.RoadSurfaceCondition).filter(v => v != null))],
    };
  }).filter(Boolean);
}

/**
 * One station's ice risk.
 *  ice:   pavement at or below the freezing point of its moisture, and moisture is there (recent precipitation,
 *         humid air or frost forming) — ice or frozen slush is likely, including clear "black" ice.
 *  frost: pavement below freezing and the dew point at or above the pavement — frost forms on a dry road.
 *  cold:  pavement below freezing but dry for now: anything wet on it (melt-off, spray, shade) will freeze.
 *  watch: pavement within 3 °F of freezing with moisture around: can turn icy as it cools.
 */
export function iceRisk(s) {
  if (s?.surfF == null) return null;
  const fz = s.freezeF ?? 32;
  const wet = (s.p3mm ?? 0) > 0.2 || (s.p12mm ?? 0) > 1 || (s.rh ?? 0) >= 92;
  const frost = s.dewF != null && s.dewF >= s.surfF - 0.5 && s.surfF <= 32;
  if (s.surfF <= fz && (wet || frost)) return wet ? 'ice' : 'frost';
  if (s.surfF <= fz) return 'cold';
  if (s.surfF <= fz + 3 && (wet || (s.airF != null && s.airF <= 34))) return 'watch';
  if (s.surfF <= 32 && wet) return 'watch'; // treated, but snow and rain dilute the brine
  return 'ok';
}
export const RISK_ORDER = ['ok', 'watch', 'cold', 'frost', 'ice'];
const rank = r => RISK_ORDER.indexOf(r);

/** Stations near a point (optionally below an elevation), worst first. */
export function nearby(stations, at, radiusKm, maxFt = Infinity) {
  return stations.map(s => ({ ...s, risk: iceRisk(s), km: Math.round(km(at, [s.lat, s.lon])) }))
    .filter(s => s.km <= radiusKm && (s.elevFt ?? 0) <= maxFt && s.risk)
    .sort((a, b) => rank(b.risk) - rank(a.risk) || a.surfF - b.surfF);
}

/** Summary for an area: worst level, counts and the few stations that show it. */
export function areaSummary(list, keep = 4) {
  if (!list.length) return null;
  const counts = Object.fromEntries(RISK_ORDER.map(r => [r, list.filter(s => s.risk === r).length]));
  const pick = ({ id, name, elevFt, surfF, freezeF, airF, dewF, risk, km, time }) => ({ id, name, elevFt, surfF, freezeF, airF, dewF, risk, km, time });
  return { worst: list[0].risk, n: list.length, counts, minSurfF: Math.min(...list.map(s => s.surfF)), stations: list.slice(0, keep).map(pick) };
}

/**
 * The next hours from a model: when the air drops to freezing after a wet spell, water and slush left on the
 * road refreeze (most of tonight's crashes in a wet-snow event). hourly: {time[], t[] °F, p[] in, snow[] in, cloud[] %}.
 */
export function refreeze(h, nowIso) {
  if (!h?.time?.length) return null;
  const i0 = Math.max(0, h.time.findIndex(t => t >= nowIso.slice(0, 13)));
  const past = (k, n) => h[k].slice(Math.max(0, i0 - n), i0 + 1).reduce((a, v) => a + (v || 0), 0);
  const wet12 = past('p', 12), snow12 = past('snow', 12);
  const ahead = h.time.slice(i0, i0 + 18).map((t, k) => ({ t, f: h.t[i0 + k], p: h.p[i0 + k] || 0, s: h.snow[i0 + k] || 0, c: h.cloud?.[i0 + k] }));
  const fallingSnow = ahead.slice(0, 3).some(x => x.s > 0.05 && x.f <= 35);
  const frz = ahead.find(x => x.f != null && x.f <= 32);
  const minF = Math.min(...ahead.map(x => x.f).filter(v => v != null));
  const clearing = frz ? ahead.filter(x => x.t >= frz.t).slice(0, 6).some(x => x.c != null && x.c < 50) : false;
  const level = (wet12 >= 0.04 || snow12 >= 0.2) && frz ? 'refreeze' : fallingSnow ? 'snow' : frz && minF <= 30 ? 'cold' : null;
  return { level, wet12In: Math.round(wet12 * 100) / 100, snow12In: Math.round(snow12 * 10) / 10, freezeAt: frz?.t || null, minF: Number.isFinite(minF) ? Math.round(minF) : null, clearing };
}

/** WSDOT highway alerts → collisions and closures near a point. */
export function alertsNear(alerts, at, radiusKm, now = Date.now()) {
  const list = (alerts || []).map(a => {
    const loc = a.StartRoadwayLocation || {};
    if (!loc.Latitude) return null;
    const d = km(at, [+loc.Latitude, +loc.Longitude]);
    if (d > radiusKm) return null;
    const start = msDate(a.StartTime);
    return { cat: a.EventCategory || '', head: (a.HeadlineDescription || '').replace(/\s+/g, ' ').trim().slice(0, 160), road: loc.RoadName || '', start, prio: a.Priority || '' };
  }).filter(Boolean);
  const crash = list.filter(a => /collision|crash|disabled|spin|incident/i.test(a.cat + ' ' + a.head) && (!a.start || now - Date.parse(a.start) < 6 * 3600e3));
  const closed = list.filter(a => /clos|blocked/i.test(a.cat + ' ' + a.head));
  return { crashes: crash.length, closures: closed.length, recent: crash.sort((a, b) => (b.start || '').localeCompare(a.start || '')).slice(0, 3) };
}
