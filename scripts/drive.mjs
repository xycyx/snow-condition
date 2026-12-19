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

/** OSRM durations (s) → { origins:[{id,name,zh}], min:{originId:{zoneId:minutes}}, source }. Base origin = first. */
export function driveTable(origins, zones, durations) {
  const base = durations?.[0];
  const min = {};
  origins.forEach((o, i) => {
    min[o.id] = {};
    zones.forEach((z, j) => {
      const raw = durations?.[i]?.[j], ref = base?.[j];
      if (raw == null || !ref || z.driveMin == null) return;
      min[o.id][z.id] = i === 0 ? z.driveMin : Math.max(15, Math.round((z.driveMin + (raw - ref) / 60) / 5) * 5); // nearest 5 min
    });
  });
  return { origins: origins.map(({ id, name, zh }) => ({ id, name, zh })), min, source: 'OSRM (OpenStreetMap): the hand-checked Mercer Island time plus the routed difference' };
}
