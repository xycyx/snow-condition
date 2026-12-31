// NWAC weather stations: parses the last-24-hour table that nwac.us/weather/stations/<slug> renders,
// and works out new snow, water equivalent (SWE) and new-snow density for each station.
import { tableGrid } from './nwac-weather.mjs';
import { pacificTime, pacificDate, slrEstimate } from './lib.mjs';

const num = s => {
  const t = String(s ?? '').trim();
  if (!t || t === '–' || t === '-') return null;
  const v = Number(t.replace(/,/g, ''));
  return Number.isFinite(v) ? v : null;
};

/** "Temp °F 3760 '" → { v: 'Temp', unit: '°F', elev: 3760 } */
function parseHead(h) {
  const m = h.match(/^(\S+)\s*(.*?)\s*(\d{3,5})\s*'?$/);
  if (!m) return { v: h.split(' ')[0], unit: '', elev: null };
  return { v: m[1], unit: m[2].trim(), elev: +m[3] };
}

/** "12/15 23:00" (Pacific) → ISO, picking the year so the time is not in the future. */
function parseTime(s, now) {
  const m = s.match(/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})/);
  if (!m) return null;
  let { y } = pacificDate(now);
  let t = pacificTime(y, +m[1], +m[2], +m[3]) + (+m[4]) * 60e3;
  if (t > now.getTime() + 36e5) t = pacificTime(y - 1, +m[1], +m[2], +m[3]) + (+m[4]) * 60e3;
  return t;
}

/** Table HTML → { cols: [{v, unit, elev}], rows: [{t, vals:[]}] } (oldest first). */
export function parseStationPage(html, now = new Date()) {
  const m = html.match(/<table[\s\S]*?<\/table>/i);
  if (!m) return null;
  const g = tableGrid(m[0]);
  const all = [...g.head, ...g.body];
  const headIdx = all.findIndex(r => /^Time/i.test(r[0] || ''));
  if (headIdx < 0) return null;
  const cols = all[headIdx].slice(1).map(parseHead);
  const rows = all.slice(headIdx + 1)
    .map(r => ({ t: parseTime(r[0] || '', now), vals: r.slice(1).map(num) }))
    .filter(r => r.t != null)
    .sort((a, b) => a.t - b.t);
  return { cols, rows };
}

export function densityLabelEn(pct) {
  if (pct == null) return null;
  return pct < 6 ? 'very light powder' : pct < 9 ? 'light' : pct < 12 ? 'average' : pct < 16 ? 'dense' : 'heavy, wet';
}

export function densityLabel(pct) {
  if (pct == null) return null;
  if (pct < 6) return '很轻的粉雪';
  if (pct < 9) return '轻粉';
  if (pct < 12) return '普通';
  if (pct < 16) return '偏重';
  return '重湿雪';
}

/**
 * The 24Sno board with its sensor faults taken out (null). rows: [[tMs, value], ...], oldest first.
 * Faults seen in two weeks of December 2026: runs of 46-47 (Mt Baker, Paradise), 23-26 for up to 14 h (Timberline,
 * Alpental), 31 (Stevens). So: nothing over 30″, and nothing that climbs faster than snow does (6″ in the first
 * hour, 3″ for each further hour since the last good reading, 12″ at most). A one-reading dip that comes
 * straight back is a fault too, not a clearing.
 */
export function cleanBoard(rows) {
  let good = null; // [t, v]
  const out = rows.map(([t, v]) => {
    if (v == null || v < 0 || v > 30) return [t, null];
    if (!good && v > 12) return [t, null]; // nothing to check a high first reading against
    if (good && v - good[1] > Math.min(12, 6 + 3 * Math.max(0, (t - good[0]) / 36e5 - 1))) return [t, null];
    good = [t, v];
    return [t, v];
  });
  const k = out.map((r, i) => (r[1] == null ? -1 : i)).filter(i => i >= 0);
  for (let j = 1; j < k.length - 1; j++) {
    const [p, v, n] = [out[k[j - 1]][1], out[k[j]][1], out[k[j + 1]][1]];
    if (p - v >= 2 && v <= p / 2 && n >= p - 1) out[k[j]][1] = null;
  }
  return out;
}

