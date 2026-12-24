#!/usr/bin/env node
// North America tab: avalanche danger for every US forecast zone (avalanche.org) and Canadian region
// (Avalanche Canada), plus a 16-day ensemble outlook and a generic ski / safety index at ~40 popular
// backcountry zones (config/na-zones.json). Writes site/data/na.json.
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseNwacProduct } from './lib.mjs';
import { omWeight } from './om-weight.mjs';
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
// Zones also on the PNW tab (na-zones.json `pnw`: that zone's id in zones.json) take that tab's scores, which use
// more data (stations, several models, snowpack), so one place has one number. The ensemble's own scores fill
// the days the PNW tab doesn't cover.
const pnw = await readFile(join(root, 'site/data/latest.json'), 'utf8').then(JSON.parse).catch(() => null);
const pnwDays = id => new Map((pnw?.zones?.find(z => z.id === id)?.days || []).map(d => [d.date, d]));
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
// ECMWF ENS and GEFS update twice a day and weigh a lot against Open-Meteo's limits: zones not refreshed this run
// reuse the rows of the last deployed na.json. Avalanche forecasts above are fetched every run.
const repo = process.env.GITHUB_REPOSITORY;
const previous = process.env.NA_PREVIOUS_FILE ? JSON.parse(await readFile(process.env.NA_PREVIOUS_FILE, 'utf8')) : repo ? await (async () => {
  const [o, n] = repo.split('/');
  try { return await get(`https://${o.toLowerCase()}.github.io/${n}/data/na.json?t=${Date.now()}`, { tries: 1, noCache: true }); } catch { return null; }
})() : null;
const prevZ = new Map((previous?.zones || []).map(z => [z.id, z]));
// Each zone is refreshed on its own once its ensemble is NA_ENS_MAX_AGE_H hours old (default 11), oldest first,
// within a budget of NA_OM_BUDGET weighted Open-Meteo calls per run (default 2,500; a full pull of every zone weighs
// ~7,200, over the 5,000-per-hour limit). Requests are paced to stay under the 600-per-minute limit. A zone that
// fails keeps its last rows and is simply among the oldest next run. Test builds (cached responses) fetch nothing new.
// NA_ENS_FREEZE=1: no Open-Meteo requests at all; NA_ENS_FORCE=1: every zone is due (still within the budget).
const freeze = process.env.NA_ENS_FREEZE === '1';
const maxAgeMs = Number(process.env.NA_ENS_MAX_AGE_H || 11) * 3600e3;
const budget = freeze || (CACHE_MAX_MS && process.env.NA_ENS_FORCE !== '1') ? 0 : Number(process.env.NA_OM_BUDGET || 2500);
const ensAtOf = z => { const P = prevZ.get(z.id); return P?.ens?.length && P.ensAt ? Date.parse(P.ensAt) : 0; };
const due = zones.filter(z => process.env.NA_ENS_FORCE === '1' || Date.now() - ensAtOf(z) >= maxAgeMs).sort((a, b) => ensAtOf(a) - ensAtOf(b));
const BATCH = 6, PER_MIN = 500;
const urlsOf = b => {
  const lat = b.map(z => z.lat), lon = b.map(z => z.lon), el = b.map(z => z.skiFt / 3.28084);
  return [ensembleUrl(lat, lon, el, 'auto') + '&past_days=1', ensExtrasUrl(lat, lon, el, 'auto') + '&past_days=1'];
};
const plan = [];
let spent = 0;
for (let i = 0; i < due.length; i += BATCH) {
  const b = due.slice(i, i + BATCH), w = urlsOf(b).reduce((s, u) => s + omWeight(u), 0);
  if (spent + w > budget) break;
  plan.push(b); spent += w;
}
const nPlan = plan.reduce((s, b) => s + b.length, 0);
console.log(freeze ? 'NA_ENS_FREEZE: reusing the deployed ensembles, no Open-Meteo requests'
  : `Ensembles: ${due.length} of ${zones.length} zones due, fetching ${nPlan} (≈ ${Math.round(spent)} of ${budget} weighted calls)${nPlan ? ': ' + plan.flat().map(z => z.id).join(', ') : ''}`);
const ens = {}, extras = {}, tzOf = {};
const pace = w => new Promise(r => setTimeout(r, Math.ceil(w / PER_MIN * 60000)));
for (const b of plan) {
  if (omBlocked) break;
  const [ue, ux] = urlsOf(b);
  const arr = j => Array.isArray(j) ? j : [j];
  const e = await safe('集合预报', async () => arr(await get(ue, { tries: 4 })));
  await pace(omWeight(ue));
  const x = await safe('集合预报（山脊风/雪线）', async () => arr(await get(ux, { tries: 4 })));
  await pace(omWeight(ux));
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
  // Ridge wind / snow level / sky from this run, or else the last deployed rows of the same date.
  const prevX = new Map((P?.ens || []).map(r => [r.date, r]));
  const X = extras[z.id] || Object.fromEntries([...prevX].map(([d, r]) => [d, { wind: r.wind, snowLevel: r.snowLevel, sky: r.sky }]));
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
  const pd_ = z.pnw ? pnwDays(z.pnw) : new Map();
  const days = rows.slice(i0, i0 + 16).map((e, k) => {
    const s = naSki(rows[i0 + k - 1], e, z);
    const danger = dangerOn(e.date, k);
    const pd = z.pnw ? pd_.get(e.date) : null;
    if (pd && (pd.score ?? pd.snow) != null) return {
      date: e.date, ski: pd.score ?? pd.snow, newIn: pd.wx?.snowIn ?? s?.newIn ?? null, danger: pd.danger || danger, safety: pd.safety ?? naSafety(danger), fromPnw: true,
      reasons: [{ t: '评分和 PNW 页相同（用了气象站、多个模型和雪层），详情在 PNW 页', en: 'Same score as the PNW tab (stations, several models, snowpack); details there', good: null },
        ...(pd.snowReasons || pd.reasons || []).slice(0, 4)],
    };
    return { date: e.date, ski: s?.ski ?? null, newIn: s?.newIn ?? null, reasons: s?.reasons || [], danger, safety: naSafety(danger) };
  });
  return {
    id: z.id, name: z.name, region: z.region, kind: z.kind || undefined, resortToo: z.resortToo || undefined, pnw: z.pnw || undefined, lat: z.lat, lon: z.lon, skiFt: z.skiFt, topFt: z.topFt, tz: t?.tz || null,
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
