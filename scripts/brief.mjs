// Big-picture weather summary without AI, in Chinese and English. It reads the whole region, not zone
// by zone: storm cycles and dry spells over the next week (models) and the week after (ensembles), how
// heavy or light the snow is and whether it stacks right-side up, freezing level and rain at skiing
// elevation, wind, today's surface, the best window, and the pattern words of the NWAC mountain weather
// synopsis and the NWS Seattle forecast discussion.

const WD_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const wd = date => new Date(date + 'T12:00:00Z').getUTCDay();
const md = date => `${+date.slice(5, 7)}/${+date.slice(8, 10)}`;
export const dayZh = date => `${WD_ZH[wd(date)]}（${md(date)}）`;
export const dayEn = date => `${WD_EN[wd(date)]} ${md(date)}`;
const spanZh = (a, b) => (a === b ? WD_ZH[wd(a)] : `${WD_ZH[wd(a)]}到${WD_ZH[wd(b)]}`);
const spanEn = (a, b) => (a === b ? WD_EN[wd(a)] : `${WD_EN[wd(a)]}–${WD_EN[wd(b)]}`);
export const short = n => /^(White|Washington) Pass$/.test(n) ? n : n.replace(/^Mt Rainier · /, '').replace(/^Mt /, '').replace(/ (Pass|Ridge)$/, '');
const ft = v => Math.round(v / 100) * 100;
const fmt = v => ft(v).toLocaleString('en-US');
const med = a => { const v = a.filter(x => x != null).sort((x, y) => x - y); return v.length ? v[v.length >> 1] : null; };

/** Sections of an NWS AFD: .SYNOPSIS, .KEY MESSAGES, .SHORT TERM ... (text until "&&"). */
export function afdSections(text) {
  const out = {};
  if (!text) return out;
  const re = /^\.([A-Z][A-Z /]+?)\.\.\.([\s\S]*?)(?=^&&|^\.[A-Z][A-Z /]+?\.\.\.)/gm;
  let m;
  while ((m = re.exec(text))) {
    const k = m[1].split('/')[0].trim();
    if (!out[k]) out[k] = m[2].replace(/\s+/g, ' ').trim();
  }
  return out;
}

const WHEN = { sunday: ['周日', 'on Sunday'], monday: ['周一', 'on Monday'], tuesday: ['周二', 'on Tuesday'], wednesday: ['周三', 'on Wednesday'],
  thursday: ['周四', 'on Thursday'], friday: ['周五', 'on Friday'], saturday: ['周六', 'on Saturday'], tonight: ['今晚', 'tonight'],
  today: ['今天', 'today'], tomorrow: ['明天', 'tomorrow'], weekend: ['周末', 'over the weekend'], 'early next week': ['下周初', 'early next week'], 'next week': ['下周', 'next week'] };
