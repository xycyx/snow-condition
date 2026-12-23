// Avalanche Canada forecasts (api.avalanche.ca/forecasts/en/products and /areas) in the shape parseNwacProduct
// gives NWAC's, so a BC zone runs through the same scoring and page code.
//   danger by local date (byDate), problems with the elevations (lower = below treeline, middle = treeline,
//   upper = alpine) and aspects as "north upper" pairs, the highlights as the bottom line, the summaries as discussion.
import { stripHtml } from './lib.mjs';

const LEVEL = { low: 1, moderate: 2, considerable: 3, high: 4, extreme: 5 };
const lvl = r => LEVEL[String(r?.rating?.value || '').toLowerCase()] ?? null; // norating / earlyseason → null
const ELEV = { belowtreeline: 'lower', treeline: 'middle', alpine: 'upper' };
const ZH = { 'Storm Slab': '暴风雪板', 'Wind Slab': 'wind slab', 'Persistent Slab': '持久板', 'Deep Persistent Slab': '深层持久板',
  'Wet Loose': 'wet loose 雪', 'Dry Loose': 'dry loose 雪', 'Wet Slab': 'wet slab', Cornices: 'cornice', 'Loose Wet': 'wet loose 雪', 'Loose Dry': 'dry loose 雪' };

/** Local calendar date of an instant in a time zone. */
const localDate = (iso, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'America/Vancouver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

export function parseAvCanProduct(p) {
  const r = p?.report;
  if (!r?.dangerRatings?.length) return null;
  const byDate = {};
  for (const d of r.dangerRatings) {
    const date = localDate(d.date?.value || d.date, r.timezone);
    byDate[date] = { btl: lvl(d.ratings?.btl), ntl: lvl(d.ratings?.tln), atl: lvl(d.ratings?.alp) };
  }
  const alt = (x, k) => (x.factors || []).find(f => f.type?.value === k)?.graphic?.alt || '';
  const words = s => s.split(',').map(w => w.trim()).filter(Boolean);
  const problems = (r.problems || []).map(x => {
    const elev = words(alt(x, 'elevation')).map(w => ELEV[w.toLowerCase().replace(/\s+/g, '')]).filter(Boolean);
    const asp = words(alt(x, 'aspect')).map(w => w.toLowerCase());
    const name = x.type?.display || x.type?.value || '';
    return {
      name, zh: ZH[name] || name,
      // A range such as "Likely - Very likely": the upper end, as NWAC states one word.
      likelihood: alt(x, 'likelihood').split('-').pop().trim().toLowerCase() || null,
      size: alt(x, 'size') ? alt(x, 'size').split('-').map(w => w.trim()).filter(Boolean) : [],
      elev, aspects: asp.flatMap(a => elev.map(e => `${a} ${e}`)),
      discussion: stripHtml(x.comment).slice(0, 1200),
    };
  });
  const sum = (r.summaries || []).map(s => `${s.type?.display || ''}: ${stripHtml(s.content)}`).join(' ');
  return {
    published: r.dateIssued, expires: r.validUntil, author: r.forecaster || null,
    byDate, days: {}, problems,
    bottomLine: stripHtml(r.highlights),
    media: (p.media?.images || []).filter(m => m?.url).slice(0, 4).map(m => ({ src: m.url.replace(/^http:/, 'https:'), full: m.url.replace(/^http:/, 'https:'), caption: stripHtml(m.caption).slice(0, 240) || null })),
    discussion: sum.slice(0, 3000),
    title: r.title, link: p.url,
  };
}

// Point in (Multi)Polygon, GeoJSON [lon, lat].
const inRing = ([x, y], r) => {
  let c = false;
  for (let i = 0, k = r.length - 1; i < r.length; k = i++) {
    const [xi, yi] = r[i], [xk, yk] = r[k];
    if ((yi > y) !== (yk > y) && x < (xk - xi) * (y - yi) / (yk - yi) + xi) c = !c;
  }
  return c;
};
const polys = g => !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
export const inGeom = (pt, g) => polys(g).some(p => inRing(pt, p[0]) && !p.slice(1).some(h => inRing(pt, h)));

/** The Avalanche Canada product whose area holds [lat, lon], or null. */
export function avCanFor(areas, products, [lat, lon]) {
  const f = (areas?.features || []).find(a => inGeom([lon, lat], a.geometry));
  if (!f) return null;
  const list = Array.isArray(products) ? products : products?.products || [];
  return list.find(p => p.area?.id === f.id) || null;
}
