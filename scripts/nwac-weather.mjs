// Parses NWAC's Mountain Weather Forecast page (https://nwac.us/weather/forecast).
// NWAC has no public JSON for it, so this reads the server-rendered HTML tables.
// Everything is defensive: if the page layout changes, sections come back empty instead of throwing.

const decode = s => s
  .replace(/<[^>]*>/g, ' ')
  .replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#x[0-9a-f]+;/gi, '')
  .replace(/<!-- -->/g, '')
  .replace(/\s+/g, ' ').trim();

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Expand an HTML table into {head: string[][], body: string[][]} honoring rowspan/colspan. */
export function tableGrid(tableHtml) {
  const part = (tag) => {
    const m = tableHtml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
    return m ? m[1] : '';
  };
  const expand = (html) => {
    const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(m => m[1]);
    const grid = [];
    const pending = []; // pending[col] = {text, left}
    rows.forEach((row, r) => {
      grid[r] = [];
      let col = 0;
      const place = () => {
        while (pending[col] && pending[col].left > 0) {
          grid[r][col] = pending[col].text;
          pending[col].left--;
          col++;
        }
      };
      for (const m of row.matchAll(/<(th|td)([^>]*)>([\s\S]*?)<\/\1>/gi)) {
        place();
        const attrs = m[2];
        const cs = +(attrs.match(/colspan="(\d+)"/i)?.[1] || 1);
        const rs = +(attrs.match(/rowspan="(\d+)"/i)?.[1] || 1);
        const text = decode(m[3]);
        for (let k = 0; k < cs; k++) {
          grid[r][col] = text;
          if (rs > 1) pending[col] = { text, left: rs - 1 };
          col++;
        }
      }
      place();
    });
    return grid;
  };
  return { head: expand(part('thead')), body: expand(part('tbody')) };
}

/** Column labels: header texts stacked top-to-bottom, de-duplicated. */
function columnLabels(head) {
  const n = Math.max(0, ...head.map(r => r.length));
  return Array.from({ length: n }, (_, c) => {
    const parts = [];
    for (const r of head) if (r[c] && parts[parts.length - 1] !== r[c]) parts.push(r[c]);
    return parts.join(' | ');
  });
}

/** "Wed Dec 16" anywhere in a label → "MM-DD" list (in order). */
function datesIn(label) {
  return [...label.matchAll(/\b(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)\w* (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w* (\d{1,2})\b/gi)]
    .map(m => `${String(MONTHS.indexOf(m[1].toLowerCase().slice(0, 3)) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`);
}

/** Concatenated React Server Components payload (self.__next_f.push([1,"..."])). */
function rscPayload(html) {
  let out = '';
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)) {
    try { out += JSON.parse('"' + m[1] + '"'); } catch { /* skip */ }
  }
  return out;
}

/** Parse the JSON object that contains `marker` (scan back to its opening brace, then match braces). */
function jsonAfter(text, marker) {
  const i = text.indexOf(marker);
  if (i < 0) return null;
  let start = text.lastIndexOf('{', i);
  let depth = 0, inStr = false, esc = false;
  for (let j = start; j < text.length; j++) {
    const ch = text[j];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      try { return JSON.parse(text.slice(start, j + 1)); } catch { return null; }
    }
  }
  return null;
}

/** Sections of the newest panel, keyed by type (synopsis, sensible, precip-snow-24, ...). */
export function splitSections(html) {
  const ids = [...html.matchAll(/<section aria-labelledby="([a-z]+)-([a-z0-9-]+)"/g)];
  if (!ids.length) return { panel: null, sections: {} };
  const panel = ids[0][1]; // first panel on the page is the latest issuance
  const sections = {};
  for (let i = 0; i < ids.length; i++) {
    if (ids[i][1] !== panel) continue;
    const start = ids[i].index;
    const end = i + 1 < ids.length ? ids[i + 1].index : start + 200000;
    sections[ids[i][2]] = html.slice(start, end);
  }
  return { panel, sections };
}

