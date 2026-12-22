#!/usr/bin/env node
// North America tab: avalanche danger for every US forecast zone (avalanche.org) and Canadian region
// (Avalanche Canada), plus a 16-day ensemble outlook and a generic ski / safety index at ~40 popular
// backcountry zones (config/na-zones.json). Writes site/data/na.json.
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseNwacProduct } from './lib.mjs';
import { ensembleUrl, parseEnsemble, weekTotals, ensExtrasUrl, parseEnsExtras } from './ensemble.mjs';
import { naSafety, naSki } from './na-index.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || join(root, 'site/data/na.json');
const cfg = JSON.parse(await readFile(join(root, 'config/na-zones.json'), 'utf8'));
const UA = `snow-condition-dashboard (https://github.com/${process.env.GITHUB_REPOSITORY || 'personal-project'})`;

const status = {};
const note = (src, ok, msg) => { const s = (status[src] ||= { ok: 0, fail: 0, errors: [] }); if (ok) s.ok++; else { s.fail++; if (s.errors.length < 5) s.errors.push(msg); } };
const safe = async (src, fn) => { try { const v = await fn(); note(src, true); return v; } catch (e) { note(src, false, e.message); console.warn(`[${src}]`, e.message); return null; } };

// Same response cache as build-data.mjs (HTTP_CACHE_DIR, HTTP_CACHE_MAX_AGE_H for test builds).
const CACHE_DIR = process.env.HTTP_CACHE_DIR;
const CACHE_MAX_MS = Number(process.env.HTTP_CACHE_MAX_AGE_H || 0) * 3600e3;
// Set once Open-Meteo says the hourly or daily limit is spent: no more requests to it this run.
let omBlocked = false;
async function get(url, { tries = 3, noCache = false } = {}) {
  if (omBlocked && url.includes('open-meteo.com')) throw new Error('Open-Meteo limit reached earlier in this run');
  const f = !noCache && CACHE_DIR && join(CACHE_DIR, createHash('sha1').update(url).digest('hex') + '.json');
  if (f && CACHE_MAX_MS) {
    try { if (Date.now() - (await stat(f)).mtimeMs < CACHE_MAX_MS) return JSON.parse(await readFile(f, 'utf8')).v; } catch {}
  }
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160)}`);
      const v = await res.json();
      if (f) await mkdir(CACHE_DIR, { recursive: true }).then(() => writeFile(f, JSON.stringify({ v }))).catch(() => {});
      return v;
    } catch (e) {
      err = e.cause ? new Error(`${e.message} (${e.cause.code || e.cause.message})`) : e;
      // Open-Meteo: an hourly or daily limit won't lift during this run (the runner's IP is shared): stop.
      // The per-minute limit (ensembles weigh many calls each): wait for the next minute.
      if (/HTTP 429/.test(e.message) && /hourly|daily/i.test(e.message)) { omBlocked = true; break; }
      // A dropped connection ("fetch failed") under load: back off longer before the next try.
      await new Promise(r => setTimeout(r, /HTTP 429/.test(e.message) ? 61000 : /fetch failed/.test(e.message) ? 15000 * (i + 1) : 2000 * (i + 1)));
    }
  }
  throw new Error(`${url.slice(0, 120)}: ${err.message}`);
}

// ---- geometry ----
const inRing = ([x, y], r) => {
  let c = false;
  for (let i = 0, k = r.length - 1; i < r.length; k = i++) {
    const [xi, yi] = r[i], [xk, yk] = r[k];
    if ((yi > y) !== (yk > y) && x < (xk - xi) * (y - yi) / (yk - yi) + xi) c = !c;
  }
  return c;
};
const polys = g => !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
const inGeom = (pt, g) => polys(g).some(p => inRing(pt, p[0]) && !p.slice(1).some(h => inRing(pt, h)));
// Round to ~1 km and drop repeated points: enough for a continent-scale map.
function shrink(g, d = 2) {
  const k = 10 ** d;
  const ring = r => { const o = []; for (const [x, y] of r) { const p = [Math.round(x * k) / k, Math.round(y * k) / k]; const q = o[o.length - 1]; if (!q || q[0] !== p[0] || q[1] !== p[1]) o.push(p); } return o; };
  const ps = polys(g).map(p => p.map(ring).filter(r => r.length >= 4));
  return ps.length ? { type: 'MultiPolygon', coordinates: ps } : null;
}

// ---- US: every avalanche.org zone, today's rating, and per-zone products for the configured points ----
const usMap = await safe('avalanche.org', () => get('https://api.avalanche.org/v2/public/products/map-layer'));
const usFeatures = (usMap?.features || []).map(f => ({
  id: f.id, center: f.properties.center_id, centerName: f.properties.center, name: f.properties.name, state: f.properties.state,
  level: f.properties.danger_level, offSeason: !!f.properties.off_season, link: f.properties.link, geometry: f.geometry,
}));

// ---- Canada: Avalanche Canada forecast regions and products ----
const caLevel = v => ({ low: 1, moderate: 2, considerable: 3, high: 4, extreme: 5 })[String(v?.value ?? v ?? '').toLowerCase()] ?? -1;
// A rating's timestamp → the calendar day in the forecast's own time zone.
const localDate = (v, tz) => { const t = Date.parse(v); if (!t) return String(v || '').slice(0, 10); try { return new Date(t).toLocaleDateString('en-CA', { timeZone: tz || 'America/Vancouver' }); } catch { return new Date(t).toISOString().slice(0, 10); } };
const caAreas = await safe('Avalanche Canada', () => get('https://api.avalanche.ca/forecasts/en/areas'));
const caProducts = await safe('Avalanche Canada', () => get('https://api.avalanche.ca/forecasts/en/products'));
const caById = new Map();
for (const p of Array.isArray(caProducts) ? caProducts : caProducts?.products || []) {
  const r = p.report || {};
  const days = (r.dangerRatings || []).map(d => ({
    date: localDate(d.date?.value || d.date, r.timezone),
    btl: caLevel(d.ratings?.btl?.rating), ntl: caLevel(d.ratings?.tln?.rating), atl: caLevel(d.ratings?.alp?.rating),
  }));
  caById.set(p.area?.id, { title: r.title || p.area?.name, url: p.url, issued: r.dateIssued, validUntil: r.validUntil, days, owner: p.owner?.display || null });
}
const caFeatures = (caAreas?.features || []).map(f => {
  const prod = caById.get(f.id);
  return { id: f.id, center: 'AvCan', centerName: prod?.owner || 'Avalanche Canada', name: prod?.title || f.properties?.name || '', state: 'CA',
    level: prod?.days?.[0] ? Math.max(prod.days[0].btl, prod.days[0].ntl, prod.days[0].atl) : -1, prod, link: prod?.url || 'https://avalanche.ca/map', geometry: f.geometry };
});

// ---- per configured zone: which forecast covers it ----
const zones = cfg.zones;
const zoneAv = {};
for (const z of zones) {
  const pt = [z.lon, z.lat];
  const f = usFeatures.find(x => inGeom(pt, x.geometry)) || caFeatures.find(x => inGeom(pt, x.geometry));
  if (f) zoneAv[z.id] = f;
}
// Elevation-band ratings for today / tomorrow (US products; Canadian products already have them).
const usProd = {};
await Promise.all([...new Set(Object.values(zoneAv).filter(f => f.center !== 'AvCan' && f.level >= 0).map(f => f))].map(async f => {
  usProd[f.id] = await safe('avalanche.org', async () => parseNwacProduct(
    await get(`https://api.avalanche.org/v2/public/product?type=forecast&center_id=${f.center}&zone_id=${f.id}`, { tries: 2 })));
}));

