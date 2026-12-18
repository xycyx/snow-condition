// Pure helpers: time windows, NWS grid parsing, WSDOT / Synoptic / NWAC parsing, scoring.
import { windPenalty } from './wind.mjs';
// No network here so everything is unit-testable.

export const TZ = 'America/Los_Angeles';
const HOUR = 3600e3;

// ---------- time ----------

/** UTC offset of Pacific time at `date`, in hours (e.g. -8). */
export function pacificOffset(date) {
  const s = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'shortOffset' })
    .formatToParts(date).find(p => p.type === 'timeZoneName').value; // "GMT-8"
  const m = s.match(/GMT([+-]\d+)(?::(\d+))?/);
  return m ? Number(m[1]) : -8;
}

/** Pacific calendar date {y,m,d} of `date`. */
export function pacificDate(date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric'
  }).formatToParts(date).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day };
}

/** Pacific hour (0-23) of `date`. */
export function pacificHour(date) {
  return +new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(date);
}

/** Pacific date string YYYY-MM-DD of `date` (+ `addDays`). */
export function pacificDay(date, addDays = 0) {
  const { y, m, d } = pacificDate(date);
  return new Date(Date.UTC(y, m - 1, d + addDays)).toISOString().slice(0, 10);
}

/** UTC ms of Pacific local time y-m-d hh:00 (day may overflow; Date handles it). */
export function pacificTime(y, m, d, hh) {
  const guess = Date.UTC(y, m - 1, d, hh);
  return guess - pacificOffset(new Date(guess)) * HOUR;
}

/**
 * Windows for day `i` (0 = today, 1 = tomorrow), Pacific time.
 * tour:  07:00–16:00 that day (when you are out skiing)
 * accum: 16:00 the day before → 12:00 that day (snow that falls before/while you ski)
 */
export function dayWindows(now, i) {
  const { y, m, d } = pacificDate(now);
  const day = d + i;
  return {
    date: new Date(pacificTime(y, m, day, 12)).toISOString().slice(0, 10),
    tour: [pacificTime(y, m, day, 7), pacificTime(y, m, day, 16)],
    accum: [pacificTime(y, m, day - 1, 16), pacificTime(y, m, day, 12)],
  };
}

// ---------- NWS grid ----------

export function parseDuration(s) {
  const m = s.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/);
  if (!m) return 0;
  return ((+(m[1] || 0)) * 24 + (+(m[2] || 0)) + (+(m[3] || 0)) / 60) * HOUR;
}

/** [{start,end,value}] from a grid layer, with units converted by `conv`. */
export function gridSeries(layer, conv = v => v) {
  if (!layer || !Array.isArray(layer.values)) return [];
  return layer.values.map(({ validTime, value }) => {
    const [t, dur] = validTime.split('/');
    const start = Date.parse(t);
    return { start, end: start + parseDuration(dur), value: value == null ? null : conv(value) };
  }).filter(x => x.value != null && !Number.isNaN(x.start));
}

const overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/** Sum of an accumulation layer over [t0,t1], prorated. Returns null if no coverage. */
export function sumOver(series, [t0, t1]) {
  let total = 0, covered = 0;
  for (const s of series) {
    const o = overlap(s.start, s.end, t0, t1);
    if (o > 0) { total += s.value * o / (s.end - s.start); covered += o; }
  }
  return covered ? total : null;
}

/** Values of an instantaneous layer overlapping [t0,t1]. */
export function valuesOver(series, [t0, t1]) {
  return series.filter(s => overlap(s.start, s.end, t0, t1) > 0).map(s => s.value);
}

export const max = a => (a.length ? Math.max(...a) : null);
export const min = a => (a.length ? Math.min(...a) : null);
export const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const r1 = v => (v == null ? null : Math.round(v * 10) / 10);
const r0 = v => (v == null ? null : Math.round(v));

export const conv = {
  mmToIn: v => v / 25.4,
  mToFt: v => v * 3.28084,
  kmhToMph: v => v / 1.609344,
  cToF: v => v * 9 / 5 + 32,
};

/** Summarise NWS grid properties for a day's windows. */
export function summariseGrid(props, win) {
  const snow = gridSeries(props.snowfallAmount, conv.mmToIn);
  const qpf = gridSeries(props.quantitativePrecipitation, conv.mmToIn);
  const level = gridSeries(props.snowLevel, conv.mToFt);
  const gust = gridSeries(props.windGust, conv.kmhToMph);
  const wind = gridSeries(props.windSpeed, conv.kmhToMph);
  const temp = gridSeries(props.temperature, conv.cToF);
  const sky = gridSeries(props.skyCover);
  const pop = gridSeries(props.probabilityOfPrecipitation);
  const both = [win.accum[0], win.tour[1]];
  return {
    snowIn: r1(sumOver(snow, win.accum)),
    tourSnowIn: r1(sumOver(snow, win.tour)),
    precipIn: r1(sumOver(qpf, both)),
    snowLevelMaxFt: r0(max(valuesOver(level, both))),
    snowLevelMinFt: r0(min(valuesOver(level, both))),
    gustMaxMph: r0(max(valuesOver(gust, win.tour))),
    windAvgMph: r0(avg(valuesOver(wind, win.tour))),
    tempMaxF: r0(max(valuesOver(temp, win.tour))),
    tempMinF: r0(min(valuesOver(temp, win.tour))),
    skyAvg: r0(avg(valuesOver(sky, win.tour))),
    popMax: r0(max(valuesOver(pop, win.tour))),
  };
}

/** 6-hour buckets for the next `hours` hours: snowfall (in) and max snow level (ft). */
export function gridOutlook(props, now, hours = 72) {
  const snow = gridSeries(props.snowfallAmount, conv.mmToIn);
  const level = gridSeries(props.snowLevel, conv.mToFt);
  const temp = gridSeries(props.temperature, conv.cToF);
  // Align to Pacific 6h boundaries (0,6,12,18 local).
  const off = pacificOffset(now) * HOUR;
  const start = Math.floor((now.getTime() + off) / (6 * HOUR)) * 6 * HOUR - off;
  const out = [];
  for (let t = start; t < start + hours * HOUR; t += 6 * HOUR) {
    const w = [t, t + 6 * HOUR];
    out.push({
      t: new Date(t).toISOString(),
      snowIn: r1(sumOver(snow, w)),
      snowLevelFt: r0(max(valuesOver(level, w))),
      tempF: r0(avg(valuesOver(temp, w))),
    });
  }
  return out;
}