const when = s => {
  const m = s.toLowerCase().match(/\b(early next week|next week|weekend|tonight|today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  return m ? WHEN[m[1]] : ['', ''];
};

// [pattern, id, zh, en] — {w} is when, {n} a height in feet.
const RULES = [
  [/atmospheric river/i, 'ar', '{w}大气河，降水多、雪线高', 'an atmospheric river {w} (lots of moisture, high snow levels)'],
  [/convergence zone/i, 'pscz', '{w}可能有汇聚带，局地雪多', 'a possible convergence zone {w} (locally heavier snow)'],
  [/(?:snow levels?|freezing levels?)[^.]{0,60}?(?:ris(?:e|ing)|climb(?:ing)?|jump(?:ing)?)[^.]{0,40}?(\d{1,2},?\d{3})/i, 'up', '{w}雪线升到约 {n} ft', 'snow levels rising to about {n} ft {w}'],
  [/(?:snow levels?|freezing levels?)[^.]{0,60}?(?:fall(?:ing)?|drop(?:ping)?|lower(?:ing)?)[^.]{0,40}?(\d{1,2},?\d{3})/i, 'down', '{w}雪线降到约 {n} ft', 'snow levels falling to about {n} ft {w}'],
  [/cold front|frontal (?:system|feature|band)/i, 'front', '{w}锋面过境', 'a front {w}'],
  [/heavy (?:mountain )?snow|winter storm warning/i, 'heavy', '{w}有大雪', 'heavy snow {w}'],
  [/(?:strong|gusty|high) winds?|wind advisory/i, 'wind', '{w}风大', 'strong wind {w}'],
  [/(?:valley|temperature) inversion/i, 'inv', '{w}逆温（山谷冷、山脊暖）', 'an inversion {w} (cold valleys, mild ridges)'],
  [/(?:ridge|high pressure)[^.]{0,30}(?:build|develop|settle|return)/i, 'high', '{w}高压转干', 'high pressure and drying {w}'],
  [/zonal flow/i, 'zonal', '{w}纬向气流，系统接连不断', 'zonal flow {w} with one system after another'],
  [/trough/i, 'trough', '{w}低槽转冷', 'a cooler trough {w}'],
  [/freezing rain/i, 'fzra', '{w}可能有冻雨', 'possible freezing rain {w}'],
  [/(?:warm front|warming trend|much warmer|well above normal)/i, 'warm', '{w}明显升温', 'a warm-up {w}'],
];

/** Pattern points from English forecast text → [{id, zh, en}] in order, one per id. */
export function keyPoints(text, max = 6) {
  if (!text) return [];
  const out = [];
  for (const s of text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/)) {
    for (const [re, id, zh, en] of RULES) {
      const m = s.match(re);
      if (!m || out.some(o => o.id === id)) continue;
      const [wz, we] = when(s);
      const n = m[1] ? fmt(Number(m[1].replace(',', ''))) : '';
      out.push({ id, zh: zh.replace('{w}', wz).replace('{n}', n), en: en.replace('{w}', we).replace(' {w}', '').replace('{n}', n).replace(/\s+/g, ' ').trim() });
    }
    if (out.length >= max) break;
  }
  return out.slice(0, max);
}

const slrZh = r => (r < 8 ? '湿重' : r < 11 ? '偏重' : r < 14 ? '中等' : r < 17 ? '轻' : '很轻');
const slrEn = r => (r < 8 ? 'wet and heavy' : r < 11 ? 'dense' : r < 14 ? 'average' : r < 17 ? 'light' : 'very light');

/** Regional numbers for one forecast day across zones (skiing elevation). */
function regionDay(zones, i) {
  const rows = zones.map(z => ({ z, d: z.days[i], w: z.days[i]?.wx || {} })).filter(r => r.d);
  if (!rows.length) return null;
  const snow = rows.map(r => r.w.snowIn ?? r.w.ens?.snow?.p50).filter(v => v != null);
  return {
    date: rows[0].d.date, i,
    snow: med(snow), snowMax: snow.length ? Math.max(...snow) : null,
    top: rows.filter(r => (r.w.snowIn ?? 0) > 0).sort((a, b) => b.w.snowIn - a.w.snowIn).slice(0, 2).map(r => short(r.z.name)),
    slr: med(rows.map(r => r.w.bands?.ski?.slr ?? r.w.slr ?? r.w.ens?.slr)),
    fzl: med(rows.map(r => r.w.fzlFt?.mid)), fzlHi: med(rows.map(r => r.w.fzlFt?.peak ?? r.w.fzlFt?.hi)),
    rainAtSki: rows.filter(r => r.w.bands?.ski?.rainLikely || (r.w.bands?.ski == null && r.w.rainLikely)).map(r => short(r.z.name)),
    gust: med(rows.map(r => r.w.windMph ?? r.w.modelGustMph ?? r.w.gustMaxMph)),
    snowIdx: med(rows.filter(r => !r.d.blocked).map(r => r.d.snow)),
    best: rows.filter(r => !r.d.blocked && r.d.snow != null).sort((a, b) => (b.d.score ?? b.d.snow) - (a.d.score ?? a.d.snow))[0],
  };
}

/** Day (06–18) and night (18–06) across zones: median new snow, the snowiest zone, median freezing level, rain zones. */
function halfDay(zones, date) {
  const out = {};
  for (const k of ['day', 'night']) {
    const h = zones.map(z => ({ z, v: z.halves?.find(x => x.date === date)?.[k] })).filter(x => x.v);
    if (!h.length) continue;
    const snow = h.map(x => x.v.snow).filter(v => v != null);
    out[k] = { snow: med(snow), snowMax: snow.length ? Math.max(...snow) : null, fzl: med(h.map(x => x.v.fzl)), rain: h.filter(x => (x.v.rain ?? 0) >= 0.1).map(x => short(x.z.name)) };
  }
  return out;
}

/** Consecutive days grouped into storm / showers / dry. */
function periods(days) {
  const kind = d => (d.snow >= 4 ? 'storm' : d.snow >= 1 ? 'light' : 'dry');
  const out = [];
  for (const d of days) {
    const k = kind(d);
    const last = out[out.length - 1];
    // Light days inside a storm cycle belong to the storm.
    if (last && (last.kind === k || (last.kind === 'storm' && k === 'light'))) last.days.push(d);
    else out.push({ kind: k, days: [d] });
  }
  return out;
}

/** → { headline:{zh,en}, text:{zh,en}, points:[{src,zh,en}], strip:[{date,snow,slr,fzl,rain}], sources } */
export function weatherBrief(data) {
  const zones = data.zones.filter(z => z.days?.length && (z.region || 'WA') === 'WA'); // the Washington story; OR / BC zones have their own rows
  const n = Math.min(...zones.map(z => z.days.length));
  const days = Array.from({ length: n }, (_, i) => regionDay(zones, i)).filter(Boolean);
  const zh = [], en = [];

  // 1. Today's surface, region-wide.
  const t0 = zones.map(z => ({ z, s: z.days[0].surface })).filter(x => x.s);
  const crusty = t0.filter(x => x.s.crust || /壳|crust/i.test(x.s.label)).map(x => short(x.z.name));
  const fresh = t0.filter(x => (x.s.snow72In ?? 0) >= 6).map(x => short(x.z.name));
  if (t0.length) {
    const most = fresh.length > t0.length / 2, rest = t0.map(x => short(x.z.name)).filter(n => !fresh.includes(n));
    zh.push(`现在：${fresh.length ? `${most ? `多数区域${rest.length ? `（${rest.join('、')} 除外）` : ''}` : fresh.join('、')}近 3 天有 6″ 以上新雪` : '近几天新雪不多，以旧雪面为主'}${crusty.length ? `，${crusty.join('、')}下面有 rain crust 或 melt-freeze crust` : ''}。`);
    en.push(`Now: ${fresh.length ? `${most ? `most zones${rest.length ? ` (not ${rest.join(', ')})` : ''} have` : fresh.join(', ') + ' have'} 6″+ of snow from the last 3 days` : 'little new snow lately, mostly an older surface'}${crusty.length ? `; ${crusty.join(', ')} have a rain or melt-freeze crust underneath` : ''}.`);
  }

  // 2. The week: storm cycles and dry spells.
  const ps = periods(days);
  for (const p of ps) {
    const a = p.days[0].date, b = p.days[p.days.length - 1].date;
    if (p.kind === 'dry') {
      const fz = med(p.days.map(d => d.fzl));
      zh.push(`${spanZh(a, b)}基本无雪${fz != null ? (fz < 3000 ? '，冷' : fz > 5500 ? '，偏暖' : '') : ''}。`);
      en.push(`${spanEn(a, b)}: mostly dry${fz != null ? (fz < 3000 ? ' and cold' : fz > 5500 ? ' and mild' : '') : ''}.`);
      continue;
    }
    // Per-zone totals over the period.
    const tot = zones.map(z => ({ z, v: p.days.reduce((s, d) => s + (z.days[d.i]?.wx?.snowIn ?? 0), 0) })).sort((x, y) => y.v - x.v);
    const lo = Math.round(tot[tot.length - 1].v), hi = Math.round(tot[0].v);
    const most = tot.slice(0, 2).map(x => short(x.z.name));
    const s1 = p.days.find(d => d.slr != null)?.slr, s2 = [...p.days].reverse().find(d => d.slr != null)?.slr;
    const fzHi = Math.max(...p.days.map(d => d.fzlHi ?? 0));
    const rain = [...new Set(p.days.flatMap(d => d.rainAtSki))];
    const windy = p.days.filter(d => (d.gust ?? 0) >= 35).map(d => d.date);
    if (p.kind === 'light') {
      zh.push(`${spanZh(a, b)}零星小雪，累计 ${lo}–${hi}″。`);
      en.push(`${spanEn(a, b)}: light snow, ${lo}–${hi}″ in total.`);
      continue;
    }
    let z1 = `${spanZh(a, b)}${p.days.length >= 3 ? '连续降雪' : '有一场雪'}，累计 ${lo}–${hi}″（${most.join('、')}最多）`;
    let e1 = `${spanEn(a, b)}: ${p.days.length >= 3 ? 'a multi-day storm cycle' : 'a storm'}, ${lo}–${hi}″ in total (most at ${most.join(' and ')})`;
    if (s1 != null && s2 != null) {
      if (s2 - s1 >= 3) { z1 += `，先${slrZh(s1)}后${slrZh(s2)}（约 ${Math.round(s1)}:1 → ${Math.round(s2)}:1，下重上轻，结构好）`; e1 += `, heavy first then lighter (about ${Math.round(s1)}:1 → ${Math.round(s2)}:1, right-side up)`; }
      else if (s1 - s2 >= 3) { z1 += `，先${slrZh(s1)}后${slrZh(s2)}（约 ${Math.round(s1)}:1 → ${Math.round(s2)}:1，上重下轻，注意板状结构）`; e1 += `, light first then heavier (about ${Math.round(s1)}:1 → ${Math.round(s2)}:1, upside-down: watch for slabs)`; }
      else { const r = med(p.days.map(d => d.slr)); z1 += `，SLR 约 ${Math.round(r)}:1（${slrZh(r)}）`; e1 += `, about ${Math.round(r)}:1 (${slrEn(r)})`; }
    }
    if (fzHi) { z1 += `；冻结高度最高约 ${fmt(fzHi)} ft`; e1 += `; freezing level up to about ${fmt(fzHi)} ft`; }
    if (rain.length) { z1 += `，${rain.join('、')}滑雪海拔可能下雨`; e1 += `, rain possible at skiing elevation at ${rain.join(', ')}`; }
    if (windy.length) { z1 += `；${windy.map(d => WD_ZH[wd(d)]).join('、')}风大`; e1 += `; windy ${windy.map(d => WD_EN[wd(d)]).join(', ')}`; }
    zh.push(z1 + '。'); en.push(e1 + '.');
  }

  // 3. Best window: the day with the best typical snow index; name the zone at the top that day.
  const open = days.filter(d => d.snowIdx != null);
  if (open.length) {
    const b = open.reduce((x, y) => (y.snowIdx > x.snowIdx + 2 ? y : x));
    const z = b.best ? short(b.best.z.name) : null;
    zh.push(`雪况最好的窗口看起来是${dayZh(b.date)}${z ? `，${z} 排第一` : ''}。`);
    en.push(`The best snow window looks like ${dayEn(b.date)}${z ? `, with ${z} on top` : ''}.`);
  }

  // 4. Week 2 from the ensembles.
  const wk = zones.map(z => z.weeks?.[1]).filter(Boolean);
  if (wk.length) {
    const p50 = med(wk.map(w => w.p50)), p90 = med(wk.map(w => w.p90)), p10 = med(wk.map(w => w.p10));
    const sig = p50 >= 25 ? ['偏湿，可能有大风暴', 'wet, possibly a big storm'] : p50 >= 10 ? ['有正常的降雪', 'near-normal snow'] : ['偏干', 'on the dry side'];
    zh.push(`第二周集合预报${sig[0]}：各区一周新雪中位数约 ${Math.round(p50)}″（10%–90%：${Math.round(p10)}–${Math.round(p90)}″）。`);
    en.push(`Week 2 (ensembles) looks ${sig[1]}: about ${Math.round(p50)}″ of new snow per zone (10–90%: ${Math.round(p10)}–${Math.round(p90)}″).`);
  }

  // 5. The forecasters' pattern words.
  const pts = [];
  if (data.mwf?.synopsis) for (const p of keyPoints(`${data.mwf.synopsis} ${data.mwf.extended || ''}`, 4)) pts.push({ src: 'NWAC', ...p });
  const sec = afdSections(data.afd?.SEW?.text);
  for (const p of keyPoints([sec['KEY MESSAGES'], sec.SYNOPSIS].filter(Boolean).join(' '), 4)) if (!pts.some(x => x.id === p.id)) pts.push({ src: 'NWS', ...p });
  if (pts.length) {
    zh.push(`预报员（NWAC / NWS）：${pts.slice(0, 5).map(p => p.zh).join('；')}。`);
    en.push(`Forecasters (NWAC / NWS): ${pts.slice(0, 5).map(p => p.en).join('; ')}.`);
  }

  // Headline: the main storm and the best window.
  const storm = ps.find(p => p.kind === 'storm');
  const best = open.length ? open.reduce((x, y) => (y.snowIdx > x.snowIdx + 2 ? y : x)) : null;
  const headline = {
    zh: [storm ? `${spanZh(storm.days[0].date, storm.days[storm.days.length - 1].date)}有雪` : '这周偏干', best ? `${WD_ZH[wd(best.date)]}雪况最好` : ''].filter(Boolean).join('，'),
    en: [storm ? `Snow ${spanEn(storm.days[0].date, storm.days[storm.days.length - 1].date)}` : 'A dry week', best ? `best snow ${WD_EN[wd(best.date)]}` : ''].filter(Boolean).join(', '),
  };

  return {
    headline, text: { zh: zh.join(''), en: en.join(' ') }, points: pts,
    strip: days.map(d => ({ date: d.date, snow: d.snow, snowMax: d.snowMax, slr: d.slr, fzl: d.fzl, rain: d.rainAtSki.length, gust: d.gust, ...halfDay(zones, d.date) })),
    sources: {
      nwac: data.mwf ? { issued: data.mwf.issued, author: data.mwf.author } : null,
      nws: data.afd?.SEW ? { office: 'SEW', issued: data.afd.SEW.issued, synopsis: sec.SYNOPSIS || null } : null,
    },
  };
}