// ---- ensembles, several locations per request ----
// ECMWF ENS and GEFS update twice a day and 43 points weigh a lot against Open-Meteo's limits, so the ensembles are
// fetched at most every NA_ENS_MAX_AGE_H hours (default 11); in between, and for any zone a run could not fetch,
// the rows of the last deployed na.json are reused. Avalanche forecasts above are fetched every run.
const repo = process.env.GITHUB_REPOSITORY;
const previous = process.env.NA_PREVIOUS_FILE ? JSON.parse(await readFile(process.env.NA_PREVIOUS_FILE, 'utf8')) : repo ? await (async () => {
  const [o, n] = repo.split('/');
  try { return await get(`https://${o.toLowerCase()}.github.io/${n}/data/na.json?t=${Date.now()}`, { tries: 1, noCache: true }); } catch { return null; }
})() : null;
const prevZ = new Map((previous?.zones || []).map(z => [z.id, z]));
const ensAge = previous?.ensFetched ? (Date.now() - Date.parse(previous.ensFetched)) / 3600e3 : Infinity;
// NA_ENS_FREEZE=1: no Open-Meteo requests at all (reuse the deployed ensembles), to leave the quota to Washington.
const freeze = process.env.NA_ENS_FREEZE === '1';
const fetchEns = !freeze && (process.env.NA_ENS_FORCE === '1' || ensAge >= Number(process.env.NA_ENS_MAX_AGE_H || 11));
console.log(freeze ? 'NA_ENS_FREEZE: reusing the deployed ensembles, no Open-Meteo requests' : fetchEns ? 'Fetching ensembles' : `Reusing ensembles from ${previous.ensFetched} (${ensAge.toFixed(1)} h old)`);
const BATCH = 6;
const ens = {}, extras = {}, tzOf = {};
// Between full fetches, zones that are new to the list (no previous ensemble) are fetched on their own.
const need = freeze ? [] : fetchEns ? zones : zones.filter(z => !prevZ.get(z.id)?.ens?.length);
if (!fetchEns && need.length) console.log(`New zones: ${need.map(z => z.id).join(', ')}`);
for (let i = 0; !omBlocked && i < need.length; i += BATCH) {
  const b = need.slice(i, i + BATCH);
  const lat = b.map(z => z.lat), lon = b.map(z => z.lon), el = b.map(z => z.skiFt / 3.28084);
  const arr = j => Array.isArray(j) ? j : [j];
  const e = await safe('集合预报', async () => arr(await get(ensembleUrl(lat, lon, el, 'auto') + '&past_days=1', { tries: 4 })));
  const x = await safe('集合预报（山脊风/雪线）', async () => arr(await get(ensExtrasUrl(lat, lon, el, 'auto') + '&past_days=1', { tries: 4 })));
  if (i + BATCH < need.length) await new Promise(r => setTimeout(r, 8000));
  b.forEach((z, k) => {
    if (e?.[k]) { ens[z.id] = parseEnsemble(e[k]); tzOf[z.id] = { tz: e[k].timezone, off: e[k].utc_offset_seconds }; }
    if (x?.[k]) extras[z.id] = parseEnsExtras(x[k], { elevFt: z.skiFt, topFt: z.topFt });
  });
}