/**
 * New snow on the board in (t0, t1]: the highest reading less the reading at t0, as you would read it off the
 * station page. When the board was cleared in between (down 2″ or more, to half or less), each stretch counts
 * from its own start. Hourly rises are not summed: the sensor flickers by ±1″, which would add up.
 * rows: cleanBoard output → { snowIn, segs: [[from, to], ...] (the board's readings, one pair per stretch) } or null when the board has no usable
 * reading near t0 or over half its hours are missing.
 */
export function boardSnow(rows, t0, t1) {
  const ok = rows.filter(r => r[1] != null);
  const start = ok.filter(r => r[0] <= t0 && r[0] > t0 - 4 * 36e5).pop() || ok.find(r => r[0] > t0 && r[0] <= t0 + 2 * 36e5);
  if (!start) return null;
  const v = [start, ...ok.filter(r => r[0] > Math.max(t0, start[0]) && r[0] <= t1)];
  if (v.length - 1 < Math.max(1, (t1 - t0) / 36e5 * 0.5)) return null;
  const segs = [];
  let base = start[1], top = base, prev = base;
  for (const [, x] of v.slice(1)) {
    if (prev - x >= 2 && x <= prev / 2) { segs.push([base, top]); base = top = x; }
    top = Math.max(top, x); prev = x;
  }
  segs.push([base, top]);
  return { snowIn: Math.round(segs.reduce((s, [a, b]) => s + b - a, 0) * 10) / 10, segs: segs.filter(([a, b], i) => !i || b > a) };
}

/**
 * New snow hour by hour from a cleaned board, for adding up over days: Map(hour key → inches). An hour counts only
 * what rises above the highest of the last 6 readings since the last clearing, so flicker adds nothing, while
 * snow that falls after the board has settled still counts. Hours without a usable reading are absent.
 */
export function boardHourly(rows) {
  const out = new Map();
  let recent = [], prevT = null;
  for (const [t, v] of rows) {
    if (v == null) continue;
    const k = Math.round(t / 36e5);
    if (!recent.length || t - prevT > 6 * 36e5) recent = [v]; // a fresh start: no gain can be told
    else {
      const p = recent.at(-1), top = Math.max(...recent);
      if (p - v >= 2 && v <= p / 2) { out.set(k, 0); recent = [v]; }
      else { out.set(k, Math.max(0, v - top)); recent = [...recent.slice(-5), v]; }
    }
    prevT = t;
  }
  return out;
}

