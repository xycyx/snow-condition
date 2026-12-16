#!/usr/bin/env node
// Fetches NWAC, NWS, WSDOT and Synoptic data, scores each zone, writes site/data/latest.json.
// Env: WSDOT_ACCESS_CODE (optional), SYNOPTIC_TOKEN (optional), GITHUB_REPOSITORY (for User-Agent).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  dayWindows, summariseGrid, gridOutlook, parseNwacProduct, parsePass, pickCameras,
  parseSynoptic, scoreZone, pacificDate, pacificHour, pacificDay, stripHtml,
} from './lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || join(root, 'site/data/latest.json');
const cfg = JSON.parse(await readFile(join(root, 'config/zones.json'), 'utf8'));

const UA = `wa-backcountry-dashboard (https://github.com/${process.env.GITHUB_REPOSITORY || 'personal-project'})`;
const WSDOT = process.env.WSDOT_ACCESS_CODE;
const SYNOPTIC = process.env.SYNOPTIC_TOKEN;

const status = {};
function note(src, ok, msg) {
  const s = (status[src] ||= { ok: 0, fail: 0, errors: [] });
  if (ok) s.ok++; else { s.fail++; if (s.errors.length < 5) s.errors.push(msg); }
}

async function get(url, { json = true, tries = 3, headers = {} } = {}) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: json ? 'application/geo+json, application/json' : '*/*', ...headers },
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return json ? await res.json() : await res.text();
    } catch (e) {
      err = e;
      await new Promise(r => setTimeout(r, 1500 * (i + 1)));
    }
  }
  throw new Error(`${url.replace(/(AccessCode|token)=[^&]+/gi, '$1=***')}: ${err.message}`);
}

const safe = async (src, fn) => {
  try { const v = await fn(); note(src, true); return v; }
  catch (e) { note(src, false, e.message); console.warn(`[${src}]`, e.message); return null; }
};

const now = new Date();
// After 3 pm the touring day is over: show tomorrow and the day after.
const shift = pacificHour(now) >= 15 ? 1 : 0;
const days = [0, 1].map(i => dayWindows(now, i + shift));
const month = pacificDate(now).m;

// ---- NWAC ----
const map = await safe('NWAC', () => get('https://api.avalanche.org/v2/public/products/map-layer/NWAC'));
const nwacZones = {};
for (const f of map?.features || []) {
  nwacZones[f.properties.name.toLowerCase()] = {
    id: f.id, name: f.properties.name, link: f.properties.link,
    offSeason: f.properties.off_season, travelAdvice: f.properties.travel_advice,
  };
}
const nwacNeeded = [...new Set(cfg.zones.map(z => z.nwacZone.toLowerCase()))];
const nwacProducts = {};
await Promise.all(nwacNeeded.map(async n => {
  const z = nwacZones[n];
  if (!z) return;
  nwacProducts[n] = await safe('NWAC', async () => parseNwacProduct(
    await get(`https://api.avalanche.org/v2/public/product?type=forecast&center_id=NWAC&zone_id=${z.id}`)));
}));

// ---- WSDOT ----
let passes = [], cams = [];
if (WSDOT) {
  const p = await safe('WSDOT 山口', () => get(`https://wsdot.wa.gov/Traffic/api/MountainPassConditions/MountainPassConditionsREST.svc/GetMountainPassConditionsAsJson?AccessCode=${WSDOT}`));
  passes = (p || []).map(parsePass);
  cams = (await safe('WSDOT 摄像头', () => get(`https://wsdot.wa.gov/Traffic/api/HighwayCameras/HighwayCamerasREST.svc/GetCamerasAsJson?AccessCode=${WSDOT}`))) || [];
} else {
  status['WSDOT 山口'] = { ok: 0, fail: 0, errors: ['未设置 WSDOT_ACCESS_CODE'] };
}

// ---- NWS: points → grid + forecast, per zone ----
const afdOffices = new Set();
const nws = {};
for (const z of cfg.zones) {
  nws[z.id] = await safe('NWS', async () => {
    const [lat, lon] = z.point;
    const pt = (await get(`https://api.weather.gov/points/${lat},${lon}`)).properties;
    afdOffices.add(pt.cwa);
    const [grid, fc] = await Promise.all([get(pt.forecastGridData), get(pt.forecast)]);
    const gp = grid.properties;
    return {
      office: pt.cwa,
      gridElevFt: gp.elevation?.value != null ? Math.round(gp.elevation.value * 3.28084) : null,
      days: days.map(w => summariseGrid(gp, w)),
      outlook: gridOutlook(gp, now, 72),
      periods: fc.properties.periods.slice(0, 6).map(p => ({
        name: p.name, start: p.startTime, day: p.isDaytime, temp: p.temperature,
        wind: `${p.windDirection} ${p.windSpeed}`, short: p.shortForecast, text: p.detailedForecast,
        pop: p.probabilityOfPrecipitation?.value ?? null,
      })),
      updated: fc.properties.updateTime || fc.properties.generatedAt,
    };
  });
}