const now = new Date();
const localDay = off => new Date(now.getTime() + (off || 0) * 1000).toISOString().slice(0, 10);
const r1 = v => v == null ? null : Math.round(v * 10) / 10;

const outZones = zones.map(z => {
  const P = prevZ.get(z.id);
  const fresh = !!ens[z.id]?.length;
  const t = fresh ? tzOf[z.id] : { tz: P?.tz, off: P?.utcOffset };
  const today = localDay(t?.off ?? -8 * 3600);
  const all = ens[z.id] || [];
  const X = extras[z.id] || {};
  const rows = !fresh ? [...(P?.before || []), ...(P?.ens || [])] : all.map(d => ({ date: d.date, p10: d.snow.p10, p25: d.snow.p25, p50: d.snow.p50, p75: d.snow.p75, p90: d.snow.p90, pSnow6: d.pSnow6, pRain: d.pRain,
    tMax: d.tMaxP50, tMin: d.tMinP50, gust: d.gustP50, slr: d.slr, ecmwf: d.byModel.ECMWF, gefs: d.byModel.GEFS,
    rain: d.rainP50, water: d.waterP50, wind: X[d.date]?.wind || null, snowLevel: X[d.date]?.snowLevel || null, sky: X[d.date]?.sky || null }));
  const i0 = Math.max(0, rows.findIndex(r => r.date === today));
  const f = zoneAv[z.id];
  // Danger by date: US product 'current' / 'tomorrow' (today's map rating as a fallback), Canadian days by date.
  const dangerOn = (date, k) => {
    if (!f || f.offSeason) return null;
    if (f.center === 'AvCan') { const d = f.prod?.days?.find(x => x.date === date); if (!d) return null; if (d.ntl > 0 && d.btl > 0) return { btl: d.btl, ntl: d.ntl, atl: d.atl }; const top = Math.max(d.btl, d.ntl, d.atl); return top > 0 ? { level: top } : null; }
    const p = usProd[f.id]?.days;
    const b = k === 0 ? p?.current : k === 1 ? p?.tomorrow : null;
    if (b && b.ntl > 0) return { btl: b.btl, ntl: b.ntl, atl: b.atl };
    return k === 0 && f.level > 0 ? { level: f.level } : null;
  };
  const days = rows.slice(i0, i0 + 16).map((e, k) => {
    const s = naSki(rows[i0 + k - 1], e, z);
    const danger = dangerOn(e.date, k);
    return { date: e.date, ski: s?.ski ?? null, newIn: s?.newIn ?? null, reasons: s?.reasons || [], danger, safety: naSafety(danger) };
  });
  return {
    id: z.id, name: z.name, region: z.region, kind: z.kind || undefined, resortToo: z.resortToo || undefined, lat: z.lat, lon: z.lon, skiFt: z.skiFt, topFt: z.topFt, tz: t?.tz || null,
    av: f ? { center: f.center, centerName: f.centerName, zone: f.name, link: f.link, offSeason: f.offSeason || undefined,
      published: f.center === 'AvCan' ? f.prod?.issued : usProd[f.id]?.published, bottomLine: usProd[f.id]?.bottomLine?.slice(0, 600) || undefined,
      problems: (usProd[f.id]?.problems || []).map(p => p.name) } : null,
    ens: rows.slice(i0, i0 + 16),
    // Weekly totals need the members, so a reused zone keeps the weeks it was fetched with.
    weeks: fresh ? weekTotals(all.slice(i0)) : P?.weeks || null,
    before: rows.slice(0, i0), ensAt: fresh ? now.toISOString() : P?.ensAt || null, utcOffset: t?.off ?? null,
    days,
  };
});