/** Summarise one station table. */
export function summariseStation(t, board = null) {
  if (!t || !t.rows.length) return null;
  const { cols, rows } = t;
  const idx = (v, pick = 'high') => {
    const c = cols.map((c, i) => ({ ...c, i })).filter(c => c.v === v && rows.some(r => r.vals[c.i] != null));
    if (!c.length) return -1;
    c.sort((a, b) => (pick === 'high' ? (b.elev || 0) - (a.elev || 0) : (a.elev || 0) - (b.elev || 0)));
    return c[0].i;
  };
  const series = i => (i < 0 ? [] : rows.map(r => r.vals[i]));
  const last = a => { for (let k = a.length - 1; k >= 0; k--) if (a[k] != null) return a[k]; return null; };
  const vals = a => a.filter(v => v != null);
  const r1 = v => (v == null ? null : Math.round(v * 10) / 10);

  const tHi = idx('Temp', 'high'), tLo = idx('Temp', 'low');
  const spd = idx('Spd'), gust = idx('Gust'), dir = idx('Dir');
  const pcp = idx('Pcp1');
  // Snow sensors: use the elevation that has the precip gauge when possible.
  const pcpElev = pcp >= 0 ? cols[pcp].elev : null;
  const near = v => {
    const c = cols.map((c, i) => ({ ...c, i })).filter(c => c.v === v && rows.some(r => r.vals[c.i] != null));
    if (!c.length) return -1;
    c.sort((a, b) => Math.abs((a.elev || 0) - (pcpElev || 0)) - Math.abs((b.elev || 0) - (pcpElev || 0)));
    return c[0].i;
  };
  const sno24 = near('24Sno'), depth = near('SnoHt');

  const temps = series(tHi), depths = series(depth), pcps = series(pcp), gusts = series(gust);
  // The board over the last 24 h; `board` is the longer cleaned series when the caller has one.
  const t1 = rows[rows.length - 1].t;
  const brd = board || cleanBoard(rows.map(r => [r.t, sno24 >= 0 ? r.vals[sno24] : null]));
  let snow24In = sno24 >= 0 ? boardSnow(brd, Math.max(t1 - 24 * 36e5, brd[0]?.[0] ?? 0), t1)?.snowIn ?? null : null;
  let snowDerived = false;
  if (snow24In == null && depths.some(v => v != null)) {
    // Snow-depth sensors spike; use the median of the last 3 readings against the 24 h minimum.
    const d = vals(depths);
    const tail = d.slice(-3).sort((a, b) => a - b);
    snow24In = Math.max(0, tail[Math.floor(tail.length / 2)] - Math.min(...d));
    snowDerived = true;
  }
  // More than 30″ in 24 h from a station sensor is almost always a glitch.
  if (snow24In != null && snow24In > 30) snow24In = null;
  const swe24In = pcp >= 0 ? r1(vals(pcps).reduce((s, v) => s + v, 0)) : null;
  // Rain: precipitation in hours when it was above freezing at the gauge.
  let rainIn = null;
  if (pcp >= 0) {
    const tg = (() => {
      const c = cols.map((c, i) => ({ ...c, i })).filter(c => c.v === 'Temp');
      c.sort((a, b) => Math.abs((a.elev || 0) - (pcpElev || 0)) - Math.abs((b.elev || 0) - (pcpElev || 0)));
      return c.length ? c[0].i : -1;
    })();
    rainIn = 0;
    rows.forEach(r => { const p = r.vals[pcp], tt = tg >= 0 ? r.vals[tg] : null; if (p > 0 && tt != null && tt >= 34) rainIn += p; });
    rainIn = r1(rainIn);
  }
  // The board reads to about ±0.5″ and the gauge to 0.01″ (and under-catches blowing snow): with a few inches
  // the ratio is only loosely bounded, so the temperature in the hours it was snowing decides within the bounds.
  let densityPct = null, est = null;
  if (snow24In != null && snow24In >= 2 && swe24In != null && swe24In > 0) {
    const wetT = rows.map((r, k) => (pcps[k] > 0 ? temps[k] : null)).filter(v => v != null);
    est = slrEstimate({ snowIn: snow24In, sweIn: swe24In, tempF: wetT.length ? wetT.reduce((a, b) => a + b, 0) / wetT.length : null, snowRes: 0.5, sweRes: 0.03 });
    if (est && est.slr >= 2.5) densityPct = Math.round((est.src === 'obs' ? swe24In / snow24In * 100 : 100 / est.slr) * 10) / 10; else est = null;
  }
  const elevOf = i => (i >= 0 ? cols[i].elev : null);
  return {
    time: new Date(rows[rows.length - 1].t).toISOString(),
    hours: rows.length,
    tempF: last(temps), tempElev: elevOf(tHi),
    tempMax24F: vals(temps).length ? Math.max(...vals(temps)) : null,
    tempMin24F: vals(temps).length ? Math.min(...vals(temps)) : null,
    tempLowF: tLo !== tHi ? last(series(tLo)) : null, tempLowElev: tLo !== tHi ? elevOf(tLo) : null,
    windMph: last(series(spd)), gustMph: last(gusts), gustMax24Mph: vals(gusts).length ? Math.max(...vals(gusts)) : null,
    windDirDeg: last(series(dir)), windElev: elevOf(spd),
    snow24In, snowDerived, snowElev: elevOf(sno24 >= 0 ? sno24 : depth),
    depthIn: last(depths),
    swe24In, rainIn,
    densityPct, density: densityLabel(densityPct), densityEn: densityLabelEn(densityPct),
    slrSrc: est?.src ?? null, slrRange: est ? [est.lo, est.hi] : null,
    // Compact hourly series: [iso, temp, depth, pcp1, gust, board]. board = the 24Sno new-snow board, which piles up
    // between clearings (a drop = it was cleared), so its hourly rises are new snow without the depth sensor's settling.
    hourly: rows.map((r, k) => [new Date(r.t).toISOString(), temps[k] ?? null, depths[k] ?? null, pcps[k] ?? null, gusts[k] ?? null, sno24 >= 0 ? r.vals[sno24] ?? null : null]),
  };
}
