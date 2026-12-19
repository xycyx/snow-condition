// Drive times from a few common start points to each zone, from one OSRM table request (router.project-osrm.org,
// OpenStreetMap data). The routed point is the zone's map point, not the trailhead, and OSRM knows nothing of
// winter roads, so each zone is scaled so that the default start (Mercer Island) matches the hand-checked
// driveMin in config/zones.json; the same factor then applies to every other start point.

export const OSRM = 'https://router.project-osrm.org/table/v1/driving/';

export function driveUrl(origins, zones) {
  const pts = [...origins, ...zones.map(z => ({ lat: z.point[0], lon: z.point[1] }))].map(p => `${p.lon.toFixed(4)},${p.lat.toFixed(4)}`).join(';');
  const src = origins.map((_, i) => i).join(';'), dst = zones.map((_, j) => origins.length + j).join(';');
  return `${OSRM}${pts}?sources=${src}&destinations=${dst}&annotations=duration`;
}

/** OSRM durations (s) → { origins:[{id,name,zh}], min:{originId:{zoneId:minutes}}, source }. Base origin = first. */
export function driveTable(origins, zones, durations) {
  const base = durations?.[0];
  const min = {};
  origins.forEach((o, i) => {
    min[o.id] = {};
    zones.forEach((z, j) => {
      const raw = durations?.[i]?.[j], ref = base?.[j];
      if (raw == null || !ref || z.driveMin == null) return;
      const k = Math.min(1.6, Math.max(0.8, (z.driveMin * 60) / ref)); // calibration, kept within a sane range
      min[o.id][z.id] = i === 0 ? z.driveMin : Math.round((raw * k) / 300) * 5; // nearest 5 minutes
    });
  });
  return { origins: origins.map(({ id, name, zh }) => ({ id, name, zh })), min, source: 'OSRM (OpenStreetMap), scaled per zone to the hand-checked Mercer Island times' };
}