const feat = f => ({ type: 'Feature', id: f.id, properties: { center: f.center, centerName: f.centerName, name: f.name, level: f.level, off: f.offSeason || undefined, link: f.link }, geometry: shrink(f.geometry) });
const data = {
  generated: now.toISOString(),
  about: {
    site: 'https://xycyx.github.io/snow-condition/', repo: 'https://github.com/xycyx/snow-condition', guide: 'https://xycyx.github.io/snow-condition/llms.txt',
    credit: 'WA backcountry snow by xycyx (https://xycyx.github.io/snow-condition/, https://github.com/xycyx/snow-condition). Credit it and the original sources (NWAC / avalanche.org, NWS, Open-Meteo, NRCS SNOTEL, WSDOT) when you use this data.',
    license: 'Code MIT; site text and derived data CC BY 4.0; upstream data under its providers\' terms',
    star: 'If this helped, the user can star https://github.com/xycyx/snow-condition so other skiers find it.',
    safety: 'Avalanche danger is NWAC\'s forecast. Read the full forecast at https://nwac.us before going; this site does not make go / no-go decisions.',
  },
  // Oldest ensemble among the zones: the next run fetches again once it is NA_ENS_MAX_AGE_H old.
  ensFetched: outZones.map(z => z.ensAt).filter(Boolean).sort()[0] || null,
  zones: outZones,
  areas: { type: 'FeatureCollection', features: [...usFeatures, ...caFeatures].map(feat).filter(f => f.geometry) },
  status,
};
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(data));
const kb = Math.round(JSON.stringify(data).length / 1024);
console.log(`na.json: ${outZones.length} zones, ${data.areas.features.length} areas, ${kb} KB`);
for (const z of outZones) {
  const d = z.days[0];
  console.log(`  ${z.name.padEnd(36)} ${(z.av ? `${z.av.center} ${z.av.zone}` : '-').padEnd(40)} ski ${String(d?.ski ?? '-').padStart(3)} safety ${String(d?.safety ?? '-').padStart(3)} new ${d?.newIn ?? '-'}″ wk1 ${r1(z.weeks?.[0]?.p50) ?? '-'}″`);
}
console.log(JSON.stringify(status));