function issuedOf(html) {
  // "Issued</dt><dd ...>Tuesday, December 15, 2026 - 2:00PM</dd>"
  const m = html.match(/Issued<\/dt>\s*<dd[^>]*>([^<]+)<\/dd>/);
  const a = html.match(/Author<\/dt>\s*<dd[^>]*>([^<]+)<\/dd>/);
  return { issued: m ? decode(m[1]) : null, author: a ? decode(a[1]) : null };
}

const range = s => {
  // '3–5"' → [3,5]; 'T–1"' → [0,1]; '0.5–2"' → [0.5,2]; '12"+' → [12,12]; '0' → [0,0]
  const t = String(s || '').replace(/"/g, '').trim();
  if (!t) return null;
  const m = t.match(/^(T|[\d.]+)\s*[–-]\s*([\d.]+)/i);
  if (m) return [m[1].toUpperCase() === 'T' ? 0 : +m[1], +m[2]];
  const n = t.match(/^([\d.]+)/);
  if (n) return [+n[1], +n[1]];
  if (/^T/i.test(t)) return [0, 0.1];
  return null;
};
const inches = s => { const m = String(s || '').match(/([\d.]+)/); return m ? +m[1] : null; };

/**
 * Parse the page. Returns:
 * { issued, author, synopsis, extended,
 *   zones: { [zoneNameLower]: { sensible:[{label,text}], snowLevel:[{label,dates,ft,kind}], wind:[{label,dates,dir,lo,hi,word}], temps:[{label,text}] } },
 *   stations: { [stationLower]: { zone, cols:[{label,dates,precipIn,snow:[lo,hi]}] } } }
 */
export function parseMountainWeather(html) {
  const { panel, sections } = splitSections(html);
  const out = { ...issuedOf(html), synopsis: null, extended: null, zones: {}, stations: {} };
  const zone = n => (out.zones[n.toLowerCase()] ||= { sensible: [], snowLevel: [], wind: [], temps: [] });

  if (sections.synopsis) out.synopsis = decode(sections.synopsis).replace(/^Weather Synopsis\s*/i, '');
  if (sections.extended) out.extended = decode(sections.extended).replace(/^Extended( Forecast)?\s*/i, '').slice(0, 2000);

  const tableOf = sec => {
    const m = sec && sec.match(/<table[\s\S]*?<\/table>/i);
    return m ? tableGrid(m[0]) : null;
  };

  // Weather summary by zone: only present as structured props in the React payload.
  const rsc = rscPayload(html);
  const sens = rsc && jsonAfter(rsc, `"headingId":"${panel}-sensible"`);
  if (sens && Array.isArray(sens.days) && Array.isArray(sens.rows)) {
    for (const row of sens.rows) {
      for (const dd of sens.days) {
        const text = row.text?.[dd.key];
        if (text) zone(row.zone).sensible.push({ label: `${dd.label} ${dd.date}`, dates: datesIn(dd.date), text: text.replace(/\.(?=[A-Z])/g, '. ') });
      }
    }
  }

  // Snow / freezing level
  const sl = tableOf(sections['snow-level']);
  if (sl) {
    const labels = columnLabels(sl.head);
    for (const r of sl.body) {
      if (!r[0] || r[0] === 'Zone') continue;
      for (let c = 1; c < r.length; c++) {
        const ft = r[c] ? +r[c].replace(/[^\d]/g, '') || null : null;
        if (ft == null) continue;
        zone(r[0]).snowLevel.push({ label: labels[c], dates: datesIn(labels[c]), ft, kind: /freezing/i.test(r[c]) ? 'freezing' : 'snow' });
      }
    }
  }

  // Ridgeline winds
  const wd = tableOf(sections.wind);
  if (wd) {
    const labels = columnLabels(wd.head);
    for (const r of wd.body) {
      if (!r[0] || r[0] === 'Zone') continue;
      for (let c = 1; c < r.length; c++) {
        const m = (r[c] || '').match(/^([NSEW]{1,3}|Variable|Calm)?\s*(\d+)\s*[–-]\s*(\d+)\s*(.*)$/i);
        if (!m) continue;
        zone(r[0]).wind.push({ label: labels[c], dates: datesIn(labels[c]), dir: m[1] || '', lo: +m[2], hi: +m[3], word: m[4] });
      }
    }
  }

  // Temperatures
  const tp = tableOf(sections.temps);
  if (tp) {
    const labels = columnLabels(tp.head);
    for (const r of tp.body) {
      if (!r[0] || r[0] === 'Zone') continue;
      for (let c = 1; c < r.length; c++) if (r[c]) zone(r[0]).temps.push({ label: labels[c], text: r[c].replace(/\s+°/g, '°') });
    }
  }

  // Precipitation and snow by station (24 h table)
  const pr = tableOf(sections['precip-snow-24']);
  if (pr) {
    const labels = columnLabels(pr.head);
    for (const r of pr.body) {
      if (r.length < 4 || !r[1]) continue;
      const cols = [];
      for (let c = 2; c + 1 < r.length; c += 2) {
        const lab = labels[c] || '';
        cols.push({ label: lab.replace(/\s*\|\s*Precip$/, ''), dates: datesIn(lab), total: /total|36 hrs|48 hrs/i.test(lab),
          precipIn: inches(r[c]), snow: range(r[c + 1]) });
      }
      out.stations[r[1].toLowerCase()] = { zone: r[0], name: r[1], cols };
    }
  }
  return out;
}

/** "YYYY-MM-DD" → "MM-DD" */
const md = ymd => ymd.slice(5);

/**
 * NWAC numbers for one of our zones on a given day.
 * accumulation: the column ending on that day ("Night + Day" preferred, else "Day only").
 */
export function nwacWeatherFor(mwf, nwacZone, station, ymd) {
  if (!mwf) return null;
  const d = md(ymd);
  const z = mwf.zones[nwacZone.toLowerCase()];
  const st = station ? mwf.stations[station.toLowerCase()] : null;
  let snow = null, precipIn = null, snowLabel = null;
  if (st) {
    const cands = st.cols.filter(c => !c.total && c.dates[c.dates.length - 1] === d);
    const pick = cands.find(c => c.dates.length > 1 || /night/i.test(c.label)) || cands[0];
    if (pick && pick.snow) { snow = pick.snow; precipIn = pick.precipIn; snowLabel = pick.label; }
  }
  const isNight = x => /night/i.test(x.label.split('|')[0]);
  const dayCols = arr => (arr || []).filter(x => x.dates.includes(d) && !isNight(x));
  // Snow level also matters the night before (that's when the snow you ski on falls).
  const prev = md(new Date(Date.parse(ymd + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10));
  const accumCols = arr => (arr || []).filter(x => (x.dates.includes(d) && !isNight(x)) || (x.dates.includes(prev) && isNight(x)));
  const sl = accumCols(z?.snowLevel).filter(x => x.kind === 'snow');
  const fl = dayCols(z?.snowLevel).filter(x => x.kind === 'freezing');
  const wind = dayCols(z?.wind);
  const sens = (z?.sensible || []).filter(x => x.dates.includes(d));
  if (!snow && !sl.length && !fl.length && !wind.length && !sens.length) return null;
  return {
    snow, snowMid: snow ? Math.round((snow[0] + snow[1]) / 2 * 10) / 10 : null, precipIn, snowLabel,
    snowLevelMaxFt: sl.length ? Math.max(...sl.map(x => x.ft)) : null,
    freezingMaxFt: fl.length ? Math.max(...fl.map(x => x.ft)) : null,
    windHiMph: wind.length ? Math.max(...wind.map(x => x.hi)) : null,
    windDir: (wind.slice().sort((a, b) => b.hi - a.hi).find(x => /^[NSEW]{1,3}$/i.test(x.dir)) || {}).dir || null,
    wind: wind.map(x => `${x.label.split('|').slice(-1)[0].trim()} ${x.dir} ${x.lo}–${x.hi} mph ${x.word}`.trim()),
    sensible: sens.map(x => x.text),
  };
}
