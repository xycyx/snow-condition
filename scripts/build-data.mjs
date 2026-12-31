#!/usr/bin/env node
// Fetches NWAC, NWS, WSDOT and Synoptic data, scores each zone, writes site/data/latest.json.
// Env: WSDOT_ACCESS_CODE (optional), SYNOPTIC_TOKEN (optional), GITHUB_REPOSITORY (for User-Agent).
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  dayWindows, summariseGrid, gridOutlook, parseNwacProduct, parsePass, pickCameras,
  parseSynoptic, scoreZone, pacificDate, pacificHour, pacificDay, pacificTime, stripHtml,
  blendWx, km, zoneBands, bandOf, bandDay,
  npsGate,
} from './lib.mjs';
import { parseMountainWeather, nwacWeatherFor } from './nwac-weather.mjs';
import { parseStationPage, summariseStation, cleanBoard, boardSnow, boardHourly } from './nwac-stations.mjs';
import { aiSummary } from './ai-summary.mjs';
import { fetchSnotel } from './snotel.mjs';
import { fetchBcSnow } from './bc-snow.mjs';
import { parseAvCanProduct, avCanFor } from './avcan.mjs';
import { omWeight } from './om-weight.mjs';
import { collectTexts } from './translate.mjs';
import { obsTags } from './obs-tags.mjs';
import { mergeHistory, stormStats } from './storm.mjs';
import { weatherBrief } from './brief.mjs';
import { buildFigs } from './figs.mjs';
import { driveUrl, driveTable } from './drive.mjs';
import { parseScanweb, nearby, areaSummary, refreeze, alertsNear } from './roads.mjs';
import { aiBrief, briefMarkdown } from './ai-brief.mjs';
import { historyUrl, parseHistory, surfaceAt, surfaceHints, recapDays, blendStations, periods, boardPeriods, boardHours } from './snowpack.mjs';
import { snowpackAt, depthChange } from './layers.mjs';
import { windUrl, parseWind, windDay } from './wind.mjs';
import { ensembleUrl, parseEnsemble, agreement, weekTotals, ensExtrasUrl, parseEnsExtras } from './ensemble.mjs';
import { openMeteoUrl, parseOpenMeteo, windyBody, parseWindy, summariseModel, halvesOf, OPEN_METEO_MODELS, WINDY_PARAM_SETS } from './models.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || join(root, 'site/data/latest.json');
const cfg = JSON.parse(await readFile(join(root, 'config/zones.json'), 'utf8'));

const UA = `snow-condition-dashboard (https://github.com/${process.env.GITHUB_REPOSITORY || 'personal-project'})`;
const WSDOT = process.env.WSDOT_ACCESS_CODE;
const SYNOPTIC = process.env.SYNOPTIC_TOKEN;
const WINDY = process.env.WINDY_API_KEY;

const status = {};
function note(src, ok, msg) {
  const s = (status[src] ||= { ok: 0, fail: 0, errors: [] });
  if (ok) s.ok++; else { s.fail++; if (s.errors.length < 5) s.errors.push(msg); }
}

// Response cache. Scheduled runs (every 6 h) fetch fresh and save every response (HTTP_CACHE_DIR, kept by actions/cache);
// runs that only test the site or the pipeline (push builds) set HTTP_CACHE_MAX_AGE_H and reuse responses
// younger than that, so they still parse and score everything without calling the weather APIs again.
const CACHE_DIR = process.env.HTTP_CACHE_DIR;
const CACHE_MAX_MS = Number(process.env.HTTP_CACHE_MAX_AGE_H || 0) * 3600e3;
const cacheStats = { hit: 0, miss: 0 };
if (CACHE_DIR) { // drop responses older than 2 days (URLs with dates in them would pile up)
  const { readdir, rm } = await import('node:fs/promises');
  for (const f of await readdir(CACHE_DIR).catch(() => [])) {
    const fp = join(CACHE_DIR, f);
    if (Date.now() - (await stat(fp)).mtimeMs > 48 * 3600e3) await rm(fp).catch(() => {});
  }
}
const cacheFile = (url, body) => join(CACHE_DIR, createHash('sha1').update(url + (body ? JSON.stringify(body) : '')).digest('hex') + '.json');

const staleUsed = []; // responses older than this run, used because the live request failed
async function get(url, opts = {}) {
  if (!CACHE_DIR || opts.noCache) return getLive(url, opts);
  const f = cacheFile(url, opts.body);
  if (CACHE_MAX_MS) {
    try {
      if (Date.now() - (await stat(f)).mtimeMs < CACHE_MAX_MS) { cacheStats.hit++; return JSON.parse(await readFile(f, 'utf8')).v; }
    } catch {}
    cacheStats.miss++;
  }
  let v;
  try { v = await getLive(url, opts); }
  catch (e) {
    // The source refused or is down (Open-Meteo's daily limit, 12/31/2026: every zone lost its weather). The last
    // good response, up to 24 h old, beats an empty page. Its forecast hours still cover the days shown.
    const age = await stat(f).then(s => Date.now() - s.mtimeMs, () => Infinity);
    if (age > 24 * 36e5) throw e;
    const old = await readFile(f, 'utf8').then(t => JSON.parse(t).v, () => null);
    if (old == null) throw e;
    staleUsed.push({ host: new URL(url).hostname, h: Math.round(age / 36e5), why: e.message.slice(-120) });
    return old;
  }
  await mkdir(CACHE_DIR, { recursive: true }).then(() => writeFile(f, JSON.stringify({ v }))).catch(() => {});
  return v;
}

