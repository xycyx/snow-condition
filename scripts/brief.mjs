// Homepage weather paragraph without AI: key points pulled from the NWAC mountain weather synopsis and
// the NWS area forecast discussions (keyword rules, translated to Chinese), plus the numbers the page
// already has (new snow, snow-to-liquid ratio, freezing level) summarised across zones by day.
import { slrWord } from './lib.mjs';

const WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
export const dayName = date => {
  const d = new Date(date + 'T12:00:00Z');
  return `${WD[d.getUTCDay()]}（${d.getUTCMonth() + 1}/${d.getUTCDate()}）`;
};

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

const WDAYS = { sunday: '周日', monday: '周一', tuesday: '周二', wednesday: '周三', thursday: '周四', friday: '周五', saturday: '周六',
  tonight: '今晚', today: '今天', tomorrow: '明天', weekend: '周末', 'early next week': '下周初', 'next week': '下周' };
const when = s => {
  const m = s.toLowerCase().match(/\b(early next week|next week|weekend|tonight|today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  return m ? WDAYS[m[1]] : '';
};

// [pattern, Chinese phrase]. The phrase may use {when} and {n} (a number in feet).
const RULES = [
  [/atmospheric river/i, '{when}有大气河（atmospheric river），降水多、雪线高'],
  [/convergence zone/i, '{when}可能出现汇聚带（convergence zone），局地降雪明显更多'],
  [/(?:snow levels?|freezing levels?)[^.]{0,60}?(?:ris(?:e|ing)|climb(?:ing)?|jump(?:ing)?)[^.]{0,40}?(\d{1,2},?\d{3})/i, '{when}雪线 / 冻结高度升到约 {n} ft'],
  [/(?:snow levels?|freezing levels?)[^.]{0,60}?(?:fall(?:ing)?|drop(?:ping)?|lower(?:ing)?)[^.]{0,40}?(\d{1,2},?\d{3})/i, '{when}雪线 / 冻结高度降到约 {n} ft'],
  [/cold front|frontal (?:system|feature|band)/i, '{when}有锋面过境，带来新一轮山区降雪'],
  [/post-?frontal showers?/i, '锋后阵雪'],
  [/heavy (?:mountain )?snow|winter storm warning/i, '{when}有大雪（注意预警）'],
  [/winter weather advisory/i, '{when}有冬季天气提示（winter weather advisory）'],
  [/(?:strong|gusty|high) winds?|wind advisory/i, '{when}风大'],
  [/(?:valley|temperature) inversion/i, '{when}有逆温：山谷冷、山脊反而暖'],
  [/(?:ridge|high pressure)[^.]{0,30}(?:build|develop|settle|return)/i, '{when}高压控制，转干'],
  [/zonal flow/i, '{when}纬向气流，系统一个接一个'],
  [/trough/i, '{when}低槽过境'],
  [/freezing rain/i, '{when}可能有冻雨'],
  [/(?:warm front|warming trend|much warmer|well above normal)/i, '{when}明显升温'],
  [/(?:cooler|colder) (?:conditions|air mass|weather|trend)|cooling trend/i, '{when}转冷'],
];

/** Chinese key points from English forecast text, in the order they appear. */
const keyOf = zh => zh.replace(/^(今晚|今天|明天|周末|下周初|下周|周[一二三四五六日])/, '');
const short = n => /^(White|Washington) Pass$/.test(n) ? n : n.replace(/^Mt Rainier · /, '').replace(/^Mt /, '').replace(/ (Pass|Ridge)$/, '');

export function keyPoints(text, max = 6) {
  if (!text) return [];
  const sentences = text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/);
  const seen = new Set(), out = [];
  for (const s of sentences) {
    for (const [re, zh] of RULES) {
      const m = s.match(re);
      if (!m) continue;
      const phrase = zh.replace('{when}', when(s)).replace('{n}', m[1] ? Number(m[1].replace(',', '')).toLocaleString('en-US') : '');
      const k = zh + (m[1] || '');
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(phrase);
    }
    if (out.length >= max) break;
  }
  return out.slice(0, max);
}

const med = a => { const v = a.filter(x => x != null).sort((x, y) => x - y); return v.length ? v[v.length >> 1] : null; };
const fmtIn = v => (v < 1 ? '不到 1' : String(Math.round(v)));

/** Per-day numbers across zones → short Chinese sentences. */
export function daySentences(zones, maxDays = 6) {
  const out = [];
  const n = Math.min(maxDays, ...zones.map(z => z.days.length));
  for (let i = 0; i < n; i++) {
    const rows = zones.map(z => ({ z, w: z.days[i].wx || {} }));
    const date = zones[0].days[i].date;
    const snows = rows.map(r => r.w.snowIn).filter(v => v != null);
    if (!snows.length) continue;
    const top = rows.filter(r => r.w.snowIn != null).sort((a, b) => b.w.snowIn - a.w.snowIn);
    const hi = top[0].w.snowIn, mid = med(snows);
    const slr = med(rows.map(r => r.w.slr ?? r.w.ens?.slr));
    const fz = rows.map(r => r.w.fzlFt).filter(Boolean);
    const fzMid = med(fz.map(f => f.mid)), fzHi = fz.length ? Math.max(...fz.map(f => f.hi)) : null;
    const wet = rows.filter(r => r.w.fzlFt && r.w.fzlFt.hi > r.z.baseFt + 500 && (r.w.snowIn ?? 0) >= 1 || r.w.rainLikely).map(r => short(r.z.name));
    let s = `${dayName(date)}：`;
    if (hi < 1) s += '基本无雪';
    else if (hi < 2.5) s += `只有零星小雪（最多约 ${Math.round(hi)}″，${short(top[0].z.name)}）`;
    else {
      const best = top.filter(r => r.w.snowIn >= hi * 0.75).slice(0, 3).map(r => short(r.z.name));
      s += `多数区域新雪 ${fmtIn(mid)}″，${best.join('、')} 最多（约 ${Math.round(hi)}″）`;
      if (slr != null) s += `，雪水比约 ${Math.round(slr)}:1（${slrWord(slr)}）`;
    }
    if (fzMid != null) s += `，冻结高度约 ${fzMid.toLocaleString()} ft${fzHi > fzMid + 1500 ? `（最高 ${fzHi.toLocaleString()}）` : ''}`;
    if (wet.length) s += `；${wet.slice(0, 3).join('、')} 低处可能下雨或湿雪`;
    out.push({ date, text: s + '。', snow: hi });
  }
  return out;
}

/** → { text, points:[{src, zh}], days:[{date,text}], sources } */
export function weatherBrief(data) {
  const pts = [];
  if (data.mwf?.synopsis) for (const zh of keyPoints(`${data.mwf.synopsis} ${data.mwf.extended || ''}`, 4)) pts.push({ src: 'NWAC', zh });
  const sec = afdSections(data.afd?.SEW?.text);
  const nwsText = [sec['KEY MESSAGES'], sec.SYNOPSIS].filter(Boolean).join(' ');
  for (const zh of keyPoints(nwsText, 4)) if (!pts.some(p => keyOf(p.zh) === keyOf(zh))) pts.push({ src: 'NWS', zh });
  const days = daySentences(data.zones);
  // One paragraph: the story from the discussions, then the numbers for the days with something going on.
  const story = pts.slice(0, 7).map(p => p.zh).join('；');
  const busy = days.filter((d, i) => i < 2 || d.snow >= 3);
  const text = [story ? `预报员讨论要点：${story}。` : '', busy.map(d => d.text).join('')].join('');
  return {
    text, points: pts, days,
    sources: {
      nwac: data.mwf ? { issued: data.mwf.issued, author: data.mwf.author } : null,
      nws: data.afd?.SEW ? { office: 'SEW', issued: data.afd.SEW.issued, synopsis: sec.SYNOPSIS || null } : null,
    },
  };
}