// ---- NWS Area Forecast Discussions ----
const afd = {};
for (const o of afdOffices) {
  afd[o] = await safe('NWS 预报讨论', async () => {
    const list = await get(`https://api.weather.gov/products/types/AFD/locations/${o}`);
    const first = list['@graph']?.[0];
    if (!first) return null;
    const p = await get(first['@id']);
    return { issued: p.issuanceTime, text: p.productText };
  });
}

// ---- Synoptic stations ----
const stations = {};
if (SYNOPTIC) {
  for (const z of cfg.zones) {
    const q = z.stations?.length ? `stid=${z.stations.join(',')}` : `radius=${z.point[0]},${z.point[1]},12&limit=4`;
    stations[z.id] = await safe('气象站', async () => parseSynoptic(await get(
      `https://api.synopticdata.com/v2/stations/timeseries?token=${SYNOPTIC}&${q}&recent=4320` +
      `&vars=air_temp,snow_depth,wind_speed,wind_gust,wind_direction&units=english,speed|mph&obtimezone=utc&status=active`
    ), now.getTime()));
  }
} else {
  status['气象站'] = { ok: 0, fail: 0, errors: ['未设置 SYNOPTIC_TOKEN'] };
}

// ---- assemble ----
const matchPass = key => key ? passes.find(p => p.name.toLowerCase().includes(key.toLowerCase())) || null : null;

const zones = cfg.zones.map(z => {
  const nk = z.nwacZone.toLowerCase();
  const nz = nwacZones[nk];
  const prod = nwacProducts[nk];
  const w = nws[z.id];
  const st = stations[z.id] || [];
  const pass = matchPass(z.pass);
  // Highest-elevation station reporting depth change: best proxy for recent snowfall.
  const snowSt = st.filter(s => s.depth72In != null).sort((a, b) => (b.elevFt || 0) - (a.elevFt || 0))[0];
  const obsSnow72In = snowSt ? Math.max(0, snowSt.depth72In) : null;

  const scored = days.map((win, i) => {
    // NWAC publishes in the evening for the next day: map "current"/"tomorrow" by the forecast's own dates.
    const cur = prod?.expires ? pacificDay(new Date(Date.parse(prod.expires) - 12 * 3600e3)) : null;
    const key = win.date === cur ? 'current' : win.date === (cur && pacificDay(new Date(Date.parse(prod.expires) + 12 * 3600e3))) ? 'tomorrow' : null;
    const danger = (key && prod?.days?.[key]) || null;
    return {
      date: win.date,
      danger,
      wx: w?.days?.[i] || null,
      ...scoreZone({ zone: z, danger, problems: prod?.problems || [], wx: w?.days?.[i] || null,
        obsSnow72In: i === 0 ? obsSnow72In : null, pass, month }),
    };
  });

  return {
    id: z.id, name: z.name, sub: z.sub, baseFt: z.baseFt, topFt: z.topFt, point: z.point,
    nwac: nz ? {
      zone: nz.name, link: nz.link, offSeason: nz.offSeason,
      published: prod?.published, expires: prod?.expires, author: prod?.author,
      bottomLine: prod?.bottomLine, discussion: prod?.discussion, problems: prod?.problems || [],
      travelAdvice: stripHtml(nz.travelAdvice),
    } : null,
    nws: w ? { office: w.office, gridElevFt: w.gridElevFt, periods: w.periods, outlook: w.outlook, updated: w.updated } : null,
    pass,
    stations: st,
    cams: cams.length ? pickCameras(cams, z.camCenter || z.point, z.camRadiusKm || 10) : [],
    links: [
      ...(nz ? [{ label: `NWAC ${nz.name} 预报`, url: nz.link }] : []),
      { label: 'NWS 点预报', url: `https://forecast.weather.gov/MapClick.php?lat=${z.point[0]}&lon=${z.point[1]}` },
      ...z.links,
    ],
    days: scored,
  };
});

const data = {
  generated: now.toISOString(),
  origin: cfg.origin,
  days: days.map(d => d.date),
  zones,
  afd,
  status,
};

await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(data));
console.log(`wrote ${out}`);
for (const [k, v] of Object.entries(status)) console.log(`  ${k}: ok ${v.ok}, fail ${v.fail}${v.errors.length ? ' — ' + v.errors.join('; ') : ''}`);
for (const z of zones) {
  const d = z.days[0];
  console.log(`  ${z.name.padEnd(24)} ${String(d.score ?? '-').padStart(3)} ${d.verdict.padEnd(5)} danger ${d.danger ? `${d.danger.btl}/${d.danger.ntl}/${d.danger.atl}` : '-'}  snow ${d.wx?.snowIn ?? '-'}in  gust ${d.wx?.gustMaxMph ?? '-'}  lvl ${d.wx?.snowLevelMaxFt ?? '-'}`);
}
