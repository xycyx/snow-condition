#!/usr/bin/env node
// Checks the settlement model against SNOTEL snow-depth sensors: each site's hourly SWE pillow
// (as precipitation) and air temperature drive scripts/layers.mjs, starting from the measured
// depth and SWE; the modelled depth is then compared with the measured depth, hour by hour.
// Usage: node tools/settlement-validation.mjs [days=21]
import { replay, thick } from '../scripts/layers.mjs';
import { slr } from '../scripts/snowpack.mjs';

const API = 'https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1';
const days = +(process.argv[2] || 21);
const now = Date.now();
const day = ms => new Date(ms - 8 * 3600e3).toISOString().slice(0, 10);
const toMs = s => Date.parse(s.replace(' ', 'T') + ':00Z') + 8 * 3600e3;
const get = async u => { const r = await fetch(u); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); };

const metas = (await get(`${API}/stations?stationTriplets=*:WA:SNTL&returnStationElements=false&activeOnly=true`)).filter(m => m.elevation >= 3000);
const results = [];
for (let i = 0; i < metas.length; i += 6) {
  const chunk = metas.slice(i, i + 6);
  let rows;
  try { rows = await get(`${API}/data?stationTriplets=${chunk.map(m => m.stationTriplet).join(',')}&elements=SNWD,WTEQ,TOBS&duration=HOURLY&beginDate=${day(now - days * 864e5)}&endDate=${day(now + 864e5)}&periodRef=END`); }
  catch (e) { console.error('batch failed', e.message); continue; }
  for (const m of chunk) {
    const r = rows.find(x => x.stationTriplet === m.stationTriplet);
    const el = {};
    for (const e of r?.data || []) el[e.stationElement.elementCode] = new Map((e.values || []).filter(v => v.value != null).map(v => [toMs(v.date), v.value]));
    if (!el.SNWD || !el.WTEQ || !el.TOBS) continue;
    const ts = [...el.TOBS.keys()].sort((a, b) => a - b);
    // Pillow noise: 6-hour running median of SWE, positive increments only.
    const sw = ts.map(t => el.WTEQ.get(t) ?? null);
    const med = sw.map((_, k) => { const w = sw.slice(Math.max(0, k - 5), k + 1).filter(v => v != null).sort((a, b) => a - b); return w.length ? w[w.length >> 1] : null; });
    const H = ts.map((t, k) => {
      const tF = el.TOBS.get(t);
      const p = k && med[k] != null && med[k - 1] != null ? Math.max(0, med[k] - med[k - 1]) : 0;
      const rain = tF >= 34 ? p : 0;
      return { t, tF, pIn: p, rainIn: rain, snowIn: (p - rain) * (slr(tF) || 10), slr: null, gust: null, sw: null, cloud: null, dewF: null };
    });
    const d0 = el.SNWD.get(ts[0]), s0 = el.WTEQ.get(ts[0]);
    if (!(d0 >= 10 && s0 > 0)) continue;
    const errs = { clm5: [], relax: [] };
    // Score every 6 h against the depth sensor (smoothed: median of ±2 h).
    for (let k = 6; k < ts.length; k += 6) {
      const obs = [ -2, -1, 0, 1, 2].map(o => el.SNWD.get(ts[k + o])).filter(v => v != null).sort((a, b) => a - b);
      if (!obs.length) continue;
      const o = obs[obs.length >> 1];
      for (const scheme of ['clm5', 'relax']) {
        const L = replay(H, ts[k], { init: { sweIn: s0, depthIn: d0 }, scheme, melt: scheme === 'clm5' });
        errs[scheme].push(L.reduce((s, x) => s + thick(x), 0) - o);
      }
    }
    if (errs.clm5.length < 10) continue;
    const stat = a => ({ bias: a.reduce((s, x) => s + x, 0) / a.length, rmse: Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length), end: a.at(-1) });
    results.push({ name: m.name, ft: Math.round(m.elevation), d0, dEnd: el.SNWD.get(ts.at(-1)) ?? null, clm5: stat(errs.clm5), relax: stat(errs.relax) });
  }
}
const f = v => v.toFixed(1).padStart(6);
console.log('site'.padEnd(24), 'ft'.padStart(5), 'depth0→end', '| CLM5 bias  rmse   end | relax bias  rmse   end');
for (const r of results) console.log(r.name.slice(0, 24).padEnd(24), String(r.ft).padStart(5), `${r.d0}→${r.dEnd}`.padStart(10), '|', f(r.clm5.bias), f(r.clm5.rmse), f(r.clm5.end), '|', f(r.relax.bias), f(r.relax.rmse), f(r.relax.end));
const mean = (k, q) => results.reduce((s, r) => s + Math.abs(r[k][q]), 0) / results.length;
console.log(`\n${results.length} sites, ${days} days. Mean |bias|: CLM5 ${mean('clm5', 'bias').toFixed(2)}″, relax ${mean('relax', 'bias').toFixed(2)}″. Mean RMSE: CLM5 ${mean('clm5', 'rmse').toFixed(2)}″, relax ${mean('relax', 'rmse').toFixed(2)}″`);
