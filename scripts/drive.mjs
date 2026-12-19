// Drive times from a few common start points to each zone, from one OSRM table request (router.project-osrm.org,
// OpenStreetMap data). The routed point is the zone's map point, not the trailhead, and OSRM knows nothing of
// winter roads, so each start point gets the hand-checked Mercer Island time in config/zones.json plus OSRM's
// difference between the two routes (an offset, not a ratio: the snapping and access-road error is about the same
// minutes from everywhere, and a ratio blows up when OSRM picks a long way round).

export const OSRM = 'https://router.project-osrm.org/table/v1/driving/';

export function driveUrl(origins, zones) {
  const pts = [...origins, ...zones.map(z => ({ lat: z.point[0], lon: z.point[1] }))].map(p => `${p.lon.toFixed(4)},${p.lat.toFixed(4)}`).join(';');
  const src = origins.map((_, i) => i).join(';'), dst = zones.map((_, j) => origins.length + j).join(';');
  return `${OSRM}${pts}?sources=${src}&destinations=${dst}&annotations=duration`;
}

/** OSRM durations (s) → { origins:[{id,name,zh}], min:{originId:{zoneId:minutes}}, raw:[zoneIds], source }.
 *  Base origin = first, always the hand-checked time. Usually the others get that plus OSRM's difference. Where
 *  OSRM's base route is more than 40 min off the hand-checked time (a slow mountain road in OSRM, a seasonal closure,
 *  a point snapped to another road) a difference would mix two routes, so that zone scales OSRM's times by the ratio
 *  of the two instead (listed in `scaled`). */
export function driveTable(origins, zones, durations) {
  const base = durations?.[0];
  const min = Object.fromEntries(origins.map(o => [o.id, {}]));
  const scaled = [];
  zones.forEach((z, j) => {
    const ref = base?.[j];
    if (!ref || z.driveMin == null) return;
    const own = Math.abs(ref / 60 - z.driveMin) > 40;
    if (own) scaled.push(z.id);
    origins.forEach((o, i) => {
      const d = durations?.[i]?.[j];
      if (d == null) return;
      const m = i === 0 ? z.driveMin : own ? (d / ref) * z.driveMin : z.driveMin + (d - ref) / 60;
      min[o.id][z.id] = Math.max(15, Math.round(m / 5) * 5);
    });
  });
  return { origins: origins.map(({ id, name, zh }) => ({ id, name, zh })), min, scaled, source: 'OSRM (OpenStreetMap), calibrated to the hand-checked Mercer Island times' };
}
