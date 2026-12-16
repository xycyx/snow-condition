#!/usr/bin/env node
// NWAC public observations. They are only shown inside nwac.us/observations (the list loads once the page's
// map has loaded), so this opens that page in a headless browser, as a visitor would, scrolls the list so the
// page loads more, and keeps the observation lists the page itself received. Writes a JSON file.
// Usage: node scripts/nwac-obs.mjs out.json
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const out = process.argv[2] || 'obs.json';
const require = createRequire(import.meta.url);

const clean = s => String(s ?? '')
  .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"')
  .replace(/\s+/g, ' ').trim();

/** One API record → compact item. */
export function compactObs(o) {
  const ins = o.instability || {};
  const adv = o.advanced_fields || {};
  const flags = [];
  if (ins.avalanches_caught) flags.push('caught');
  if (ins.avalanches_triggered) flags.push('triggered');
  if (ins.avalanches_observed) flags.push('avalanches');
  if (ins.cracking) flags.push('cracking');
  if (ins.collapsing) flags.push('collapsing');
  const text = [o.observation_summary, o.instability_summary, o.avalanches_summary, adv.snowpack_summary, adv.weather_summary,
    adv.avalanche_problems_comments, adv.bottom_line].map(clean).filter(Boolean).join(' · ');
  return {
    id: o.id,
    date: o.start_date,
    created: o.created_at,
    zone: o.zone_name || null,
    place: clean(o.location_name) || null,
    lat: o.location_point?.lat ?? null,
    lon: o.location_point?.lng ?? null,
    observer: o.observer_type || null,
    org: clean(o.organization) || null,
    flags,
    cracking: clean(ins.cracking_description) || null,
    collapsing: clean(ins.collapsing_description) || null,
    avalanches: (o.avalanches || []).length,
    // Each reported avalanche has its own aspect and elevation (ft); the observation itself has neither.
    avs: (o.avalanches || []).slice(0, 4).map(a => ({
      aspect: a.aspect || null, elevFt: a.elevation ?? null, problem: a.avalanche_problem || null,
      trigger: a.trigger || null, size: a.d_size || null, comments: clean(a.comments).slice(0, 240) || null,
    })),
    text: text.slice(0, 900),
    photos: [...(o.media || []), ...(o.avalanches || []).flatMap(a => a.media || []), ...(adv.snowpack_media || [])]
      .filter(m => (m?.type || 'image') === 'image' && (m?.url?.medium || m?.url?.large))
      .slice(0, 4)
      .map(m => ({ src: m.url.medium || m.url.large, full: m.url.large || m.url.original || m.url.medium, caption: clean(m.caption).slice(0, 200) || null })),
  };
}

async function main() {
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 1600 } });
  const lists = new Map();
  page.on('response', async r => {
    if (!/\/obs\/v1\/public\/observation\/list\//.test(r.url()) || r.status() !== 200) return;
    try { const j = await r.json(); for (const o of j.results || []) lists.set(o.id, o); } catch {}
  });
  let error = null;
  try {
    await page.goto('https://nwac.us/observations/', { waitUntil: 'networkidle', timeout: 90000 });
    await page.waitForTimeout(3000);
    // The list is paged (25 per page, past 2 weeks): click through the page numbers like a visitor.
    for (let n = 2; n <= 6; n++) {
      const btn = page.locator(`button:text-is("${n}"), a:text-is("${n}"), li:text-is("${n}")`).last();
      if (!(await btn.count())) break;
      const before = lists.size;
      await btn.scrollIntoViewIfNeeded().catch(() => {});
      await btn.click().catch(() => {});
      await page.waitForTimeout(3000);
      if (lists.size === before) break;
    }
  } catch (e) { error = e.message; }
  await browser.close();
  const items = [...lists.values()].map(compactObs).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created || '').localeCompare(a.created || ''));
  await writeFile(out, JSON.stringify({ fetched: new Date().toISOString(), source: 'https://nwac.us/observations/', items, error }));
  console.log(`NWAC observations: ${items.length}${error ? ` (error: ${error})` : ''} → ${out}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