// ---------- NWAC (avalanche.org) ----------

export const DANGER = ['无', '低', '中等', '显著', '高', '极高'];
export const DANGER_EN = ['none', 'low', 'moderate', 'considerable', 'high', 'extreme'];

export function stripHtml(html) {
  if (!html) return '';
  return String(html)
    .replace(/<\s*(br|\/p|\/li|\/h\d)\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&#\d+;/g, '')
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}

const PROBLEM_ZH = {
  'Wind Slab': 'wind slab', 'Storm Slab': '暴风雪板', 'Persistent Slab': '持久板',
  'Deep Persistent Slab': '深层持久板', 'Loose Wet': 'wet loose 雪', 'Loose Dry': 'dry loose 雪',
  'Wet Slab': 'wet slab', 'Cornice': 'cornice', 'Glide': '滑移',
};

export function parseNwacProduct(p) {
  if (!p || !p.danger) return null;
  const byDay = {};
  for (const d of p.danger) {
    byDay[d.valid_day] = { btl: d.lower, ntl: d.middle, atl: d.upper };
  }
  const problems = (p.forecast_avalanche_problems || [])
    .sort((a, b) => (a.rank || 0) - (b.rank || 0))
    .map(x => {
      const loc = x.location || [];
      const elev = ['lower', 'middle', 'upper'].filter(e => loc.some(l => l.endsWith(' ' + e)));
      return {
        name: x.name,
        zh: PROBLEM_ZH[x.name] || x.name,
        likelihood: x.likelihood,
        size: x.size || [],
        elev,
        aspects: loc,
        discussion: stripHtml(x.discussion).slice(0, 1200),
      };
    });
  return {
    published: p.published_time,
    expires: p.expires_time,
    author: p.author,
    days: byDay,
    problems,
    bottomLine: stripHtml(p.bottom_line),
    media: (p.media || []).filter(m => m?.type === 'image' && (m.url?.medium || m.url?.large)).slice(0, 4)
      .map(m => ({ src: m.url.medium || m.url.large, full: m.url.large || m.url.original || m.url.medium, caption: stripHtml(m.caption).slice(0, 240) || null })),
    discussion: stripHtml(p.hazard_discussion).slice(0, 3000),
  };
}

// ---------- WSDOT ----------

/** "/Date(1700000000000-0800)/" → ISO */
export function wsdotDate(s) {
  const m = String(s || '').match(/\/Date\((\d+)/);
  return m ? new Date(+m[1]).toISOString() : null;
}

export function parsePass(p) {
  const restrictions = [p.RestrictionOne, p.RestrictionTwo]
    .filter(r => r && r.RestrictionText && !/^no restrictions?\.?$/i.test(r.RestrictionText.trim()))
    .map(r => ({ dir: r.TravelDirection, text: r.RestrictionText.trim() }));
  const all = [p.RoadCondition, ...restrictions.map(r => r.text)].join(' ');
  return {
    name: p.MountainPassName,
    road: (p.RoadCondition || '').trim(),
    weather: (p.WeatherCondition || '').trim(),
    tempF: p.TemperatureInFahrenheit ?? null,
    elevFt: p.ElevationInFeet ?? null,
    restrictions,
    closed: /\bclosed\b/i.test(all) && !/lane closed|shoulder closed/i.test(all),
    chains: /chains? (are )?required/i.test(all),
    traction: /traction tires (are )?(advised|required)/i.test(all),
    updated: wsdotDate(p.DateUpdated),
  };
}

const toRad = d => d * Math.PI / 180;
export function km([a, b], [c, d]) {
  const x = Math.sin(toRad(c - a) / 2) ** 2 +
    Math.cos(toRad(a)) * Math.cos(toRad(c)) * Math.sin(toRad(d - b) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}

export function pickCameras(cams, center, radiusKm, limit = 6) {
  return cams
    .filter(c => c.IsActive !== false && c.ImageURL)
    .map(c => {
      const lat = c.CameraLocation?.Latitude ?? c.DisplayLatitude;
      const lon = c.CameraLocation?.Longitude ?? c.DisplayLongitude;
      return { c, dist: lat && lon ? km(center, [lat, lon]) : Infinity };
    })
    .filter(x => x.dist <= radiusKm)
    .sort((a, b) => a.dist - b.dist)
    .slice(0, limit)
    .map(({ c, dist }) => ({
      title: c.Title,
      img: c.ImageURL.replace(/^http:/, 'https:'),
      road: c.CameraLocation?.RoadName || '',
      km: Math.round(dist * 10) / 10,
      source: 'WSDOT',
    }));
}

// ---------- Synoptic (MesoWest) stations ----------

function seriesOf(obs, v) {
  const k = Object.keys(obs).find(k => k.startsWith(v + '_set_'));
  return k ? obs[k] : null;
}

/** Latest value and change over N hours for a station's time series. */
function changeOver(times, vals, hours) {
  if (!vals) return null;
  let last = vals.length - 1;
  while (last >= 0 && vals[last] == null) last--;
  if (last < 0) return null;
  const target = times[last] - hours * HOUR;
  let best = -1;
  for (let i = 0; i <= last; i++) {
    if (vals[i] == null) continue;
    if (Math.abs(times[i] - target) <= 2 * HOUR && (best < 0 || Math.abs(times[i] - target) < Math.abs(times[best] - target))) best = i;
  }
  return best < 0 ? null : vals[last] - vals[best];
}

export function parseSynoptic(json, now = Date.now()) {
  const out = [];
  for (const s of json?.STATION || []) {
    const o = s.OBSERVATIONS || {};
    const times = (o.date_time || []).map(Date.parse);
    if (!times.length) continue;
    const latest = v => {
      const a = seriesOf(o, v);
      if (!a) return null;
      for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return a[i];
      return null;
    };
    const t24 = now - 24 * HOUR;
    const inLast = (v) => {
      const a = seriesOf(o, v);
      return a ? a.filter((x, i) => x != null && times[i] >= t24) : [];
    };
    const depth = seriesOf(o, 'snow_depth');
    const temps = inLast('air_temp');
    // Keep a compact hourly series for charts (last 72 h).
    const hourly = [];
    let lastHour = -Infinity;
    for (let i = 0; i < times.length; i++) {
      if (times[i] - lastHour < 0.9 * HOUR) continue;
      lastHour = times[i];
      hourly.push([
        new Date(times[i]).toISOString(),
        r1(seriesOf(o, 'air_temp')?.[i] ?? null),
        r1(depth?.[i] ?? null),
        r0(seriesOf(o, 'wind_speed')?.[i] ?? null),
        r0(seriesOf(o, 'wind_gust')?.[i] ?? null),
      ]);
    }
    out.push({
      id: s.STID,
      name: s.NAME,
      elevFt: s.ELEVATION ? Math.round(+s.ELEVATION) : null,
      distMi: s.DISTANCE != null ? r1(+s.DISTANCE) : null,
      time: new Date(times[times.length - 1]).toISOString(),
      tempF: r1(latest('air_temp')),
      tempMax24F: r1(max(temps)),
      tempMin24F: r1(min(temps)),
      windMph: r0(latest('wind_speed')),
      gustMph: r0(latest('wind_gust')),
      gustMax24Mph: r0(max(inLast('wind_gust'))),
      windDir: r0(latest('wind_direction')),
      depthIn: r1(latest('snow_depth')),
      depth24In: r1(changeOver(times, depth, 24)),
      depth72In: r1(changeOver(times, depth, 72)),
      hourly,
    });
  }
  return out;
}

// ---------- scoring ----------

export const SAFETY = { '-1': null, 0: 100, 1: 100, 2: 72, 3: 35, 4: 5, 5: 0 };
const PERSISTENT = /persistent/i;
// Safety weights by elevation band: we ski and get exposed mostly near and above treeline.
export const SAFETY_W = { atl: 0.45, ntl: 0.4, btl: 0.15 };
// Avalanche problems only rank days WITHIN a danger level: at most PROBLEM_MAX points off, less than the
// gap between two levels (100 / 72 / 35 / 5), so a Moderate day never scores below a Considerable one.
export const PROBLEM_MAX = 10;
const LIKE_I = { unlikely: 0, possible: 1, likely: 2, 'very likely': 3, certain: 4 };
const BAND_W = { upper: SAFETY_W.atl, middle: SAFETY_W.ntl, lower: SAFETY_W.btl };

/** Points off for one problem: (likelihood + size) × how much of the weighted terrain it covers × type. */
export function problemPoints(p) {
  const like = LIKE_I[String(p.likelihood || '').toLowerCase()] ?? 1;
  const sizes = (p.size || []).map(Number).filter(Number.isFinite);
  const size = sizes.length ? Math.max(...sizes) : 1.5;
  const sizeI = Math.max(0, Math.min(2, size - 1));          // D1 → 0, D2 → 1, D3+ → 2
  const elev = p.elev?.length ? p.elev : ['lower', 'middle', 'upper'];
  const cover = elev.reduce((a, e) => a + (BAND_W[e] || 0), 0); // 0–1, alpine/NTL weigh most
  const aspects = new Set((p.aspects || []).map(l => String(l).split(' ')[0])).size;
  const spread = aspects ? 0.6 + 0.4 * Math.min(8, aspects) / 8 : 1; // few aspects = easier to avoid
  const type = PERSISTENT.test(p.name) ? 1.5 : /loose/i.test(p.name) ? 0.6 : 1;
  return Math.round((1.2 * like + 1.6 * sizeI) * cover * spread * type * 10) / 10;
}

export function interp(x, pts) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x0, y0] = pts[i - 1];
    if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
  }
  return pts[pts.length - 1][1];
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * Score one zone for one day.
 * input: { zone, danger:{btl,ntl,atl}|null, problems:[], wx: summariseGrid() | null,
 *          obsSnow72In: number|null, obs: {name, snow24In, densityPct, rainIn}|null, pass: parsePass()|null, month }
 * Returns { score, verdict, parts:{safety,snow,surface,cover,weather}, reasons:[{t,good}], driveMin }
 */
/** Is the zone's road open on this date? Seasonal closures (SR 20) and day-of-week gates (Paradise). */
export function roadOpen(zone, date) {
  if (!date) return { open: true };
  const [y, m, d] = date.split('-').map(Number);
  const md = m * 100 + d;
  const wc = zone.winterClosure;
  if (wc) {
    const from = +wc.from.replace('-', ''), to = +wc.to.replace('-', '');
    const inside = from > to ? md >= from || md <= to : md >= from && md <= to;
    if (inside) return { open: false, note: wc.note, noteEn: wc.noteEn };
  }
  const sch = zone.roadSchedule;
  if (sch) {
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const hol = sch.holidays && usHoliday(y, m, d);
    if (!sch.openDays.includes(wd) && !hol) return { open: false, note: sch.note, noteEn: sch.noteEn };
    if (hol) return { open: true, note: `${hol[0]}：${sch.holidayNote || '假日开放'}`, noteEn: `${hol[1]}: ${sch.holidayNoteEn || 'open for the holiday'}` };
  }
  return { open: true };
}

/** US federal holidays that matter in ski season (Nov–Apr). → name or null */
export function usHoliday(y, m, d) {
  const nth = (n, wd, mon) => { const first = new Date(Date.UTC(y, mon - 1, 1)).getUTCDay(); return 1 + ((wd - first + 7) % 7) + (n - 1) * 7; };
  const lastMon = mon => { const last = new Date(Date.UTC(y, mon, 0)); return last.getUTCDate() - ((last.getUTCDay() + 6) % 7); };
  if (m === 11 && d === 11) return ['退伍军人节', 'Veterans Day'];
  if (m === 11 && (d === nth(4, 4, 11) || d === nth(4, 4, 11) + 1)) return ['感恩节', 'Thanksgiving'];
  if (m === 12 && d === 25) return ['圣诞节', 'Christmas'];
  if (m === 1 && d === 1) return ['元旦', "New Year's Day"];
  if (m === 1 && d === nth(3, 1, 1)) return ['MLK 纪念日', 'MLK Day'];
  if (m === 2 && d === nth(3, 1, 2)) return ['总统日', "Presidents' Day"];
  if (m === 5 && d === lastMon(5)) return ['阵亡将士纪念日', 'Memorial Day'];
  return null;
}

export const DEPTH_THIN = 30, DEPTH_OK = 60;

// "4 of 9 touring hours in cloud, 2 whiteout" style note for a visibility blend.
const T_HRS = (v, en = false) => en ? `in cloud or heavy snow ${v.poor}% of touring hours${v.whiteout ? `, whiteout ${v.whiteout}%` : ''}, ${v.n} models`
  : `出行时段 ${v.poor}% 的时间在云里或大雪${v.whiteout ? `，${v.whiteout}% whiteout` : ''}，${v.n} 个模型`;

/**
 * Gate status from the NPS road / alert lines (Mount Rainier: Longmire–Paradise). → { closed: Set(dates), note, noteEn }
 * "NOT projected to open tomorrow, Thursday 12-17-2026" closes that date; "Gate closed at Longmire, projected to remain
 * closed" closes the day the page was read (Pacific) when no date is given.
 */
export function npsGate(lines, fetchedIso) {
  const text = (lines || []).join(' \n ');
  const closed = new Set();
  if (!text) return { closed, note: null, noteEn: null };
  const ymd = (m, d, y) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  for (const m of text.matchAll(/not\s+(?:projected|expected|planned)\s+to\s+open[^.\n]*?(\d{1,2})[-/](\d{1,2})[-/](\d{4})/gi)) closed.add(ymd(m[1], m[2], m[3]));
  for (const m of text.matchAll(/(?:will\s+)?remain\s+closed\s+(?:on\s+|through\s+)?(?:\w+day,?\s+)?(\d{1,2})[-/](\d{1,2})[-/](\d{4})/gi)) closed.add(ymd(m[1], m[2], m[3]));
  const gateClosed = /gate\s+(?:is\s+)?closed\s+at\s+Longmire|Longmire\s+to\s+Paradise\s+is\s+closed|Paradise\s+Road\s+Status:\s*Gate\s+closed/i.test(text);
  if (gateClosed && fetchedIso) closed.add(pacificDay(new Date(fetchedIso)));
  if (!closed.size) return { closed, note: null, noteEn: null };
  const ds = [...closed].sort().map(d => d.slice(5).replace('-', '/')).join('、');
  return { closed, note: `NPS：Longmire–Paradise 闸门关闭（${ds} 预计不开）`, noteEn: `NPS: Longmire–Paradise gate closed (not expected to open ${ds.replace(/、/g, ', ')})` };
}

export function scoreZone({ zone, danger, problems = [], wx, surface = null, pass, month, date = null, depthIn = null, depthNewIn = 0, gate = null, stack = null }) {
  const safetyReasons = [], snowReasons = [];
  // Every reason in Chinese (t) and English (en).
  const sayS = (t, good, en = t) => safetyReasons.push({ t, en, good });
  // kind: 'road' (shown in the roads section) or 'wind' (the wind table explains it); others are about the snow.
  let kind;
  const sayN = (t, good, en = t) => snowReasons.push(kind ? { t, en, good, kind } : { t, en, good });
  const DE = DANGER_EN;

  // ---- Safety index: NWAC only. No NWAC rating → no safety index. ----
  let safety = null;
  const btl = danger?.btl, ntl = danger?.ntl, atl = danger?.atl;
  if (danger && btl > 0 && ntl > 0) {
    const a = atl > 0 ? atl : ntl; // no alpine rating (e.g. the Olympics): use near treeline
    safety = SAFETY_W.atl * SAFETY[a] + SAFETY_W.ntl * SAFETY[ntl] + SAFETY_W.btl * SAFETY[btl];
    const pts = problems.map(p => ({ p, v: problemPoints(p) }));
    const off = Math.min(PROBLEM_MAX, pts.reduce((x, q) => x + q.v, 0));
    safety -= off;
    const ELZ = { upper: '林线以上', middle: '林线附近', lower: '林线以下' }, ELE = { upper: 'above', middle: 'near', lower: 'below' };
    const LZ = { unlikely: '不太可能', possible: '可能', likely: '很可能', 'very likely': '非常可能', certain: '几乎肯定' };
    for (const { p, v } of pts.slice(0, 3)) {
      const sz = (p.size || []).length ? `D${p.size.join('–')}` : '';
      sayS(`${p.zh}：${(p.elev || []).map(e => ELZ[e]).join('、') || '各海拔'}，${LZ[String(p.likelihood).toLowerCase()] || p.likelihood || ''}${sz ? '，' + sz : ''}${PERSISTENT.test(p.name) ? '，持久弱层难以预测' : ''}（−${v}）`, false,
        `${p.name}: ${(p.elev || []).map(e => ELE[e]).join('/') || 'all'} treeline, ${p.likelihood || ''}${sz ? ', ' + sz : ''}${PERSISTENT.test(p.name) ? ', persistent: hard to predict' : ''} (−${v})`);
    }
    if (pts.length) sayS(`雪崩问题合计扣 ${Math.round(off)} 分（最多 ${PROBLEM_MAX}，只在同一危险等级内排先后）`, null, `Problems: −${Math.round(off)} in total (at most ${PROBLEM_MAX}; they only rank days within a danger level)`);
    const top = Math.max(btl, ntl, atl || 0);
    if (btl < ntl) sayS(`林线以下${DANGER[btl]}，林线附近${DANGER[ntl]}：林间更稳妥`, btl <= 2, `${DE[btl]} below treeline, ${DE[ntl]} near treeline: trees are the better choice`);
    else sayS(`雪崩危险：林线以下及附近均为${DANGER[ntl]}`, ntl <= 2, `Avalanche danger ${DE[ntl]} below and near treeline`);
    if (atl && atl > ntl) sayS(`高山区${DANGER[atl]}，避开林线以上`, false, `${DE[atl]} in the alpine: stay below treeline`);
    if (top >= 4) sayS('危险等级为高或以上：不建议进入雪崩地形', false, 'High danger or above: stay out of avalanche terrain');
    safety = clamp(safety, 0, 100);
  } else {
    sayS('没有 NWAC 雪崩预报（NWAC 只发今明两天）', null, 'No NWAC avalanche forecast (NWAC covers today and tomorrow only)');
  }
  // Weather signals that raise avalanche danger, useful for days without an NWAC rating.
  if (wx) {
    if ((wx.snowIn ?? 0) >= 12) sayS(`预报新雪 ${wx.snowIn}″：大量新雪负荷，storm slab 风险上升`, false, `${wx.snowIn}″ of new snow forecast: a big load, storm slabs likely`);
    if (wx.rainLikely) sayS('雨落在雪上：湿雪崩风险上升', false, 'Rain on snow: wet avalanches more likely');
  }

  // ---- Snow conditions index: surface + weather on the day, times snowpack depth. Drive time is shown
  // but not scored: how far to go is the user's call. ----
  let surf = null;
  if (surface) {
    surf = surface.score;
    sayN(`雪面：${surface.label}`, surf >= 60 ? true : surf <= 35 ? false : null, `Surface: ${surface.labelEn ?? surface.label}`);
    if (surface.solar && surface.solar.score < surface.shaded.score - 10) sayN(`向阳坡：${surface.solar.label}`, false, `Sunny aspects: ${surface.solar.labelEn ?? surface.solar.label}`);
    for (const e of surface.evidence) {
      const zh = e.zh ?? e;
      sayN(zh, /^NWAC 提到/.test(zh) ? null : /重|雨|壳|crust|湿|吹/i.test(zh) ? false : /轻/.test(zh) ? true : null, e.en ?? zh);
    }
  }
  if (wx) {
    const fc = wx.snowIn ?? 0;
    const src = wx.snowSrc === 'NWAC' && wx.snowRange ? `NWAC 预报新雪 ${wx.snowRange[0]}–${wx.snowRange[1]}″` : `预报新雪约 ${fc}″（${wx.snowSrc || 'NWS'}）`;
    const SRC_EN = { NWAC: 'NWAC', NWS: 'NWS', 模型中位数: 'model median', 集合预报中位数: 'ensemble median' };
    const srcEn = wx.snowSrc === 'NWAC' && wx.snowRange ? `NWAC forecasts ${wx.snowRange[0]}–${wx.snowRange[1]}″` : `About ${fc}″ of new snow (${SRC_EN[wx.snowSrc] || wx.snowSrc || 'NWS'})`;
    if (fc >= 1) sayN(`${src}（前一天傍晚到当天中午）`, true, `${srcEn} (evening before to noon)`);
    if (surf == null) surf = interp(fc, [[0, 30], [2, 45], [4, 60], [6, 72], [10, 85], [16, 95]]);
    else if (surface?.accumIn != null) surf += clamp((fc - surface.accumIn) * 2, -10, 10); // trust NWAC/model blend over one model
    if (wx.rainLikely) { surf -= 15; sayN(`多数模型（${wx.rainModels}）显示滑雪海拔会下雨`, false, `Most models (${wx.rainModels}) show rain at skiing elevation`); }
    if (wx.snowLevelMaxFt != null) {
      const ls = wx.snowLevelSrc === 'NWAC' ? 'NWAC ' : '';
      if (wx.snowLevelMaxFt > zone.topFt) { surf -= 25; sayN(`${ls}雪线最高约 ${wx.snowLevelMaxFt} ft，高于区域顶部：可能下雨`, false, `${ls}snow level up to ${wx.snowLevelMaxFt} ft, above the top of the zone: rain likely`); }
      else if (wx.snowLevelMaxFt > zone.baseFt) { surf -= 8; sayN(`${ls}雪线最高约 ${wx.snowLevelMaxFt} ft：低处可能湿雪或下雨`, false, `${ls}snow level up to ${wx.snowLevelMaxFt} ft: wet snow or rain down low`); }
    }
    if (wx.tempMaxF != null && wx.tempMaxF >= 36 && fc < 1) { surf -= 8; sayN(`白天最高约 ${wx.tempMaxF}°F：雪面会变湿重`, false, `High of ${wx.tempMaxF}°F: the surface will get wet and heavy`); }
    // How light the new snow is (model snow-to-liquid ratio): the same 10″ skis very differently at 8:1 and 16:1.
    if (fc >= 3 && wx.slr != null && !wx.rainLikely) {
      if (wx.slr >= 15) { surf += 5; sayN(`新雪 SLR 约 ${Math.round(wx.slr)}:1：轻`, true, `New snow about ${Math.round(wx.slr)}:1: light`); }
      else if (wx.slr < 9) { surf -= 8; sayN(`新雪 SLR 约 ${Math.round(wx.slr)}:1：湿重`, false, `New snow about ${Math.round(wx.slr)}:1: dense`); }
      else if (wx.slr < 11) surf -= 3;
    }
  }
  // How the recent snow is stacked (scripts/layers.mjs `stacking`, from the density each layer fell at).
  // Upside down (denser snow on lighter) skis grabby and breaks unevenly when it is within a ski's reach;
  // right side up (lighter on denser) is supportable and smooth.
  if (stack && surf != null) {
    if (stack.src === 'NWAC') {
      if (stack.kind === 'upsideDown') { surf -= 8; sayN('NWAC 说雪层 upside down（重雪压在轻雪上）：滑起来发闷、容易卡板', false, 'NWAC describes upside-down layering (dense over light): grabby skiing'); }
      else { surf += 5; sayN('NWAC 说雪层 right side up：好滑', true, 'NWAC describes the snowpack as right side up: smooth skiing'); }
    } else if (stack.kind === 'upsideDown' && stack.depth <= 12) {
      surf -= 8;
      sayN(`upside down：约 ${stack.depth}″ 深处 ${stack.upper}:1 的重雪压在 ${stack.lower}:1 的轻雪上，滑起来发闷、容易卡板`, false,
        `Upside down: ${stack.upper}:1 snow on ${stack.lower}:1 about ${stack.depth}″ down; grabby, uneven skiing`);
    } else if (stack.kind === 'rightSideUp') {
      surf += 5;
      sayN(`right side up：新雪越下越轻（${stack.upper}:1 落在 ${stack.lower}:1 上），好滑`, true,
        `Right side up: ${stack.upper}:1 on ${stack.lower}:1, the storm got lighter as it went; smooth skiing`);
    }
  }
  if (surf != null) surf = clamp(surf, 0, 110); // the soft ceiling below keeps big days apart instead of all at 100

  let weather = null;
  if (wx) {
    weather = 100;
    const storm = (wx.snowIn ?? 0) >= 4 && !wx.rainLikely;
    const v = wx.vis;
    if (v) {
      // Visibility index (models: in cloud at skiing elevation, heavy or blowing snow, flat light). The models see a
      // grid cell, not the terrain: trees give contrast and somewhere to go, so how much of the loss counts depends
      // on the zone's tree cover at skiing elevation (zone.treeShare, a rough 0–1 judgement; 0.4 if unset). Open
      // alpine terrain like Paradise takes nearly all of it; Stevens or Snoqualmie, with trees to retreat into,
      // about 60 %. Floor 20 in open terrain, 35 with trees.
      const trees = zone.treeShare ?? 0.4;
      weather = Math.max(trees < 0.3 ? 20 : 35, 100 - (100 - v.index) * clamp(0.95 - 0.6 * trees, 0.5, 0.9));
      kind = 'vis';
      const hrs = `${T_HRS(v)}`;
      if (v.level === 'whiteout') sayN(`能见度：whiteout（${hrs}），林线以上难导航；林子里和背风处好些`, false, `Visibility: whiteout (${T_HRS(v, true)}); hard to navigate above treeline, better in the trees and out of the wind`);
      else if (v.level === 'poor') sayN(`能见度差：滑雪海拔多在云里（${hrs}），林子里好些`, false, `Poor visibility: skiing elevation mostly in cloud (${T_HRS(v, true)}); better in the trees`);
      else if (v.level === 'mixed') sayN(`能见度时好时坏（${hrs}）`, null, `Visibility on and off (${T_HRS(v, true)})`);
      else if (v.level === 'flat') sayN('阴天平光，但不在云里', null, 'Overcast, flat light, but below the cloud');
      else sayN('能见度好', true, 'Good visibility');
      if ((v.level === 'whiteout' || v.level === 'poor') && trees < 0.3) sayN('这里林线以上开阔地为主，能见度差时没什么树林可躲', false, 'Mostly open terrain above treeline here: few trees to retreat into when visibility is poor');
      kind = undefined;
    } else if (storm) {
      if (wx.skyAvg != null && wx.skyAvg >= 90) { weather -= 3; sayN('下雪天：平光，树林里能见度更好', null, 'Snowing: flat light, tree skiing sees better'); }
    } else {
      if (wx.skyAvg != null && wx.skyAvg >= 90) { weather -= 10; sayN('全天阴天：能见度和平光可能是问题', false, 'Overcast all day: flat light and visibility may be a problem'); }
      else if (wx.skyAvg != null && wx.skyAvg <= 40) sayN('天气比较晴朗', true, 'Mostly clear');
    }
    if (!storm && wx.popMax != null && wx.popMax >= 80) weather -= 12;
    weather = clamp(weather, 0, 100);
  }

  let driveMin = zone.driveMin;
  let blocked = false;
  kind = 'road';
  const sc = zone.seasonalClosure;
  if (pass?.closed) {
    if (sc) { driveMin = sc.altDriveMin; sayN(sc.note, false, sc.noteEn); }
    else { blocked = true; sayN(`${pass.name}：封路`, false, `${pass.name}: closed`); }
  } else if (!pass && sc && sc.months.includes(month) && !zone.winterClosure) {
    driveMin = sc.altDriveMin;
    sayN(sc.note + '（按季节推测，未取得实时路况）', false, `${sc.noteEn || sc.note} (seasonal guess, no live road data)`);
  }
  if (pass?.chains) { sayN(`${pass.name}：要求雪链`, false, `${pass.name}: chains required`); }
  else if (pass?.traction) { sayN(`${pass.name}：建议雪地胎`, null, `${pass.name}: traction tires advised`); }
  const road = roadOpen(zone, date);
  if (gate?.closed?.has(date)) { blocked = true; const md = date.slice(5).replace('-', '/'); sayN(`NPS：Longmire–Paradise 闸门关闭，${md} 预计不开`, false, `NPS: Longmire–Paradise gate closed, not expected to open ${md}`); }
  else if (!road.open) { blocked = true; sayN(road.note, false, road.noteEn); }
  else if (road.note) sayN(road.note, true, road.noteEn);
  if (zone.accessNote) sayN(zone.accessNote, null, zone.accessNoteEn);
  kind = undefined;

  // Coverage: snow depth at the zone's highest station. Thin cover means rocks, brush and open creeks.
  let cover = null;
  if (depthIn != null) {
    // Thresholds, not a slope: under ~30″ at skiing elevation it really doesn't work; past ~60″ more
    // base hardly matters.
    cover = interp(depthIn, [[0, 0], [15, 10], [DEPTH_THIN, 35], [45, 75], [DEPTH_OK, 100]]);
    const thin = depthIn < DEPTH_THIN, ok = depthIn >= DEPTH_OK;
    sayN(`${depthNewIn >= 1 ? `加上预报新雪并扣除沉降（净增约 ${Math.round(depthNewIn)}″），` : depthNewIn <= -1 ? `近期新雪沉降约 ${-Math.round(depthNewIn)}″，` : ''}滑雪海拔积雪约 ${Math.round(depthIn)}″${thin ? `：低于 ${DEPTH_THIN}″，底子太薄，石头树桩多` : ok ? `：超过 ${DEPTH_OK}″，底子够了` : `：${DEPTH_THIN}–${DEPTH_OK}″ 之间，基本能滑但还偏薄`}`, ok ? true : thin ? false : null,
      `${depthNewIn >= 1 ? `With forecast snow, net of settling (+${Math.round(depthNewIn)}″), s` : depthNewIn <= -1 ? `After ${-Math.round(depthNewIn)}″ of settling, s` : 'S'}nowpack about ${Math.round(depthIn)}″ at skiing elevation${thin ? `: under ${DEPTH_THIN}″, too thin, rocks and stumps` : ok ? `: over ${DEPTH_OK}″, base is fine` : `: ${DEPTH_THIN}–${DEPTH_OK}″, skiable but still thin`}`);
  }
  // Low-elevation rain that doesn't reach the skiing elevation: a small note, not a penalty on the score.
  const bb = wx?.bands;
  if (bb?.base?.rainLikely && !bb?.ski?.rainLikely) sayN(`底部（${bb.base.ft} ft）可能下雨，滑雪海拔（${bb.ski.ft} ft）是雪`, null, `Rain possible at the base (${bb.base.ft} ft), snow at skiing elevation (${bb.ski.ft} ft)`);

  // Wind: its own tiered penalty per elevation band (scripts/wind.mjs), taken off the snow index.
  // Without the band model, fall back to NWAC's ridgeline wind and the gust forecasts.
  let wind = null;
  if (wx) {
    const storm = (wx.snowIn ?? 0) >= 4 && !wx.rainLikely;
    let w = wx.wind;
    if (!w?.bands) {
      const gs = [wx.gustMaxMph, wx.modelGustMph].filter(v => v != null);
      const g = gs.length ? Math.max(...gs) : null;
      if (wx.windMph != null || g != null) w = { bands: {
        base: g != null ? { mph: Math.round(g * 0.35), max: Math.round(g * 0.5) } : null,
        ski: g != null ? { mph: Math.round(g * 0.5), max: Math.round(g * 0.65) } : null,
        top: wx.windMph != null ? { mph: Math.round(wx.windMph * 0.8), max: wx.windMph } : null } };
    }
    wind = windPenalty(w, { storm });
    kind = 'wind';
    if (wind) {
      const sk = w.bands.ski, tp = w.bands.top;
      const desc = `滑雪海拔风约 ${sk?.mph ?? '—'}${sk?.max != null ? `（最大 ${sk.max}）` : ''} mph，山脊约 ${tp?.mph ?? '—'}${tp?.max != null ? `（最大 ${tp.max}）` : ''} mph`;
      const descEn = `Wind about ${sk?.mph ?? '—'}${sk?.max != null ? ` (peak ${sk.max})` : ''} mph at skiing elevation, ${tp?.mph ?? '—'}${tp?.max != null ? ` (peak ${tp.max})` : ''} mph on the ridges`;
      const why = wind.from === 'top' ? '山脊风' : '滑雪海拔风', whyEn = wind.from === 'top' ? 'ridge wind' : 'skiing-elevation wind';
      const st = storm && wind.raw ? `（按${why}扣 ${wind.raw}，下雪天减半）` : wind.raw ? `（按${why}）` : '';
      const stEn = storm && wind.raw ? ` (${whyEn} −${wind.raw}, halved on a storm day)` : wind.raw ? ` (${whyEn})` : '';
      if (wind.total >= 12) sayN(`${desc}：风大，扣 ${wind.total} 分${st}，迎风面吹硬、背风面堆积`, false, `${descEn}: windy, −${wind.total}${stEn}; wind-packed windward, loaded lee`);
      else if (wind.total >= 3) sayN(`${desc}：有风，扣 ${wind.total} 分${st}`, false, `${descEn}: breezy, −${wind.total}${stEn}`);
      else sayN(`${desc}：风不大${wind.total ? `，扣 ${wind.total} 分${st}` : ''}`, true, `${descEn}: light${wind.total ? `, −${wind.total}${stEn}` : ''}`);
    }
    kind = undefined;
  }

  let snow = null;
  if (surf != null) {
    // Snowpack depth multiplies rather than adds: fresh snow on a thin base still hits rocks and stumps,
    // so a deep base lifts everything and a thin one drags everything down.
    // Weather counts 30 %, rising to 45 % as it drops below 50: in a real whiteout a perfect surface is hard to use.
    const ww = weather == null ? 0.3 : 0.3 + 0.15 * clamp((50 - weather) / 30, 0, 1);
    const quality = (1 - ww) * surf + ww * (weather ?? 70);
    const raw = quality * (0.4 + 0.6 * (cover ?? 70) / 100) - (wind?.total ?? 0);
    // The surface can reach 110 on big storms; rather than cut at 100 (every big day read 100), scale the top
    // linearly: up to 70 unchanged, 70–110 → 70–100. Linear, so differences between great days stay visible.
    snow = clamp(raw <= 70 ? raw : 70 + (raw - 70) * 0.75, 0, 100);
  }

  // ---- Score = snow conditions only. Safety is reported beside it, never mixed in: how much
  // avalanche risk to accept and where to go is the skier's decision. ----
  let score = snow == null ? null : Math.round(snow);
  let verdict = blocked ? '路不通' : score == null ? '无预报' : score >= 80 ? '推荐' : score >= 65 ? '可以考虑' : score >= 50 ? '谨慎' : '不推荐';
  const r = x => (x == null ? null : Math.round(x));
  return {
    score, verdict, blocked, driveMin, depthIn: depthIn == null ? null : Math.round(depthIn),
    safety: r(safety), snow: r(snow),
    parts: { safety: r(safety), snow: r(snow), surface: r(surf), cover: r(cover), weather: r(weather), wind: wind ? -wind.total : null },
    windPen: wind,
    surface,
    safetyReasons, snowReasons,
    reasons: [...safetyReasons, ...snowReasons],
  };
}

/**
 * Snow-to-liquid ratio (inches of new snow per inch of water) from the wet-bulb temperature (°C)
 * during precipitation. 0 = rain. Strong wind breaks crystals and packs the snow.
 * Roughly: 0 °C → 7:1 (Cascade concrete), −2 → 10:1, −6 → 16:1, −10 → 19:1 (dendrites), colder → smaller crystals again.
 */
export function slrFromTw(tw, gustMph = 0) {
  if (tw == null) return null;
  if (tw > 1) return 0;
  let r;
  if (tw > 0) r = 6;
  else if (tw > -2) r = 7 - tw * 1.5;
  else if (tw > -6) r = 10 + (-tw - 2) * 1.5;
  else if (tw > -12) r = 16 + (-tw - 6) * 0.67;
  else r = 20 - Math.min(5, (-tw - 12) * 0.5);
  if (gustMph > 35) r *= 0.75; else if (gustMph > 25) r *= 0.87;
  return Math.round(r * 10) / 10;
}

/**
 * Snow-to-liquid ratio from a station's new snow and water, allowing for how coarse the sensors are.
 * SNOTEL reads depth to about ±1″ and SWE to 0.1″, so 4″ on 0.2″ could be anything from 10:1 to 50:1.
 * The readings bound the ratio (lo–hi); inside those bounds the ratio expected from the air temperature
 * during the snow decides. A big snowfall gives tight bounds and the measurement wins; a small one leans
 * on the temperature. Returns { slr, lo, hi, src: 'obs' | 'temp' } or null.
 *   snowRes / sweRes: the error of one reading difference (inches).
 */
export function slrEstimate({ snowIn, sweIn, tempF = null, snowRes = 1, sweRes = 0.1 }) {
  if (snowIn == null || sweIn == null || snowIn < 2 || sweIn <= 0) return null;
  const lo = Math.max(0, snowIn - snowRes) / (sweIn + sweRes);
  const hi = (snowIn + snowRes) / Math.max(sweIn - sweRes, sweRes / 2);
  const mid = snowIn / sweIn;
  // Tight bounds (within ±25 % or so): the measurement stands.
  if (hi / lo <= 1.6) return { slr: Math.round(mid * 10) / 10, lo: Math.round(lo), hi: Math.round(hi), src: 'obs' };
  const prior = tempF == null ? 12 : slrFromTw((tempF - 32) * 5 / 9) || 6; // near-saturated air while snowing: T ≈ Tw
  const v = Math.min(hi, Math.max(lo, prior));
  return { slr: Math.round(v * 10) / 10, lo: Math.round(lo), hi: Math.round(Math.min(hi, 60)), src: 'temp' };
}

/** Words for a snow-to-liquid ratio. */
export function slrWord(r) {
  if (r == null) return null;
  if (r < 8) return '湿重';
  if (r < 11) return '偏重';
  if (r < 14) return '中等';
  if (r < 17) return '轻';
  return '很轻（干粉）';
}

/** Elevations that matter for skiing: nobody skis the base. ski = about two thirds of the way up. */
export function zoneBands(z) {
  const r = v => Math.round(v / 100) * 100;
  return { base: z.baseFt, ski: r(z.baseFt + 0.65 * (z.topFt - z.baseFt)), top: z.topFt };
}

/** Where a station sits in a zone's elevation range. */
export function bandOf(z, ft) {
  if (ft == null) return null;
  const f = (ft - z.baseFt) / (z.topFt - z.baseFt);
  return f < 0.3 ? '底部' : f < 0.7 ? '中部' : f <= 1.05 ? '上部' : '高山';
}

/** Per-day summary of one elevation band from the model summaries. */
export function bandDay(list, i, ft) {
  const d = list.map(m => m.days[i]).filter(x => x?.snowIn != null);
  if (!d.length) return null;
  const med = a => { const v = a.filter(x => x != null).sort((x, y) => x - y); return v.length ? v[v.length >> 1] : null; };
  const rains = d.map(x => x.rainIn).filter(v => v != null);
  return { ft, snowIn: med(d.map(x => x.snowIn)), slr: med(d.map(x => x.slr)), rainIn: med(rains), rainy: rains.length ? `${rains.filter(v => v >= 0.1).length}/${rains.length}` : null,
    rainLikely: rains.length >= 3 && rains.filter(v => v >= 0.1).length / rains.length >= 0.5, tempMaxF: med(d.map(x => x.tempMaxF)) };
}

/**
 * Freezing level across models. Each model gives {mid, hi} for the window (middle and highest hour).
 * mid = median of the models' middle values; lo–hi = spread of those middle values between models (not the swing
 * through the day); peak = median of the models' highest hour. With 4+ models, one that sits more than 2,000 ft
 * from all the others is left out and counted in `dropped`.
 */
export function fzlBlend(list) {
  let v = list.filter(f => f?.mid != null);
  if (!v.length) return null;
  let dropped = 0;
  if (v.length >= 4) {
    const keep = v.filter(f => v.some(g => g !== f && Math.abs(g.mid - f.mid) <= 2000));
    dropped = v.length - keep.length;
    if (keep.length >= 3) v = keep; else dropped = 0;
  }
  const m = v.map(f => f.mid).sort((a, b) => a - b), pk = v.map(f => f.hi ?? f.mid).sort((a, b) => a - b);
  const md = a => (a.length % 2 ? a[a.length >> 1] : Math.round((a[a.length / 2 - 1] + a[a.length / 2]) / 200) * 100);
  return { lo: m[0], mid: md(m), hi: m[m.length - 1], peak: md(pk), n: v.length, dropped };
}

/**
 * Visibility across models: median share of touring hours that are poor / whiteout / flat light or worse,
 * a 0–100 index (100 = clear views all day) and a level.
 */
export function visBlend(list) {
  if (!list.length) return null;
  const md = k => { const a = list.map(v => v[k]).sort((x, y) => x - y); return a.length % 2 ? a[a.length >> 1] : Math.round((a[a.length / 2 - 1] + a[a.length / 2]) / 2); };
  const poor = md('poor'), whiteout = md('whiteout'), flat = md('flat');
  const index = Math.round(clamp(100 - 0.5 * poor - 0.35 * whiteout - 0.15 * (flat - poor), 0, 100));
  const level = whiteout >= 50 ? 'whiteout' : poor >= 50 ? 'poor' : poor >= 20 || whiteout >= 20 ? 'mixed' : flat >= 60 ? 'flat' : 'good';
  return { poor, whiteout, flat, index, level, n: list.length };
}

export function blendWx({ nws, nwac, models = [], i }) {
  if (!nws && !nwac && !models.length) return null;
  const vals = [...models.map(m => m.days[i]?.snowIn), nws?.snowIn].filter(v => v != null).sort((a, b) => a - b);
  const med = vals.length ? (vals.length % 2 ? vals[(vals.length - 1) / 2] : (vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2) : null;
  const rains = models.map(m => m.days[i]?.rainIn).filter(v => v != null);
  const gusts = models.map(m => m.days[i]?.gustMaxMph).filter(v => v != null).sort((a, b) => a - b);
  const gustMed = gusts.length ? gusts[Math.floor(gusts.length / 2)] : null;
  const rainy = rains.filter(v => v >= 0.1).length;
  const useNwac = nwac?.snow != null;
  const slrs = models.map(m => m.days[i]?.slr).filter(v => v != null).sort((a, b) => a - b);
  const fz = fzlBlend(models.map(m => m.days[i]?.fzlFt).filter(Boolean));
  return {
    ...(nws || {}),
    nwsSnowIn: nws?.snowIn ?? null,
    nwsSnowLevelMaxFt: nws?.snowLevelMaxFt ?? null,
    snowIn: useNwac ? nwac.snowMid : (med != null ? r1(med) : nws?.snowIn ?? null),
    snowRange: useNwac ? nwac.snow : null,
    snowSrc: useNwac ? 'NWAC' : vals.length > 1 ? '模型中位数' : 'NWS',
    modelMedianIn: med != null ? r1(med) : null,
    modelMinIn: vals.length ? vals[0] : null,
    modelMaxIn: vals.length ? vals[vals.length - 1] : null,
    modelCount: vals.length,
    slr: slrs.length ? slrs[slrs.length >> 1] : null,
    slrRange: slrs.length > 1 ? [slrs[0], slrs[slrs.length - 1]] : null,
    fzlFt: fz,
    cloudPct: (c => (c.length ? c[c.length >> 1] : null))(models.map(m => m.days[i]?.cloudPct).filter(v => v != null).sort((a, b) => a - b)),
    cloudN: models.filter(m => m.days[i]?.cloudPct != null).length,
    vis: visBlend(models.map(m => m.days[i]?.vis).filter(Boolean)),
    rainModels: rains.length ? `${rainy}/${rains.length}` : null,
    rainLikely: rains.length >= 3 && rainy / rains.length >= 0.5,
    snowLevelMaxFt: nwac?.snowLevelMaxFt ?? nws?.snowLevelMaxFt ?? null,
    snowLevelSrc: nwac?.snowLevelMaxFt != null ? 'NWAC' : 'NWS',
    windMph: nwac?.windHiMph ?? null,
    nwacWindDir: nwac?.windDir ?? null,
    modelGustMph: gustMed,
    nwacText: nwac?.sensible || [],
    nwacWind: nwac?.wind || [],
  };
}