// Open-Meteo counts weighted calls per minute (limit 600; an ensemble request weighs ~75). Keep the last minute's
// weight under 500 by waiting before a request that would pass it.
const omSpent = [];
async function omPace(url) {
  if (!/open-meteo\.com/.test(url)) return;
  const w = omWeight(url);
  for (;;) {
    const now = Date.now();
    while (omSpent.length && now - omSpent[0][0] > 60e3) omSpent.shift();
    const sum = omSpent.reduce((a, [, x]) => a + x, 0);
    if (!omSpent.length || sum + w <= 500) break;
    await new Promise(r => setTimeout(r, omSpent[0][0] + 60e3 - now + 200));
  }
  omSpent.push([Date.now(), w]);
}
async function getLive(url, { json = true, tries = 3, headers = {}, body } = {}) {
  let err;
  for (let i = 0; i < tries; i++) {
    await omPace(url);
    try {
      const res = await fetch(url, {
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
        headers: { 'User-Agent': UA, Accept: json ? 'application/geo+json, application/json' : '*/*',
          ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200)}`);
      return json ? await res.json() : await res.text();
    } catch (e) {
      err = e;
      if (/Daily API request limit/.test(e.message)) break; // no use asking again today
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
// Today always stays first (what fell and what was measured). After 3 pm the page selects tomorrow by
// default and the list grows by one day, so there are still 7 days ahead.
const shift = pacificHour(now) >= 15 ? 1 : 0;
const NDAYS = 7 + shift; // NWAC rates two days; later days are weather and snow surface only
const days = Array.from({ length: NDAYS }, (_, i) => dayWindows(now, i));
const month = pacificDate(now).m;

// Previous deployed data: reused for the AI summary and for observations when they were not scraped this run.
const repo = process.env.GITHUB_REPOSITORY;
const previous = repo ? await (async () => {
  const [owner, name] = repo.split('/');
  try { return await get(`https://${owner.toLowerCase()}.github.io/${name}/data/latest.json`, { tries: 1, noCache: true }); } catch { return null; }
})() : null;

// ---- NWAC ----
const map = await safe('NWAC', () => get('https://api.avalanche.org/v2/public/products/map-layer/NWAC'));
const nwacZones = {};
for (const f of map?.features || []) {
  nwacZones[f.properties.name.toLowerCase()] = {
    id: f.id, name: f.properties.name, link: f.properties.link,
    offSeason: f.properties.off_season, travelAdvice: f.properties.travel_advice,
  };
}
const nwacNeeded = Object.keys(nwacZones); // all zones: the map colours every polygon
const nwacProducts = {};
await Promise.all(nwacNeeded.map(async n => {
  const z = nwacZones[n];
  if (!z) return;
  nwacProducts[n] = await safe('NWAC', async () => parseNwacProduct(
    await get(`https://api.avalanche.org/v2/public/product?type=forecast&center_id=NWAC&zone_id=${z.id}`)));
}));

// ---- Other avalanche centers for zones outside NWAC (zones.json `avy`): another avalanche.org center (e.g. COAA,
// Central Oregon) by zone name, or Avalanche Canada by the zone's point. Same product shape as NWAC's. ----
const avyZone = {}, avyProd = {};
const otherZones = cfg.zones.filter(z => z.avy && z.avy.center !== 'NWAC');
for (const c of new Set(otherZones.filter(z => z.avy.center !== 'AvCan').map(z => z.avy.center))) {
  const m = await safe('雪崩预报（其他中心）', () => get(`https://api.avalanche.org/v2/public/products/map-layer/${c}`));
  for (const z of otherZones.filter(z => z.avy.center === c)) {
    const f = (m?.features || []).find(f => f.properties.name.toLowerCase() === z.avy.zone.toLowerCase());
    if (!f) continue;
    avyZone[z.id] = { id: f.id, center: c, name: f.properties.name, link: f.properties.link, offSeason: f.properties.off_season, travelAdvice: f.properties.travel_advice };
    avyProd[z.id] = await safe('雪崩预报（其他中心）', async () => parseNwacProduct(
      await get(`https://api.avalanche.org/v2/public/product?type=forecast&center_id=${c}&zone_id=${f.id}`)));
  }
}
if (otherZones.some(z => z.avy.center === 'AvCan')) {
  const areas = await safe('Avalanche Canada', () => get('https://api.avalanche.ca/forecasts/en/areas'));
  const products = await safe('Avalanche Canada', () => get('https://api.avalanche.ca/forecasts/en/products'));
  for (const z of otherZones.filter(z => z.avy.center === 'AvCan')) {
    const pr = parseAvCanProduct(avCanFor(areas, products, z.point));
    if (!pr) { note('Avalanche Canada', false, `${z.id}: no forecast area`); continue; }
    avyZone[z.id] = { center: 'AvCan', name: z.avy.zone || pr.title, link: pr.link || 'https://avalanche.ca/map', offSeason: false, travelAdvice: null };
    avyProd[z.id] = pr;
  }
}

// ---- WSDOT ----
let passes = [], cams = [], scanweb = [], hwAlerts = [];
if (WSDOT) {
  const p = await safe('WSDOT 山口', () => get(`https://wsdot.wa.gov/Traffic/api/MountainPassConditions/MountainPassConditionsREST.svc/GetMountainPassConditionsAsJson?AccessCode=${WSDOT}`));
  passes = (p || []).map(parsePass);
  cams = (await safe('WSDOT 摄像头', () => get(`https://wsdot.wa.gov/Traffic/api/HighwayCameras/HighwayCamerasREST.svc/GetCamerasAsJson?AccessCode=${WSDOT}`))) || [];
  // Road-weather stations (pavement temperature) and highway alerts, for the road-ice summary.
  scanweb = (await safe('WSDOT 路面气象站', () => get(`https://wsdot.wa.gov/traffic/api/api/Scanweb?AccessCode=${WSDOT}`, { tries: 2 }))) || [];
  hwAlerts = (await safe('WSDOT 交通事件', () => get(`https://wsdot.wa.gov/Traffic/api/HighwayAlerts/HighwayAlertsREST.svc/GetAlertsAsJson?AccessCode=${WSDOT}`, { tries: 2 }))) || [];
} else {
  status['WSDOT 山口'] = { ok: 0, fail: 0, errors: ['未设置 WSDOT_ACCESS_CODE'], errorsEn: ['WSDOT_ACCESS_CODE not set'] };
}

// ---- NWS: points → grid + forecast, per zone ----
const afdOffices = new Set();
const nws = {};
for (const z of cfg.zones) {
  if (z.country === 'CA') continue; // NWS covers the US only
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
  status['气象站'] = { ok: 0, fail: 0, errors: ['未设置 SYNOPTIC_TOKEN'], errorsEn: ['SYNOPTIC_TOKEN not set'] };
}

// ---- NWAC Mountain Weather Forecast (human forecast, parsed from the web page) ----
const mwf = await safe('NWAC 山地天气', async () => {
  const m = parseMountainWeather(await get('https://nwac.us/weather/forecast', { json: false }));
  if (!Object.keys(m.zones).length && !Object.keys(m.stations).length) throw new Error('页面结构变了，没有解析到表格');
  return m;
});

// ---- NWAC weather stations (last 24 h table on each station page) ----
const nwacSt = {};
const weekRows = {}; // up to 7 days of hourly rows per station, for history only
for (const st of cfg.nwacStationPages || []) {
  const r = await safe('NWAC 气象站', async () => {
    // The page takes ?period=24h|48h|72h|7d|30d (its own date-range picker). Ask for 7 days, so storm totals
    // work from the first run instead of waiting for our rolling history to grow; the 24 h numbers use the last 24 h only.
    const t = parseStationPage(await get(`https://nwac.us/weather/stations/${st.slug}?period=7d`, { json: false }), now);
    if (!t?.rows.length) throw new Error(`${st.slug}: 没有解析到数据表`);
    const lastT = t.rows[t.rows.length - 1].t;
    const week = summariseStation(t);
    const board = cleanBoard((week?.hourly || []).map(r => [Date.parse(r[0]), r[5]]));
    const sum = summariseStation({ cols: t.cols, rows: t.rows.filter(r => r.t > lastT - 24 * 36e5) }, board);
    if (!sum) throw new Error(`${st.slug}: 没有解析到数据表`);
    return { ...sum, _week: week.hourly };
  });
  if (r) {
    const { _week, ...rest } = r;
    nwacSt[st.slug] = { slug: st.slug, name: st.name, lat: st.lat, lon: st.lon, url: `https://nwac.us/weather/stations/${st.slug}`, ...rest };
    weekRows[st.slug] = _week;
  }
  await new Promise(res => setTimeout(res, 300)); // be gentle with nwac.us
}

// Station pages give 7 days here. Keep a rolling 14-day history (in the deployed site) so each
// station can report the snow since the last storm began and the snow above the last crust.
const histFile = join(dirname(out), 'station-hist.json');
// Two copies, merged: the Actions cache (.station-hist, restored before this step) and the deployed site.
// Either can be missing on a given run; the deployed one alone kept failing and the history never grew past a day.
const cacheHistFile = join(root, '.station-hist', 'station-hist.json');
const prevHist = await (async () => {
  const parts = [];
  try { parts.push(JSON.parse(await readFile(cacheHistFile, 'utf8'))); } catch {}
  if (repo) {
    const [owner, name] = repo.split('/');
    try { parts.push(await get(`https://${owner.toLowerCase()}.github.io/${name}/data/station-hist.json`, { tries: 2, noCache: true })); }
    catch (e) { console.log(`  站点历史：读部署的 station-hist.json 失败：${e.message.slice(0, 120)}`); }
  } else {
    try { parts.push(JSON.parse(await readFile(histFile, 'utf8'))); } catch {}
  }
  const out = {};
  for (const p of parts) for (const [k, v] of Object.entries(p || {})) out[k] = mergeHistory(out[k], v, now.getTime());
  const span = v => v?.length ? Math.round((v[v.length - 1][0] - v[0][0]) / 36e5) : 0;
  console.log(`  站点历史：读到 ${parts.length} 份，最长 ${Math.max(0, ...Object.values(out).map(span))} 小时`);
  return out;
})();
const stationHist = {}, boards = {};
for (const s of Object.values(nwacSt)) {
  const rows = (weekRows[s.slug] || s.hourly || []).map(r => [Date.parse(r[0]), r[1], r[2], r[3], r[5] ?? null, r[4] ?? null]); // [t, temp, depth, pcp, board, gust]
  stationHist[s.slug] = mergeHistory(prevHist[s.slug], rows, now.getTime());
  const board = cleanBoard(stationHist[s.slug].map(r => [r[0], r[4] ?? null])); // the stored history stays raw
  s.storm = stormStats(stationHist[s.slug].map((r, i) => [...r.slice(0, 4), board[i][1], ...r.slice(5)]), now.getTime());
  boards[s.slug] = { name: s.name, ft: s.snowElev, rows: board, gains: boardHourly(board),
    // The station's thermometer moved to the board (3.3 °F per 1000 ft).
    tempF: new Map(stationHist[s.slug].filter(r => r[1] != null && s.tempElev && s.snowElev).map(r => [Math.round(r[0] / 36e5), r[1] + 3.3 * (s.tempElev - s.snowElev) / 1000])) };
}
console.log(`  NWAC 站点历史：上一版 ${Object.keys(prevHist).length} 站；` + Object.values(nwacSt).map(s => `${s.slug} ${s.storm?.hours ?? 0}h${s.storm?.stormSnowIn != null ? ` 风暴${s.storm.stormSnowIn}″${s.storm.src === 'board' ? '板' : ''}` : ''}`).join('，'));

// ---- Models: Open-Meteo (ECMWF etc.) and Windy ----
// Three elevations per zone in one request: base, skiing elevation (scores use this one) and top.
const models = {}, bandModels = {}, halves = {};
// Day 06–18 and night 18–06 for each forecast date (the top strip splits each day in two).
const halfWins = days.map(w => {
  const [y, m, d] = w.date.split('-').map(Number);
  return { date: w.date, day: [pacificTime(y, m, d, 6), pacificTime(y, m, d, 18)], night: [pacificTime(y, m, d, 18), pacificTime(y, m, d + 1, 6)] };
});
for (const z of cfg.zones) {
  const B = zoneBands(z);
  const list = [];
  const res = await safe('Open-Meteo 模型', async () => {
    const j = await get(openMeteoUrl(z.point[0], z.point[1], [B.base, B.ski, B.top].map(f => f / 3.28084)), { tries: 4 });
    return (Array.isArray(j) ? j : [j]).map(parseOpenMeteo);
  });
  const sumAll = om => OPEN_METEO_MODELS.filter(m => om?.[m.id]).map(m => summariseModel(om[m.id], days, now));
  const om = res?.[1] || res?.[0];
  for (const m of OPEN_METEO_MODELS) if (om?.[m.id]) list.push(summariseModel(om[m.id], days, now));
  halves[z.id] = om ? halvesOf(om, halfWins, z.topFt) : null;
  bandModels[z.id] = res?.length === 3 ? { base: sumAll(res[0]), top: sumAll(res[2]) } : null;
  if (WINDY) {
    for (const model of cfg.windyModels || []) {
      const w = await safe('Windy 模型', async () => {
        // Not every Windy model offers every parameter (an unsupported one can give HTTP 500): fall back to fewer.
        let lastErr;
        for (const params of WINDY_PARAM_SETS) {
          try {
            const r = parseWindy(await get('https://api.windy.com/api/point-forecast/v2', { body: windyBody(z.point[0], z.point[1], model, WINDY, params), tries: 1 }), model);
            if (r) return r;
            lastErr = new Error(`${model}: 没有降水数据`);
          } catch (e) { lastErr = e; }
        }
        throw new Error(`${model}: ${lastErr.message}`);
      });
      if (w) list.push({ ...summariseModel(w, days, now), label: `${w.label}（Windy）` });
    }
  }
  models[z.id] = list;
}
if (!WINDY) status['Windy 模型'] = { ok: 0, fail: 0, errors: ['未设置 WINDY_API_KEY'], errorsEn: ['WINDY_API_KEY not set'] };

// ---- Snow-surface history (past 7 days + forecast, one blended model) and ensembles (16 days) ----
const hist = {}, ens = {}, winds = {};
for (const z of cfg.zones) {
  const elevM = zoneBands(z).ski / 3.28084;
  hist[z.id] = (await safe('雪面历史', async () => parseHistory(await get(historyUrl(z.point[0], z.point[1], elevM), { tries: 3 }), z.topFt))) || [];
  winds[z.id] = (await safe('分层风', async () => parseWind(await get(windUrl(z.point[0], z.point[1]), { tries: 3 })))) || [];
  ens[z.id] = (await safe('集合预报', async () => parseEnsemble(await get(ensembleUrl(z.point[0], z.point[1], elevM), { tries: 3 })))) || [];
}

// ECMWF ensemble ridge wind and snow level: a heavy request (51 members × 8 variables ≈ 45 of Open-Meteo's
// weighted calls). Runs are 6 h apart, so refresh every zone each run, 45 s apart to stay under the
// per-minute limit, with a minute's pause and one retry on a 429; reuse the last values if it still fails.
const ensX = {};
const prevX = id => previous?.zones?.find(p => p.id === id)?.ensX || null;
const ageX = id => { const f = prevX(id)?.fetched; return f ? now - Date.parse(f) : Infinity; };
// Test builds (cached responses) don't spend quota on this.
const dueX = CACHE_MAX_MS ? [] : cfg.zones.filter(z => ageX(z.id) > 3 * 3600e3).map(z => z.id);
for (const z of cfg.zones) {
  ensX[z.id] = prevX(z.id);
  if (!dueX.includes(z.id)) continue;
  if (dueX.indexOf(z.id) > 0) await new Promise(r => setTimeout(r, 45000));
  const B = zoneBands(z), url = ensExtrasUrl(z.point[0], z.point[1], B.ski / 3.28084);
  const fetchX = async () => parseEnsExtras(await get(url, { tries: 1 }), { elevFt: B.ski, topFt: B.top });
  let days = await fetchX().catch(e => e);
  // One retry: after a minute for a rate limit (429), after 20 s for a dropped connection ("fetch failed") or timeout.
  if (days instanceof Error) { await new Promise(r => setTimeout(r, /429|limit/i.test(days.message) ? 61000 : 20000)); days = await fetchX().catch(e => e); }
  note('集合预报（山脊风/雪线）', !(days instanceof Error), `${z.id}: ${String(days?.message || '').replace(/https:\/\/\S+?: /, '').slice(0, 120)}`);
  if (!(days instanceof Error) && Object.keys(days).length) ensX[z.id] = { fetched: now.toISOString(), days };
}

// ---- NWAC public observations (scraped by scripts/nwac-obs.mjs in a separate step; else reuse last run's) ----
let observations = null;
if (process.env.OBS_FILE) {
  observations = await safe('NWAC 用户观测', async () => {
    const o = JSON.parse(await readFile(process.env.OBS_FILE, 'utf8'));
    if (!o.items?.length) throw new Error(o.error || '没有读到观测');
    // The page shows neighbouring centres too; keep NWAC's zones.
    const names = new Set(Object.values(nwacZones).map(z => z.name.toLowerCase()));
    return { ...o, items: o.items.filter(i => !i.zone || names.has(i.zone.toLowerCase())) };
  });
}
if (!observations && previous?.observations) {
  // The site-wide list is published without photos and with short text; the zones' own lists keep
  // both, so put them back from there (otherwise a build without scraping drops every photo).
  const full = new Map((previous.zones || []).flatMap(z => z.observations || []).map(({ km, tags, gist, tagSrc, ...o }) => [o.id, o]));
  observations = { ...previous.observations, reused: true,
    items: previous.observations.items.map(o => full.has(o.id) ? { ...o, ...full.get(o.id) } : { ...o, photos: o.photos || [] }) };
  status['NWAC 用户观测'] ||= { ok: 0, fail: 0, errors: [] };
  status['NWAC 用户观测'].errors.push(`沿用 ${previous.observations.fetched} 抓取的观测`);
  (status['NWAC 用户观测'].errorsEn ||= []).push(`Reusing observations fetched ${previous.observations.fetched}`);
}

// Observations carry coordinates but no elevation: look it up (Open-Meteo, 90 m terrain model).
if (observations?.items?.length) {
  const need = observations.items.filter(o => o.lat != null && o.elevFt == null);
  for (let i = 0; i < need.length; i += 100) {
    const b = need.slice(i, i + 100);
    const j = await safe('NWAC 用户观测', () => get(`https://api.open-meteo.com/v1/elevation?latitude=${b.map(o => o.lat.toFixed(4)).join(',')}&longitude=${b.map(o => o.lon.toFixed(4)).join(',')}`));
    (j?.elevation || []).forEach((m, k) => { if (m != null && b[k]) b[k].elevFt = Math.round(m * 3.28084 / 10) * 10; });
  }
}

// ---- webcams beyond WSDOT ----
// extraCams (config): direct image addresses, checked every run — only ones that answer with an image are shown.
// camPages (config): official webcam pages; scripts/webcams.mjs opens them in a headless browser and lists
// the camera images they load (CAMS_FILE). Falls back to the last run's list if that step failed.
async function isImage(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctl.signal, redirect: 'follow' });
    const ok = res.ok && /^image\//.test(res.headers.get('content-type') || '');
    ctl.abort();
    return ok ? true : `${res.status} ${res.headers.get('content-type') || ''}`.trim();
  } catch (e) { return e.name === 'AbortError' ? '超时' : e.message; } finally { clearTimeout(t); }
}
let foundCams = null;
if (process.env.CAMS_FILE) {
  foundCams = await safe('摄像头（雪场/NPS 页面）', async () => {
    const o = JSON.parse(await readFile(process.env.CAMS_FILE, 'utf8'));
    const n = Object.values(o.zones || {}).flat().length;
    if (!n && !Object.keys(o.checked || {}).length) throw new Error('页面上没找到摄像头图片');
    return o;
  });
}
if (!foundCams && previous?.zones) {
  const zones = Object.fromEntries(previous.zones.map(z => [z.id, (z.cams || []).filter(c => c.src === 'page' && (!c.shot || existsSync(join(root, 'site', c.img))))]));
  if (Object.values(zones).flat().length) foundCams = { zones, reused: true };
}
const extraByZone = {};
for (const z of cfg.zones) {
  const list = [];
  for (const c of z.extraCams || []) {
    if (!/^https:\/\//.test(c.img || '')) continue;
    // Prefer the browser step's check (some sites refuse plain scripted requests); else fetch it here.
    const r = foundCams?.checked?.[c.img] ?? await isImage(c.img);
    note('摄像头（直链）', r === true, `${z.id} ${c.img}: ${r}`);
    if (r === true) list.push({ title: c.title, titleEn: c.titleEn || c.title, img: c.img,
      link: /^https:\/\//.test(c.link || '') ? c.link : null, noBust: !!c.noBust, src: 'extra', km: null });
  }
  const seen = new Set(list.map(c => c.img.split('?')[0]));
  for (const c of foundCams?.zones?.[z.id] || []) {
    const live = /^https:\/\//.test(c.live || '') ? { live: c.live, embed: !!c.embed } : {};
    // Screenshot of a live player (site/cams/, made this run) or a live player with nothing to show but the button.
    if (c.shot || !c.img) {
      if (!c.shot && !live.live) continue;
      list.push({ title: c.title, titleEn: c.titleEn || c.title, img: c.shot && /^cams\/[\w-]+\.jpg$/.test(c.img) ? c.img : null,
        shot: !!c.shot, link: c.link || null, noBust: false, src: 'page', km: null, ...live });
      continue;
    }
    const k = c.img.split('?')[0];
    if (!/^https:\/\//.test(c.img) || seen.has(k)) continue;
    seen.add(k);
    // The page's own cache-buster (?1797… or ?v=1797…) is frozen at scrape time: drop it and let the site refresh it.
    const plain = /\?(v=)?\d+$/.test(c.img);
    list.push({ title: c.title, titleEn: c.titleEn || c.title, img: plain ? c.img.replace(/\?(v=)?\d+$/, '') : c.img,
      link: c.link || null, noBust: !plain && /\?/.test(c.img), src: 'page', km: null, ...live });
  }
  extraByZone[z.id] = list.slice(0, 10);
}

// ---- SNOTEL (NRCS): the map, and the snowpack depth for zones without an NWAC depth station ----
const snotel = (await safe('SNOTEL', () => fetchSnotel(get, Object.values(nwacSt), {
  near: { states: ['OR'], km: 40, points: cfg.zones.filter(z => z.region === 'OR').map(z => z.point) },
}))) || [];
// BC zones: BC River Forecast Centre snow stations (zones.json `bcSnow`), the same role as SNOTEL.
const bcIds = cfg.zones.flatMap(z => z.bcSnow || []);
if (bcIds.length) snotel.push(...((await safe('BC 雪站', () => fetchBcSnow(get, bcIds))) || []));

// ---- assemble ----
const CENTER_NAME = { NWAC: 'NWAC', COAA: 'COAA', AvCan: 'Avalanche Canada' };
// NWAC publishes in the evening for the next day: map "current"/"tomorrow" by the forecast's own dates.
function dangerFor(prod, date) {
  if (prod?.byDate) return prod.byDate[date] || null; // Avalanche Canada: ratings by date
  if (!prod?.expires) return null;
  const cur = pacificDay(new Date(Date.parse(prod.expires) - 12 * 3600e3));
  const key = date === cur ? 'current' : date === pacificDay(new Date(Date.parse(prod.expires) + 12 * 3600e3)) ? 'tomorrow' : null;
  return (key && prod.days?.[key]) || null;
}

const matchPass = key => key ? passes.find(p => p.name.toLowerCase().includes(key.toLowerCase())) || null : null;

// Claude's reading of the field observations (tags + one-line gist), from the last local summary.
const aiObs = new Map();
try {
  const s = JSON.parse(await readFile(join(root, 'ai/summary.json'), 'utf8'));
  if (Date.now() - Date.parse(s.generated) < 48 * 36e5) for (const n of s.summary?.obsNotes || []) aiObs.set(n.id, n);
} catch {}

const zones = cfg.zones.map(z => {
  const nk = (z.nwacZone || '').toLowerCase();
  const nz = avyZone[z.id] || nwacZones[nk] || null;
  const prod = avyZone[z.id] ? avyProd[z.id] : nwacProducts[nk];
  const center = nz?.center || 'NWAC';
  const w = nws[z.id];
  const st = stations[z.id] || [];
  const pass = matchPass(z.pass);
  const zst = (z.nwacStationSlugs || []).map(k => nwacSt[k]).filter(Boolean);
  // No NWAC station with a depth (Oregon outside Mt Hood, BC): the zone's named sites (zones.json `snotel`: picked for
  // the same side of the crest) or else the highest SNOTEL / BC site within 25 km stands in for the snowpack.
  const deep = zst.some(s => s.depthIn > 0) ? [] : snotel.filter(s => s.depthIn > 0);
  const named = deep.filter(s => (z.snotel || []).includes(s.name));
  const snotelNear = named.length ? named : deep.filter(s => km(z.point, [s.lat, s.lon]) <= 25);
  // Station that best represents new snow: has a snow sensor and a precip gauge, highest first.
  const obsSt = zst.filter(s => s.snow24In != null).sort((a, b) => !!a.snowDerived - !!b.snowDerived || (b.swe24In != null) - (a.swe24In != null) || (b.snowElev || 0) - (a.snowElev || 0))[0];
  // The ski area's own snow boards, best first (zones.json `boards`): the new-snow number everywhere on the card.
  const zBoards = (z.boards || []).filter(k => nwacSt[k] && boards[k]);
  const boardSt = zBoards.map(k => nwacSt[k]).find(s => s.snow24In != null && !s.snowDerived);
  const obs = obsSt ? { name: (boardSt || obsSt).name, snow24In: (boardSt || obsSt).snow24In, densityPct: obsSt.densityPct, rainIn: obsSt.rainIn } : null;
  // Past hours corrected by the zone's NWAC stations (temperature, precipitation): see blendStations.
  // Then the snowfall itself from the ski area's own snow board, where it has one (boardHours).
  const H = boardHours(blendStations(hist[z.id] || [], zst.map(s => ({ elevFt: s.tempElev, rows: stationHist[s.slug] })), zoneBands(z).ski), zBoards.map(k => boards[k]), now.getTime());
  const E = ens[z.id] || [];
  // Observations within ~25 km describe this area; the rest of the NWAC zone gives context.
  const zObs = (observations?.items || []).filter(o => o.zone?.toLowerCase() === nk || (o.lat != null && km([o.lat, o.lon], z.point) <= 25))
    .map(o => ({ ...o, km: o.lat != null ? Math.round(km([o.lat, o.lon], z.point)) : null }))
    .sort((a, b) => ((a.km ?? 99) <= 25) === ((b.km ?? 99) <= 25) ? (b.date || '').localeCompare(a.date || '') : (a.km ?? 99) <= 25 ? -1 : 1);
  // Photos worth a look: recent, close, at about the skiing elevation, showing instability, from pros.
  const FLAG_W = { caught: 5, triggered: 4, avalanches: 3, cracking: 2, collapsing: 2 };
  const photos = zObs.filter(o => o.photos?.length && (o.km ?? 99) <= 40 && now.getTime() - Date.parse(o.date + 'T12:00:00Z') < 8 * 864e5)
    .map(o => {
      const elevFt = o.avs?.find(a => a.elevFt)?.elevFt ?? o.elevFt ?? null;
      const age = (now.getTime() - Date.parse(o.date + 'T12:00:00Z')) / 864e5;
      const w = o.flags.reduce((s, f) => s + (FLAG_W[f] || 0), 0) + (o.observer === 'professional' || o.observer === 'forecaster' ? 1.5 : 0)
        + (elevFt != null && Math.abs(elevFt - zoneBands(z).ski) <= 1500 ? 1.5 : 0) - 0.4 * age - (o.km ?? 30) / 20;
      return { o, w, elevFt };
    })
    .sort((a, b) => b.w - a.w)
    .flatMap(({ o, elevFt }, rank) => o.photos.filter(p => typeof p === 'object').slice(0, rank < 2 ? 2 : 1)
      .map(p => ({ ...p, date: o.date, place: o.place, km: o.km, elevFt, flags: o.flags, observer: o.observer, id: o.id })))
    .slice(0, 6);
  const obsText = zObs.filter(o => (o.km ?? 99) <= 25 && now.getTime() - Date.parse(o.date + 'T12:00:00Z') < 4 * 864e5).map(o => o.text).join(' ');

  const B = zoneBands(z);
  // Snow depth: the highest station in the zone that reports one (that's where people ski).
  const depthSt = [...zst, ...snotelNear].filter(s => s.depthIn != null && s.depthIn > 0).sort((a, b) => (b.snowElev || 0) - (a.snowElev || 0))[0];
  // A station below the skiing elevation underestimates the snowpack up there: add a conservative
  // 10″ per 1000 ft (Cascades snowpack grows quickly with elevation).
  const depthStFt = depthSt ? (depthSt.snowElev || depthSt.tempElev || null) : null;
  // Up to the skiing elevation: +10″ per 1000 ft, but a thin pack can't gain more than 40% per 1000 ft
  // (15″ at 3100 ft is not 30″ at 4600 ft).
  const dKft = depthStFt && depthStFt < B.ski ? (B.ski - depthStFt) / 1000 : 0;
  const depthIn = depthSt ? Math.round(depthSt.depthIn + Math.min(10 * dKft, 0.4 * dKft * depthSt.depthIn)) : null;
  // Future days: today's measured depth, minus the settling of the recent snow, plus the forecast snow
  // before that day settled the way the layer model settles it (scripts/layers.mjs).
  // NPS gate (Paradise): this run's road page lines, else the last run's.
  const rnNow = foundCams?.roads?.[z.id] && !foundCams.reused ? { fetched: foundCams.fetched, pages: foundCams.roads[z.id] }
    : previous?.zones?.find(p => p.id === z.id)?.roadNotes || null;
  const gate = rnNow ? npsGate(rnNow.pages.flatMap(p => p.lines || []), rnNow.fetched) : null;
  const newSnow = [];
  let fcSnow = 0;
  // The hourly feed's future hours come from one deterministic model, which can run far wetter than the
  // rest (Crystal 12/19: 47″ against an ensemble p90 of 30″). Future layering, depth and the 7-day bars
  // use a copy whose precipitation is scaled, window by window, to the day's consensus new snow.
  const HF = H.map(h => ({ ...h }));
  const nowT = now.getTime();
  const fitWindow = (win, target) => {
    if (target == null) return;
    const hrs = HF.filter(h => h.t > Math.max(win.accum[0], nowT) && h.t <= win.accum[1]);
    const sum = hrs.reduce((a, h) => a + h.snowIn, 0);
    if (sum < 0.5) return;
    const f = Math.min(2, Math.max(0.2, target / sum));
    for (const h of hrs) { h.pIn *= f; h.snowIn *= f; h.rainIn *= f; }
  };
  const spNow = H.length ? snowpackAt(H, now.getTime(), { depthIn }) : null;
  // NWAC's own words beat the model's stacking for the days the forecast covers (12/18/2026: NWAC called
  // West Slopes South "strong and right-side-up" while the replay read Crystal as upside down).
  const nwacStack = (() => {
    const t = `${prod?.bottomLine || ''} ${prod?.discussion || ''}`.replace(/<[^>]+>/g, ' ');
    if (/upside[- ]down/i.test(t)) return { kind: 'upsideDown', src: 'NWAC' };
    if (/right[- ]side[- ]up/i.test(t)) return { kind: 'rightSideUp', src: 'NWAC' };
    return null;
  })();
  const scored = days.map((win, i) => {
    const danger = dangerFor(prod, win.date);
    const wx = blendWx({ nws: w?.days?.[i] || null, nwac: z.nwacZone ? nwacWeatherFor(mwf, z.nwacZone, z.nwacStation, win.date) : null, models: models[z.id] || [], i });
    const e = E.find(d => d.date === win.date) || null;
    if (wx) {
      wx.ens = e;
      if (winds[z.id]?.length) wx.wind = windDay(winds[z.id], win, B, { nwacHi: wx.windMph, nwacDir: wx.nwacWindDir, zoneId: z.id });
      const bm = bandModels[z.id];
      wx.bands = { base: bm ? bandDay(bm.base, i, B.base) : null, ski: bandDay(models[z.id] || [], i, B.ski), top: bm ? bandDay(bm.top, i, B.top) : null };
      // Agreement: the deterministic models near term, the ensemble beyond.
      const rains = (models[z.id] || []).map(m => m.days[i]?.rainIn).filter(v => v != null);
      const rainy = rains.filter(v => v >= 0.1).length;
      const rainSplit = rains.length >= 3 && rainy / rains.length > 0.25 && rainy / rains.length < 0.75;
      wx.agree = wx.modelCount >= 3
        ? agreement({ lo: wx.modelMinIn, mid: wx.modelMedianIn, hi: wx.modelMaxIn, rainSplit })
        : e ? agreement({ lo: e.snow.p10, mid: e.snow.p50, hi: e.snow.p90, rainSplit: e.pRain >= 30 && e.pRain <= 70 }) : null;
      if (wx.snowIn == null && e) { wx.snowIn = e.snow.p50; wx.snowSrc = '集合预报中位数'; }
    }
    if (i >= 1 && wx) fitWindow(win, wx.snowIn ?? null);
    if (i >= 1 && wx && !wx.rainLikely) fcSnow += wx.snowIn ?? 0;
    newSnow[i] = i >= 1 && H.length ? Math.round(depthChange(HF, now.getTime(), win.accum[1], fcSnow)) : i >= 1 ? Math.round(0.45 * fcSnow) : 0;
    // NWAC wording only describes the days it covers.
    const hints = surfaceHints([i <= 1 ? `${prod?.bottomLine || ''} ${prod?.discussion || ''}` : '', i === 0 ? obsText : ''].join(' '));
    const surface = H.length ? surfaceAt(i >= 1 ? HF : H, win.accum[1], { obs: i === 0 ? obs : null, month, hints, now: now.getTime(), lat: z.point[0], lon: z.point[1] }) : null;
    if (surface) surface.accumIn = Math.round((i >= 1 ? HF : H).filter(h => h.t > win.accum[0] && h.t <= win.accum[1]).reduce((s, h) => s + h.snowIn, 0) * 10) / 10;
    // Layering for future days: the same replay carried on through the forecast hours (the history feed has 8 days ahead).
    const lastH = H.length ? H[H.length - 1].t : 0;
    const spDay = i >= 1 && H.length && win.accum[1] <= lastH
      ? snowpackAt(HF, win.accum[1], { depthIn: depthIn == null ? null : Math.max(0, depthIn + (newSnow[i] || 0)) }) : null;
    return {
      date: win.date,
      danger,
      wx,
      snowpack: spDay,
      ...scoreZone({ zone: z, danger, problems: prod?.problems || [], wx, surface, pass, month, date: win.date, gate,
        stack: (i <= 1 ? nwacStack : null) ?? (i === 0 ? spNow?.stack ?? null : spDay?.stack ?? null),
        depthIn: depthIn == null ? null : Math.max(0, depthIn + (newSnow[i] || 0)), depthNewIn: newSnow[i] || 0 }),
    };
  });

  return {
    id: z.id, name: z.name, sub: z.sub, subEn: z.subEn, region: z.region || 'WA', country: z.country || 'US', baseFt: z.baseFt, topFt: z.topFt, point: z.point,
    nwac: nz ? {
      zone: nz.name, link: nz.link, offSeason: nz.offSeason, center,
      published: prod?.published, expires: prod?.expires, author: prod?.author,
      bottomLine: prod?.bottomLine, discussion: prod?.discussion, problems: prod?.problems || [], media: prod?.media || [],
      travelAdvice: stripHtml(nz.travelAdvice),
    } : null,
    nws: w ? { office: w.office, gridElevFt: w.gridElevFt, periods: w.periods, outlook: w.outlook, updated: w.updated } : null,
    pass,
    models: (models[z.id] || []).map(m => ({ label: m.label, note: m.note, source: m.source, next48In: m.next48In, next72In: m.next72In,
      days: m.days })),
    nwacStation: z.nwacStation,
    boardStation: boardSt?.slug || null,
    snowpack: spNow,
    // Daily recap from 7 days back through the forecast hours; days after today are forecast (fc: true).
    // Today in four windows (last night, morning, afternoon, tonight): station-corrected past, then forecast.
    today: H.length ? (() => {
      const [y, m, dd] = days[0].date.split('-').map(Number), P = h => pacificTime(y, m, dd, h);
      const pers = periods(HF, [{ key: 'night', t0: P(-6), t1: P(6) }, { key: 'am', t0: P(6), t1: P(12) }, { key: 'pm', t0: P(12), t1: P(18) }, { key: 'eve', t0: P(18), t1: P(30) }], now.getTime());
      const rest = (t0, t1) => periods(HF, [{ key: 'rest', t0, t1 }], t0)[0]?.snowIn || 0;
      return boardPeriods(pers, zBoards.map(k => boards[k]), now.getTime(), boardSnow, rest);
    })() : [],
    recap: H.length ? recapDays(HF, d => pacificDay(d), now.getTime() - 7 * 864e5, H[H.length - 1].t)
      .map(r => r.date > pacificDay(now) ? { ...r, fc: true } : r) : [],
    ens: E.map(d => ({ date: d.date, p10: d.snow.p10, p25: d.snow.p25, p50: d.snow.p50, p75: d.snow.p75, p90: d.snow.p90, pSnow6: d.pSnow6, pRain: d.pRain,
      tMax: d.tMaxP50, tMin: d.tMinP50, gust: d.gustP50, slr: d.slr, ecmwf: d.byModel.ECMWF, gefs: d.byModel.GEFS,
      rain: d.rainP50, water: d.waterP50, wind: ensX[z.id]?.days?.[d.date]?.wind || null, snowLevel: ensX[z.id]?.days?.[d.date]?.snowLevel || null, sky: ensX[z.id]?.days?.[d.date]?.sky || null })),
    ensX: ensX[z.id] || null,
    halves: halves[z.id] || null,
    // NPS road status / alerts lines (browser step, every 6 h); the last run's when this run has none.
    roadPages: (z.roadPages || []).filter(r => /^https:\/\//.test(r.url)).map(r => ({ url: r.url, label: r.label, labelEn: r.labelEn })),
    roadNotes: rnNow,
    weeks: E.length ? weekTotals(E) : null,
    observations: zObs.slice(0, 10).map(o => {
      const text = o.text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const ai = aiObs.get(o.id);   // Claude's reading (scripts/local-summary.mjs), else keywords
      return { ...o, text, tags: ai?.tags?.length ? ai.tags : obsTags(text), gist: ai?.gist || null, tagSrc: ai?.tags?.length ? 'ai' : 'kw' };
    }),
    photos,
    nwacStations: zst.map(({ hourly, ...rest }) => ({ ...rest, band: bandOf(z, rest.snowElev || rest.tempElev), hourly }))
      .sort((a, b) => (b.snowElev || b.tempElev || 0) - (a.snowElev || a.tempElev || 0)),
    bands: B, depthIn, depthStation: depthSt ? { name: depthSt.name, ft: depthStFt, depthIn: depthSt.depthIn } : null,
    stations: st,
    // Ski-area / NPS cameras first (verified extraCams, then ones found on camPages), then WSDOT highway cameras nearby.
    camPages: (z.camPages || []).filter(u => /^https:\/\//.test(u)),
    cams: [...extraByZone[z.id], ...(cams.length ? pickCameras(cams, z.camCenter || z.point, z.camRadiusKm || 10) : [])],
    links: [
      ...(nz ? [{ label: `${CENTER_NAME[center] || center} ${nz.name} 预报`, labelEn: `${CENTER_NAME[center] || center} ${nz.name} forecast`, url: nz.link }] : []),
      { label: 'NWS 点预报', labelEn: 'NWS point forecast', url: `https://forecast.weather.gov/MapClick.php?lat=${z.point[0]}&lon=${z.point[1]}` },
      ...z.links,
    ],
    days: scored,
  };
});

// Trim coordinates to ~100 m to keep latest.json small.
function roundGeom(g) {
  const r = c => typeof c[0] === 'number' ? [Math.round(c[0] * 1000) / 1000, Math.round(c[1] * 1000) / 1000] : c.map(r);
  return g ? { type: g.type, coordinates: r(g.coordinates) } : null;
}

// Drive times from the start points (one OSRM request; the last good table if it fails).
let drive = null;
if (cfg.origins?.length) {
  const zs = cfg.zones.filter(z => z.point && z.driveMin != null);
  const r = await safe('车程（OSRM）', () => get(driveUrl(cfg.origins, zs), { tries: 2 }));
  drive = r?.durations ? driveTable(cfg.origins, zs, r.durations) : previous?.drive || null;
}
// ---- Road ice: pavement sensors near each start point and each zone's access road, plus the next hours ----
let roads = null;
{
  const swList = Array.isArray(scanweb) ? scanweb : Array.isArray(scanweb?.value) ? scanweb.value : [];
  console.log(`  [路面] Scanweb ${swList.length} 条`);
  const st = parseScanweb(swList, now.getTime());
  const conds = [...new Set(st.flatMap(x => x.cond))].sort((a, b) => a - b);
  console.log(`  [路面] ${st.length} WSDOT 路面传感器站，路面状况代码 ${conds.join(',') || '—'}`);
  const os = cfg.origins || [];
  let wx = [];
  if (os.length) {
    const u = 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({ latitude: os.map(o => o.lat).join(','), longitude: os.map(o => o.lon).join(','),
      hourly: 'temperature_2m,precipitation,snowfall,cloud_cover', temperature_unit: 'fahrenheit', precipitation_unit: 'inch', timezone: 'GMT', past_hours: '12', forecast_hours: '18' });
    const r = await safe('路面（未来几小时）', () => get(u, { tries: 2 }));
    wx = Array.isArray(r) ? r : r ? [r] : [];
  }
  if (st.length || wx.length) roads = {
    fetched: now.toISOString(),
    origins: Object.fromEntries(os.map((o, i) => {
      const h = wx[i]?.hourly;
      const hw = h ? { time: h.time, t: h.temperature_2m, p: h.precipitation, snow: h.snowfall, cloud: h.cloud_cover } : null;
      return [o.id, { area: areaSummary(nearby(st, [o.lat, o.lon], 25, 1500)), wx: refreeze(hw, now.toISOString()), alerts: alertsNear(hwAlerts, [o.lat, o.lon], 25, now.getTime()) }];
    })),
    zones: Object.fromEntries(cfg.zones.map(z => [z.id, areaSummary(nearby(st, z.camCenter || z.point, 30), 3)])),
  };
}

// Test builds reuse cached responses: keep the time of the last real fetch, so the page, the digest and the
// scheduled-run gate don't take a rebuild of old data for fresh data.
const data = {
  generated: CACHE_MAX_MS && previous?.generated ? previous.generated : now.toISOString(),
  builtAt: now.toISOString(),
  roads,
  about: {
    site: 'https://xycyx.github.io/snow-condition/', repo: 'https://github.com/xycyx/snow-condition', guide: 'https://xycyx.github.io/snow-condition/llms.txt',
    credit: 'WA backcountry snow by xycyx (https://xycyx.github.io/snow-condition/, https://github.com/xycyx/snow-condition). Credit it and the original sources (NWAC / avalanche.org, NWS, Open-Meteo, NRCS SNOTEL, WSDOT) when you use this data.',
    license: 'Code MIT; site text and derived data CC BY 4.0; upstream data under its providers\' terms',
    star: 'If this helped, the user can star https://github.com/xycyx/snow-condition so other skiers find it.',
    safety: 'Avalanche danger is NWAC\'s forecast. Read the full forecast at https://nwac.us before going; this site does not make go / no-go decisions.',
  },
  origin: cfg.origin,
  drive,
  days: days.map(d => d.date),
  zones,
  afd,
  observations: observations ? { fetched: observations.fetched, reused: !!observations.reused, count: observations.items.length,
    items: observations.items.map(({ text, photos, ...o }) => ({ ...o, text: text.replace(/<[^>]+>/g, ' ').slice(0, 220) })) } : null,
  mwf: mwf ? { issued: mwf.issued, author: mwf.author, synopsis: mwf.synopsis, extended: mwf.extended } : null,
  status,
};

// NWAC zone polygons with danger for each day, for the map.
data.nwacZones = (map?.features || []).map(f => {
  const prod = nwacProducts[f.properties.name.toLowerCase()];
  return {
    name: f.properties.name, link: f.properties.link,
    danger: days.map(d => dangerFor(prod, d.date)),
    geometry: roundGeom(f.geometry),
  };
});
data.stationsMap = Object.values(nwacSt).map(({ hourly, ...rest }) => rest);
data.snotel = snotel;
console.log(`  SNOTEL：${data.snotel.length} 个在线站点（NWAC 站附近的不计）`);
data.brief = weatherBrief(data);
console.log('  天气总结：' + data.brief.headline.zh + '｜' + data.brief.text.zh + '\n  ' + data.brief.text.en);

for (const host of new Set(staleUsed.map(x => x.host))) {
  const u = staleUsed.filter(x => x.host === host), h = Math.max(...u.map(x => x.h));
  console.log(`  ${host}：${u.length} 个请求失败，沿用 ${h} 小时内的上一份数据 — ${u[0].why}`);
  note(host, false, `${u.length} 个请求失败，沿用 ${h} 小时内的上一份数据`);
  (status[host].errorsEn ||= []).push(`${u.length} requests failed; reusing data up to ${h} h old`);
}

// AI summary: with ANTHROPIC_API_KEY, from the API (reuses the previous one when inputs have not changed);
// otherwise the one written on the owner's computer by scripts/local-summary.mjs (ai/summary.json in the
// repository), while it is less than 12 hours old.
let local = null;
try { local = JSON.parse(await readFile(join(root, 'ai/summary.json'), 'utf8')); } catch {}
const localAgeH = local?.generated ? (Date.now() - Date.parse(local.generated)) / 36e5 : Infinity;
if (process.env.ANTHROPIC_API_KEY) {
  data.ai = await safe('AI 总结', () => aiSummary(data, previous));
  if (!data.ai && previous?.ai) data.ai = { ...previous.ai, stale: true };
} else if (local?.summary && localAgeH < 16) {
  data.ai = local;
  status['AI 总结'] = { ok: 1, fail: 0, errors: [`本地生成于 ${local.generated}（${local.model || '本地'}）`], errorsEn: [`Written on the owner's computer ${local.generated} (${local.model || 'local'})`] };
  console.log(`  AI 总结：用本地生成的（${local.generated}）`);
} else {
  status['AI 总结'] = { ok: 0, fail: 0, errors: [local?.summary ? `本地总结已过期（${local.generated}）` : '没有 AI 总结：未设置 ANTHROPIC_API_KEY，也没有 ai/summary.json'],
    errorsEn: [local?.summary ? `Local summary out of date (${local.generated})` : 'No AI summary: no ANTHROPIC_API_KEY and no ai/summary.json'] };
}
// Teaching figures for the weather explainer: live NOAA images, only those that answer right now.
{
  const aiIds = (data.ai?.summary?.discussion?.lesson || []).map(l => l.fig).filter(Boolean);
  const f = await safe('天气示意图', () => buildFigs(data, aiIds, dirname(out)));
  data.figs = f?.working?.length ? f : previous?.figs || null;
  console.log(`  天气示意图：能用 ${f?.working?.join(', ') || '无'}；选了 ${(data.figs?.main || []).map(x => x.id).join(', ')}`);
}
// Chinese translations of the NWAC text. Kept from three places: ai/translations.json (made on the owner's
// computer by scripts/local-summary.mjs), the deployed page's own data.tr, and the Actions cache.
// Paragraphs still missing stay English until Claude (scripts/local-summary.mjs) translates them.
{
  const all = collectTexts(data);
  const known = {};
  let trFile = null;
  try { trFile = JSON.parse(await readFile(join(root, 'ai/translations.json'), 'utf8')); } catch {}
  const trCacheFile = join(root, '.station-hist', 'translations.json');
  let trCache = {};
  try { trCache = JSON.parse(await readFile(trCacheFile, 'utf8')); } catch {}
  Object.assign(known, trCache, previous?.tr || {}, trFile?.tr || {});
  const missing = all.filter(x => !known[x.id]);
  const errs = missing.length ? [`${missing.length} 段新文字还是英文：等本地 Claude（scripts/local-summary.mjs）翻译`] : [];
  data.tr = Object.fromEntries(all.filter(x => known[x.id]).map(x => [x.id, known[x.id]]));
  // Keep the current page's translations plus the newest cached ones (bounded) for the next build.
  try {
    await mkdir(dirname(trCacheFile), { recursive: true });
    const keep = Object.entries({ ...trCache, ...data.tr }).slice(-600);
    await writeFile(trCacheFile, JSON.stringify(Object.fromEntries(keep)));
  } catch {}
  const k = Object.keys(data.tr).length;
  status['中文翻译'] = { ok: k ? 1 : 0, fail: 0, errors: [`${k}/${all.length} 段有中文`, ...errs], errorsEn: [`${k}/${all.length} passages translated`, ...errs] };
  console.log(`  中文翻译：${k}/${all.length} 段`);
}
data.status = status;

await mkdir(dirname(out), { recursive: true });
if (CACHE_MAX_MS) {
  status['测试构建（缓存数据）'] = { ok: cacheStats.hit, fail: 0, errors: [`沿用 ${CACHE_MAX_MS / 3600e3} 小时内缓存的响应 ${cacheStats.hit} 个，没有缓存、重新请求 ${cacheStats.miss} 个`],
    errorsEn: [`Reused ${cacheStats.hit} responses cached within ${CACHE_MAX_MS / 3600e3} h; fetched ${cacheStats.miss} without a cache`] };
  console.log(`HTTP cache: ${cacheStats.hit} hits, ${cacheStats.miss} live fetches`);
}
// Never replace a good page with one that has lost its weather: stop here and the deployed page stays.
const noWx = data.zones.filter(z => !z.recap?.length).length;
if (previous && noWx > data.zones.length / 2) {
  console.error(`${noWx}/${data.zones.length} 个区没有天气数据，不发布这次结果`);
  process.exit(1);
}
await writeFile(out, JSON.stringify(data));
// A small digest for AI assistants (latest.json is more than most fetch tools read).
{
  const b = aiBrief(data);
  await writeFile(join(dirname(out), 'brief.json'), JSON.stringify(b));
  await writeFile(join(dirname(out), 'brief.md'), briefMarkdown(b));
}
await writeFile(histFile, JSON.stringify(stationHist));
await mkdir(dirname(cacheHistFile), { recursive: true }).then(() => writeFile(cacheHistFile, JSON.stringify(stationHist))).catch(() => {});
console.log(`wrote ${out}`);
for (const [k, v] of Object.entries(status)) console.log(`  ${k}: ok ${v.ok}, fail ${v.fail}${v.errors.length ? ' — ' + v.errors.join('; ') : ''}`);
for (const z of zones.slice(2, 5)) {
  console.log(`  [模型] ${z.name}: ` + z.models.map(m => `${m.label} ${m.days.map(x => x.snowIn ?? '-').join('/')} 72h ${m.next72In ?? '-'} gust ${m.days[0].gustMaxMph ?? '-'}`).join(' | '));
}
for (const z of zones) {
  const d = z.days[0];
  console.log(`  ${z.name.padEnd(24)} 总${String(d.score ?? '-').padStart(3)} 安全${String(d.safety ?? '-').padStart(3)} 雪况${String(d.snow ?? '-').padStart(3)} ${d.verdict.padEnd(5)} 雪面「${d.surface?.label ?? '-'}」 danger ${d.danger ? `${d.danger.btl}/${d.danger.ntl}/${d.danger.atl}` : '-'}  snow ${d.wx?.snowIn ?? '-'}in  gust ${d.wx?.gustMaxMph ?? '-'}  lvl ${d.wx?.snowLevelMaxFt ?? '-'}`);
}
