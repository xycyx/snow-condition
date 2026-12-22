// Open-Meteo counts weighted API calls against its free limits (600 / minute, 5,000 / hour, 10,000 / day).
// The weight of one request, as the Open-Meteo website computes it (open-meteo-website,
// src/lib/components/response/results-preview.svelte and src/lib/utils/meteo.ts):
//   max(1, variables × models / 10 × max(1, days / 14)) × locations,
// where an ensemble model counts once per member (ECMWF IFS 0.25° 51, GFS 0.25° 31).
const MEMBERS = { ecmwf_ifs025: 51, ecmwf_aifs025: 51, gfs025: 31, gfs05: 31, ncep_gefs025: 31, ncep_gefs05: 31, ncep_gefs_seamless: 31, icon_seamless: 40, gem_global: 21 };

export function omWeight(url) {
  const u = new URL(url), q = k => u.searchParams.get(k);
  const models = (q('models') || '').split(',').filter(Boolean);
  const nModels = u.hostname.startsWith('ensemble') ? models.reduce((s, m) => s + (MEMBERS[m] ?? 1), 0) : models.length;
  const count = k => (q(k) ? q(k).split(',').filter(Boolean).length : 0);
  const nVars = count('hourly') + count('daily') + count('current') + count('minutely_15');
  const nDays = q('start_date') && q('end_date') ? (Date.parse(q('end_date')) - Date.parse(q('start_date'))) / 864e5 + 1
    : Number(q('forecast_days') ?? 7) + Number(q('past_days') ?? 0);
  const nLoc = (q('latitude') || '0').split(',').length;
  const vw = nVars * Math.max(nModels, 1) / 10;
  return Math.max(1, Math.max(vw, vw * nDays / 14)) * nLoc;
}
