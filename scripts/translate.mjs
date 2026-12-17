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
  danger level names (Low, Moderate, Considerable, High, Extreme), SLR, SWE, ATL/NTL/BTL,
  and place names (zones, peaks, passes, ski areas, stations).
- Everything else in natural, concise Chinese a skier would write; no notes, no added advice.
- Answer with one JSON object only: {"<id>": "<Chinese>", ...}, one entry per input id, no prose, no code fence.`;

/** The same rules for one paragraph at a time, answered as plain text (for small local models). */
export const TRANSLATE_PARA = TRANSLATE_SYSTEM.split('\n- Answer with')[0]
  + '\n- You get one English paragraph. Tokens like [T1], [T2] are technical terms: copy each one unchanged into the right place.'
  + '\n- Answer with the Chinese translation only: no quotes, no notes, no English original.';

// Terms that stay English. Small models translate them anyway (and get them wrong), so they are swapped for
// [T1], [T2]… before translation and put back after; a paragraph whose placeholders do not all come back is dropped.
const KEEP_CI = ['deep persistent slab', 'persistent slab', 'wind slab', 'storm slab', 'wet slab', 'wet loose', 'dry loose',
  'cornice', 'cornices', 'glide', 'near-surface facets', 'surface hoar', 'depth hoar', 'facets', 'faceted', 'graupel', 'rime',
  'melt-freeze crust', 'rain crust', 'sun crust', 'crust', 'crusts', 'SLR', 'SWE', 'ATL', 'NTL', 'BTL', 'NWAC'];
const KEEP_CS = ['Low', 'Moderate', 'Considerable', 'High', 'Extreme'];

export function protectTerms(text, extra = []) {
  const ci = [...KEEP_CI, ...extra].sort((a, b) => b.length - a.length).map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const rx = new RegExp(`\\b(${ci.join('|')})\\b|\\b(${KEEP_CS.join('|')})\\b(?=\\s*(?:\\(\\d\\)|danger|avalanche|\\.|,|;|$| at| above| near| below| on| in| for))`, 'gi');
  const found = [];
  const out = text.replace(rx, (m, a, b) => {
    if (b && b[0] !== b[0].toUpperCase()) return m;   // danger levels only when capitalised
    found.push(m); return `[T${found.length}]`;
  });
  return { text: out, found };
}

export function restoreTerms(zh, found) {
  let ok = true;
  for (let i = 0; i < found.length; i++) if (!zh.includes(`[T${i + 1}]`)) ok = false;
  const out = zh.replace(/\[T(\d+)\]/g, (m, n) => found[n - 1] ? ` ${found[n - 1]} ` : m)
    .replace(/ +([，。；：、）！？])/g, '$1').replace(/([（]) +/g, '$1').replace(/  +/g, ' ').trim();
  return ok ? out : null;
}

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

/**
 * Translate on GitHub Actions with GitHub Models (free, authenticated by the workflow's own GITHUB_TOKEN with
 * `permissions: models: read`; no key to keep). Free limits are small (per minute, per day and about 8k input
 * tokens per request), so this sends small batches, only for paragraphs not translated before, and stops at the
 * first rate-limit answer: whatever is left stays English and is tried again on the next build.
 * → { tr: {id: zh}, done, left, errors }
 */
export async function translateGithubModels(items, { token, model = 'openai/gpt-4o-mini', maxBatches = 12, maxChars = 3500, fetchImpl = fetch, log = () => {} } = {}) {
  const tr = {}, errors = [];
  const all = batches(items, maxChars);
  let done = 0;
  for (const [i, b] of all.slice(0, maxBatches).entries()) {
    const user = JSON.stringify(Object.fromEntries(b.map(x => [x.id, x.text])));
    let res;
    try {
      res = await fetchImpl('https://models.github.ai/inference/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
        body: JSON.stringify({ model, temperature: 0.2, messages: [{ role: 'system', content: TRANSLATE_SYSTEM }, { role: 'user', content: user }] }),
        signal: AbortSignal.timeout(90_000),
      });
    } catch (e) { errors.push(`批次 ${i + 1}: ${e.message}`); break; }
    if (!res.ok) {
      errors.push(`批次 ${i + 1}: HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 160)}`);
      if (res.status === 429 || res.status === 401 || res.status === 403) break;
      continue;
    }
    try {
      const body = await res.text();
      let j;
      try { j = JSON.parse(body); } catch { throw new Error(`HTTP ${res.status} ${res.headers?.get?.('content-type') || ''} 不是 JSON：${body.slice(0, 120)}`); }
      const ans = parseJsonAnswer(j.choices?.[0]?.message?.content);
      for (const x of b) if (typeof ans[x.id] === 'string' && ans[x.id].trim()) { tr[x.id] = ans[x.id].trim(); done++; }
      log(`  翻译批次 ${i + 1}/${all.length}：${b.length} 段`);
    } catch (e) { errors.push(`批次 ${i + 1}: ${e.message}`); }
    if (i + 1 < Math.min(all.length, maxBatches)) await new Promise(r => setTimeout(r, 4500));
  }
  return { tr, done, left: items.length - done, errors };
}
