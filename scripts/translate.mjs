// Chinese translations of the long English texts (NWAC avalanche forecast, NWAC mountain weather), made on the
// owner's computer by scripts/local-summary.mjs (no API key on GitHub) and kept in ai/translations.json as
// { [id]: zh }. id = FNV-1a hash of the English paragraph, the same function as in site/app.js, so the page
// can look a paragraph up without anything else changing.

/** FNV-1a 32-bit over UTF-16 code units → 8 hex digits. Keep identical to trId() in site/app.js. */
export function trId(s) {
  let h = 0x811c9dc5;
  const t = String(s).trim();
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

export const paras = s => String(s || '').split(/\n+/).map(t => t.trim()).filter(t => t.length >= 30);

/** Every English paragraph on the page worth translating → [{id, text}], deduplicated. */
export function collectTexts(data) {
  const out = new Map();
  const add = s => { for (const p of paras(s)) out.set(trId(p), p); };
  for (const z of data.zones || []) {
    const n = z.nwac;
    if (n) {
      add(n.bottomLine); add(n.travelAdvice); add(n.discussion);
      for (const p of n.problems || []) add(p.discussion);
    }
    for (const d of z.days || []) for (const t of d.wx?.nwacText || []) add(t);
  }
  add(data.mwf?.synopsis); add(data.mwf?.extended);
  return [...out].map(([id, text]) => ({ id, text }));
}

export const TRANSLATE_SYSTEM = `You translate avalanche and mountain-weather forecasts from the Northwest Avalanche Center (NWAC)
into Simplified Chinese for backcountry skiers in North America who read English snow-science terms every day.

Rules:
- Translate faithfully and completely; keep every number, unit, elevation, aspect and time as written (°F, ft, in, mph).
- Keep these terms in English, not translated: avalanche problem names (wind slab, storm slab, persistent slab,
  deep persistent slab, wet slab, wet loose, dry loose, cornice, glide), layer and crystal names (surface hoar,
  facets, near-surface facets, depth hoar, graupel, rime, crust, rain crust, melt-freeze crust, sun crust),
  danger level names (Low, Moderate, Considerable, High, Extreme), SLR, SWE, ATL/NTL/BTL, whiteout,
  and place names (zones, peaks, passes, ski areas, stations).
- Everything else in natural, concise Chinese a skier would write; no notes, no added advice.
- Answer with one JSON object only: {"<id>": "<Chinese>", ...}, one entry per input id, no prose, no code fence.`;

/** Split [{id,text}] into batches of about `maxChars` English characters. */
export function batches(items, maxChars) {
  const out = []; let cur = [], n = 0;
  for (const it of items) {
    if (cur.length && n + it.text.length > maxChars) { out.push(cur); cur = []; n = 0; }
    cur.push(it); n += it.text.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Pull the first JSON object out of a model answer (tolerates a code fence). */
export function parseJsonAnswer(s) {
  const t = String(s || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('no JSON in answer');
  return JSON.parse(t.slice(a, b + 1));
}
