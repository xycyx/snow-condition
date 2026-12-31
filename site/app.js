{
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Chinese for the long NWAC text, from ai/translations.json (made on the owner's computer). id = FNV-1a hash of the
// paragraph, identical to trId() in scripts/translate.mjs. Chinese shown, the English folded beside it.
function trId(s) {
  let h = 0x811c9dc5;
  const t = String(s).trim();
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
/** One paragraph: Chinese when there is a translation (original in a fold), else the English. lead = bold label. */
function trP(s, lead = '') {
  const t = String(s ?? '').trim();
  if (!t) return '';
  const zh = !EN && data.tr ? data.tr[trId(t)] : null;
  const L = lead ? `<b>${lead}</b> ` : '';
  return zh ? `<div class="zh">${L}${esc(zh)} <details class="orig"><summary>EN</summary><span class="en">${esc(t)}</span></details></div>` : `<p class="en">${L}${esc(t)}</p>`;
}
// Explanations fold behind a small ⓘ so the numbers and legends get the attention.
// A live NOAA image with what to look for: this week's note (AI, from the discussions) and how to read the chart.
// A live image, optionally cropped to the part that matters, with our own labels on top (scripts/figs.mjs views).
function figImg(f) {
  const alt = esc(EN ? f.title.en : f.title.zh), v = f.view;
  const img = st => `<img src="${esc(f.url)}" alt="${alt}" loading="lazy" decoding="async"${st ? ` style="${st}"` : ''} onerror="this.closest('figure').remove()">`;
  if (!v) return img('');
  const c = v.crop || { x0: 0, x1: 100, y0: 0, y1: 100 }, cw = c.x1 - c.x0, ch = c.y1 - c.y0;
  const aspect = (cw * v.w) / (ch * v.h);
  const st = `position:absolute;width:${(10000 / cw).toFixed(3)}%;height:${(10000 / ch).toFixed(3)}%;left:${(-100 * c.x0 / cw).toFixed(3)}%;top:${(-100 * c.y0 / ch).toFixed(3)}%;max-height:none;object-fit:fill`;
  const labs = (v.labels || []).filter(l => l.x >= c.x0 && l.x <= c.x1 && l.y >= c.y0 && l.y <= c.y1)
    .map(l => `<span class="flab ${esc(l.kind || 'place')}" style="left:${(100 * (l.x - c.x0) / cw).toFixed(2)}%;top:${(100 * (l.y - c.y0) / ch).toFixed(2)}%">${esc(EN ? l.en : l.zh)}</span>`).join('');
  return `<span class="figcrop" style="aspect-ratio:${aspect.toFixed(4)}">${img(st)}${labs}</span>`;
}
const figHtml = (f, now = '') => `<figure class="wxfig${f.view ? ' lab' : ''}"><a href="${esc(f.url)}" target="_blank" rel="noopener" title="${T('打开完整原图', 'Open the full image')}">${figImg(f)}</a>
  <figcaption><b>${esc(EN ? f.title.en : f.title.zh)}</b>${f.why ? ` · ${esc(EN ? f.why.en : f.why.zh)}` : ''}${now ? `<br>${T('这周看', 'This week, look for')}：${esc(now)}` : ''}
  <details class="more figread"><summary>${T('这张图怎么看', 'How to read this map')}</summary><p>${esc(EN ? f.look.en : f.look.zh)}</p></details>
  <span class="fine">${T('实时图，打开时的最新一张', 'Live image, latest when you open it')} · <a href="${esc(f.page)}" target="_blank" rel="noopener">${esc(f.credit)}</a></span></figcaption></figure>`;
const note = (html, zh = '怎么看', en = 'How to read') => `<details class="note"><summary>ⓘ ${T(zh, en)} ▾</summary><div class="fine">${html}</div></details>`;
const trParas = s => String(s || '').split(/\n+/).map(t => t.trim()).filter(Boolean);
const EN = window.LANG === 'en';
const T = window.T, tx = window.tx;
const R = r => (EN ? r.en ?? r.t : r.t); // a server reason {t, en}
const DANGER = T(['无', '低', '中等', '显著', '高', '极高'], ['none', 'Low', 'Moderate', 'Considerable', 'High', 'Extreme']);
const DCOL = ['var(--d0)', 'var(--d1)', 'var(--d2)', 'var(--d3)', 'var(--d4)', 'var(--d5)'];
const ELEV = T({ lower: '林线以下', middle: '林线附近', upper: '林线以上' }, { lower: 'below treeline', middle: 'near treeline', upper: 'alpine' });
const BANDS3 = T(['林线以上', '林线附近', '林线以下'], ['Alpine', 'Near treeline', 'Below treeline']);
const LIKE = T({ unlikely: '不太可能', possible: '可能', likely: '很可能', 'very likely': '非常可能', certain: '几乎肯定' }, {});
const ASPECTS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const ASP_LBL = T(['北', '东北', '东', '东南', '南', '西南', '西', '西北'], ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);
const WEEK = T(['周日', '周一', '周二', '周三', '周四', '周五', '周六'], ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
const VCOL = { 推荐: 'var(--good)', 可以考虑: 'var(--accent)', 谨慎: '#e0962b', 不推荐: 'var(--bad)', 无预报: 'var(--mute)', 无雪崩预报: 'var(--mute)', 路不通: 'var(--mute)' };
const AGCOL = { good: 'var(--good)', fair: '#c98a1b', poor: 'var(--bad)' };
const V = window.verdict;
// Index → colour (0 red … 100 green).
const icol = v => v == null ? 'var(--mute)' : v >= 75 ? 'var(--good)' : v >= 60 ? 'var(--accent)' : v >= 42 ? '#e0962b' : 'var(--bad)';
const meter = (label, v, sub = '') => `<div class="meter"><span class="ml">${label}</span><span class="mbar"><i style="width:${v ?? 0}%;background:${icol(v)}"></i></span><b style="color:${icol(v)}">${v ?? '—'}</b>${sub ? `<span class="fine">${sub}</span>` : ''}</div>`;
const agree = a => a ? `<span class="ag" style="--c:${AGCOL[a.level]}">${esc(EN ? a.en ?? a.zh : a.zh)}</span>` : '';
// Washington zones make up the home page (rankings, charts, outlook); Oregon and BC zones sit folded under the list.
const isWA = z => (z.region || 'WA') === 'WA';
const CTR = z => ({ AvCan: 'Avalanche Canada' })[z?.nwac?.center] || z?.nwac?.center || 'NWAC';
const waZones = () => data.zones.filter(isWA);
const moreZones = () => data.zones.filter(z => !isWA(z));
const hasSafety = () => waZones().some(z => z.days[day]?.safety != null);

let data = null;
let day = 0, dayPicked = false;
let sort = 'score';
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
sort = store.get('wa-sort', 'score');

const fmtShort = iso => iso ? new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'numeric', day: 'numeric' }) : '—';
const fmtTime = iso => {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(EN ? 'en-US' : 'zh-CN', { timeZone: 'America/Los_Angeles', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
};
const phone = matchMedia('(max-width:700px)');
const wdOf = ymd => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
const fmtDay = ymd => {
  const [, m, d] = ymd.split('-').map(Number);
  return EN ? `${WEEK[wdOf(ymd)]} ${m}/${d}` : `${m}月${d}日 ${WEEK[wdOf(ymd)]}`;
};
const ago = iso => {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 60) return T(`${min} 分钟前`, `${min} min ago`);
  if (min < 48 * 60) return T(`${Math.round(min / 60)} 小时前`, `${Math.round(min / 60)} h ago`);
  return T(`${Math.round(min / 1440)} 天前`, `${Math.round(min / 1440)} days ago`);
};
const fmtDrive = m => {
  const h = Math.floor(m / 60), mm = m % 60;
  return EN ? `${h ? h + ' h ' : ''}${mm ? mm + ' min' : ''}`.trim() : `${h ? h + ' 小时 ' : ''}${mm ? mm + ' 分' : ''}`.trim();
};
const num = (v, unit = '') => (v == null ? '—' : `${v}${unit}`);
const ftx = v => (v == null ? '—' : Number(v).toLocaleString('en-US'));
const short = n => /^(White|Washington) Pass$/.test(n) ? n : n.replace(/^Mt Rainier · /, '').replace(/^Mt /, '').replace(/ (Pass|Ridge)$/, '');

// Danger "pyramid": three bands, alpine on top.
function pyramid(dg, size = 56) {
  const lv = dg ? [dg.atl, dg.ntl, dg.btl] : [null, null, null];
  const h = size, w = size, b = h / 3;
  const hw = y => (w / 2) * (y / h);
  const band = (i, v) => {
    const y0 = i * b, y1 = (i + 1) * b;
    const pts = [[w / 2 - hw(y0), y0], [w / 2 + hw(y0), y0], [w / 2 + hw(y1), y1], [w / 2 - hw(y1), y1]].map(p => p.map(n => n.toFixed(1)).join(',')).join(' ');
    return `<polygon points="${pts}" fill="${v > 0 ? DCOL[v] : DCOL[0]}" stroke="var(--card)" stroke-width="1.5"><title>${BANDS3[i]}: ${v > 0 ? DANGER[v] : T('无评级', 'no rating')}</title></polygon>`;
  };
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(lv.map((v, i) => `${BANDS3[i]} ${v > 0 ? DANGER[v] : '—'}`).join(', '))}">${lv.map((v, i) => band(i, v)).join('')}</svg>`;
}

const dangerText = dg => (dg && dg.ntl > 0 ? `${DANGER[dg.atl]} / ${DANGER[dg.ntl]} / ${DANGER[dg.btl]}` : T('无评级', 'no rating'));

function reasonsHtml(reasons, n = 99) {
  return `<ul class="why">${reasons.slice(0, n).map(r => `<li class="${r.good === true ? 'g' : r.good === false ? 'b' : ''}">${esc(R(r))}</li>`).join('')}</ul>`;
}

function sorted() {
  const zs = waZones().map((z, i) => ({ z, i, d: z.days[day] }));
  if (sort === 'geo') return zs;
  const key = x => x.d.score ?? x.d.snow ?? -1;
  return zs.sort((a, b) => key(b) - key(a));
}

// Start point for drive times: the build's table (OSRM, scaled to the hand-checked Mercer Island times).
let originId = store.get('wa-origin') || null;
const originOf = () => data.drive?.origins?.find(o => o.id === originId) || data.drive?.origins?.[0] || null;
const originName = () => { const o = originOf(); return o ? (EN ? o.name : o.zh || o.name) : data.origin.name; };
/** Drive minutes for a zone on a day from the chosen start (from the build's table). */
function driveFor(z, d) {
  const dm = d?.driveMin;
  const t = data.drive?.min, o = originOf(), base = data.drive?.origins?.[0]?.id;
  if (dm == null || !t || !o) return dm;
  // The base start keeps the day's own value (it allows for closures).
  if (o.id === base) return dm;
  return t[o.id]?.[z.id] ?? null;
}
function renderHeader() {
  setTimeout(stickHeader, 0);
  const age = ago(data.generated);
  const os = data.drive?.origins || [];
  $('#meta').innerHTML = `${esc(T(`数据更新于 ${fmtTime(data.generated)}（${age}）`, `Updated ${fmtTime(data.generated)} (${age})`))} · ${os.length > 1
    ? `<label class="orig">${T('从', 'from')} <select id="origin" aria-label="${T('出发地', 'Start point')}">${os.map(o => `<option value="${esc(o.id)}"${o.id === originOf()?.id ? ' selected' : ''}>${esc(EN ? o.name : o.zh || o.name)}</option>`).join('')}</select> ${T('出发', '')}</label>`
    : esc(T(`从 ${data.origin.name} 出发`, `from ${data.origin.name}`))}`;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  $('#days').innerHTML = data.days.map((d, i) => {
    const rated = waZones().some(z => z.days[i]?.safety != null);
    const [, m, dd] = d.split('-').map(Number);
    return `<button role="tab" data-day="${i}" aria-selected="${i === day}" class="${rated ? '' : 'norate'}" title="${rated ? T('有 NWAC 雪崩预报', 'NWAC avalanche forecast available') : T('只有天气和雪况，没有雪崩预报', 'Weather and snow only, no avalanche forecast')}"><span>${i === 0 && d === today ? T('今天', 'Today') : WEEK[wdOf(d)]}</span><small>${m}/${dd}</small></button>`;
  }).join('');
  for (const b of document.querySelectorAll('#sort button')) b.setAttribute('aria-pressed', String(b.dataset.sort === sort));
  const stale = Date.now() - Date.parse(data.generated) > 9 * 3600e3; // runs every 6 h
  const off = $('#offline');
  if (!navigator.onLine || stale) {
    off.hidden = false;
    off.textContent = !navigator.onLine
      ? T(`离线模式：显示的是 ${fmtTime(data.generated)} 缓存的数据。`, `Offline: showing data cached at ${fmtTime(data.generated)}.`)
      : T(`数据已经 ${age} 没有更新，可能是自动更新暂停了。`, `Data is ${age} old; the 6-hourly update may be paused.`);
  } else off.hidden = true;
}

// Danger as digits, alpine / near treeline / below treeline (NWAC order), each in its danger colour.
const dnum = (dg, big = false) => dg && dg.ntl > 0
  ? `<span class="dnum${big ? ' big' : ''}" title="${esc(T(`林线以上 ${DANGER[dg.atl]} · 林线附近 ${DANGER[dg.ntl]} · 林线以下 ${DANGER[dg.btl]}`, `Alpine ${DANGER[dg.atl]} · Near treeline ${DANGER[dg.ntl]} · Below treeline ${DANGER[dg.btl]}`))}">${[dg.atl, dg.ntl, dg.btl].map(v => `<i style="background:${DCOL[v > 0 ? v : 0]};color:${v === 2 ? '#222' : '#fff'}">${v > 0 ? v : '–'}</i>`).join('')}</span>`
  : `<span class="fine">${T('无评级', 'no rating')}</span>`;
const CLOSED = 'repeating-linear-gradient(135deg,#9aa6b0 0 4px,#c9d1d8 4px 8px)';

// ---- Safety × snow, always two separate axes. Closed zones stay on the chart, greyed. ----
function scatter() {
  const pts = waZones().map(z => ({ z, d: z.days[day] })).filter(p => p.d.safety != null && p.d.snow != null);
  if (!pts.length) return '';
  const sv = pts.map(p => p.d.safety), nv = pts.map(p => p.d.snow);
  const W = 360, H = 320, P = 34;
  // Zoom to the data with a margin; keep at least a 30-point span on each axis.
  const rng = (v, min = 30) => { let a = Math.min(...v) - 8, b = Math.max(...v) + 8; if (b - a < min) { const c = (a + b) / 2; a = c - min / 2; b = c + min / 2; } a = Math.max(0, a); b = Math.min(100, Math.max(b, a + min)); return [Math.floor(a / 5) * 5, Math.ceil(b / 5) * 5]; };
  const [x0, x1] = rng(sv), [y0, y1] = rng(nv);
  const x = v => P + ((v - x0) / (x1 - x0)) * (W - P - 10), y = v => H - P - ((v - y0) / (y1 - y0)) * (H - P - 10);
  const placed = [];
  const dots = pts.sort((a, b) => b.d.snow - a.d.snow).map(({ z, d }) => {
    const cx = x(d.safety), cy = y(d.snow);
    let ly = cy + 4;
    while (placed.some(q => Math.abs(q.x - cx) < 70 && Math.abs(q.y - ly) < 12)) ly += 12;
    placed.push({ x: cx, y: ly });
    const right = cx < W - 100;
    const c = d.blocked ? '#9aa6b0' : VCOL[d.verdict];
    return `<a href="#${esc(z.id)}" class="${d.blocked ? 'closed' : ''}"><circle cx="${cx}" cy="${cy}" r="7" fill="${d.blocked ? 'var(--card)' : c}" stroke="${d.blocked ? c : 'var(--card)'}" stroke-width="2" ${d.blocked ? 'stroke-dasharray="3 2"' : ''}><title>${esc(z.name)}: ${T('安全', 'safety')} ${d.safety} · ${T('雪况', 'snow')} ${d.snow}${d.blocked ? ' · ' + T('路不通', 'road closed') : ''}</title></circle>
      <text x="${right ? cx + 10 : cx - 10}" y="${ly}" text-anchor="${right ? 'start' : 'end'}">${d.blocked ? '🚧 ' : ''}${esc(short(z.name))}</text></a>`;
  }).join('');
  const qx = Math.min(Math.max(60, x0), x1), qy = Math.min(Math.max(65, y0), y1);
  const ticks = (a, b, f) => [a, Math.round((a + b) / 2), b].map(f).join('');
  return `<svg class="scatter" viewBox="0 0 ${W} ${H}" role="img" aria-label="${T('各区域的安全指数和滑雪指数', 'Safety and snow index by zone')}">
    <rect x="${x(qx)}" y="${y(y1)}" width="${x(x1) - x(qx)}" height="${y(qy) - y(y1)}" class="q-good"/>
    ${qx > x0 ? `<line x1="${x(qx)}" y1="${y(y0)}" x2="${x(qx)}" y2="${y(y1)}" class="q"/>` : ''}${qy > y0 ? `<line x1="${x(x0)}" y1="${y(qy)}" x2="${x(x1)}" y2="${y(qy)}" class="q"/>` : ''}
    <line x1="${x(x0)}" y1="${y(y0)}" x2="${x(x1)}" y2="${y(y0)}" class="ax"/><line x1="${x(x0)}" y1="${y(y0)}" x2="${x(x0)}" y2="${y(y1)}" class="ax"/>
    ${ticks(x0, x1, v => `<text x="${x(v)}" y="${y(y0) + 12}" text-anchor="middle" class="tk">${v}</text>`)}
    ${ticks(y0, y1, v => `<text x="${x(x0) - 4}" y="${y(v) + 3}" text-anchor="end" class="tk">${v}</text>`)}
    <text x="${(x(x0) + x(x1)) / 2}" y="${H - 4}" text-anchor="middle" class="al">${T('安全指数 →（只看 NWAC）', 'Safety →  (NWAC only)')}</text>
    <text transform="translate(10 ${(y(y0) + y(y1)) / 2}) rotate(-90)" text-anchor="middle" class="al">${T('滑雪指数 →', 'Ski index →')}</text>
    ${dots}</svg>
    ${note(`${T(`两个指数分开看，不合成总分。坐标只显示 ${x0}–${x1} 和 ${y0}–${y1}，放大差距；绿色区域是安全 ≥ 60 且雪况 ≥ 65。🚧 虚线圈 = 当天路不通。`, `Two separate indices, never combined. Axes zoomed to ${x0}–${x1} and ${y0}–${y1}; green = safety ≥ 60 and snow ≥ 65. 🚧 dashed = road closed that day.`)}`, '图怎么看', 'Reading the chart')}`;
}

function snowRank() {
  const zs = waZones().map(z => ({ z, d: z.days[day] })).filter(p => p.d.snow != null).sort((a, b) => b.d.snow - a.d.snow);
  const lo = Math.max(0, Math.min(...zs.map(p => p.d.snow)) - 10);
  return `<div class="rail"><h3>${T('滑雪指数排名 · NWAC 不预报这一天的 Avy', 'Snow ranking · no NWAC avalanche forecast for this day')}</h3><div class="rank2">${zs.map(({ z, d }) =>
    `<a href="#${esc(z.id)}" class="${d.blocked ? 'closed' : ''}"><span>${d.blocked ? '🚧 ' : ''}${esc(short(z.name))}</span><span class="bar"><i style="width:${Math.max(2, (d.snow - lo) / (100 - lo) * 100)}%;background:${d.blocked ? CLOSED : icol(d.snow)}"></i></span><b>${d.snow}</b></a>`).join('')}</div>
    <p class="fine">${T('🚧 灰色斜纹 = 当天路不通。出发前查当天 NWAC 预报，大量新雪、下雨或升温会提高 Avy 等级。', '🚧 grey hatched = road closed that day. Check the NWAC forecast on the day; heavy snow, rain or warming raise the danger.')}</p></div>`;
}

// Snow-to-liquid ratio: 10:1 means 10″ of snow per 1″ of water (10% density). Higher = lighter.
const SLR_SCALE = [[8, '#c0392b', T('湿重', 'wet')], [11, '#e08e0b', T('偏重', 'dense')], [14, '#8a8f98', T('中等', 'average')], [17, '#3b8bd0', T('轻', 'light')], [99, '#1f4e9c', T('干粉', 'blower')]];
function slrInfo(r) { return r == null ? null : SLR_SCALE.find(([lim]) => r < lim); }
function slrTag(r, small = false) {
  const k = slrInfo(r);
  if (!k) return '—';
  return `<span class="slr" style="--c:${k[1]}">${Math.round(r)}:1</span>${small ? '' : `<br><span class="fine">${k[2]}</span>`}`;
}
function slrLegend() {
  return `<div class="slrlegend">${SLR_SCALE.map(([lim, c, w], i) => `<span style="--c:${c}">${i ? SLR_SCALE[i - 1][0] : '<'}${i ? (lim < 99 ? '–' + lim : '+') : 8}:1 ${w}</span>`).join('')}</div>`;
}
function fzlCell(f, z) {
  if (!f) return '—';
  const cls = f.mid > z.topFt ? 'bad' : (f.peak ?? f.hi) > z.baseFt ? 'warnc' : '';
  return `<b class="${cls}">${ftx(f.mid)}</b><br><span class="fine">${f.lo === f.hi ? '' : `${ftx(f.lo)}–${ftx(f.hi)}`}${f.peak != null ? ` · ${T('最高', 'peak')} ${ftx(f.peak)}` : ''}</span>`;
}

// ---- Top of the page: the big picture ----
function renderPick() {
  const rated = hasSafety();
  const side = rated ? `<div class="rail"><h3>${T('安全 × 滑雪指数', 'Safety × ski index')} · ${esc(fmtDay(data.days[day]))}</h3>${scatter()}</div>` : snowRank();
  const b = data.brief;
  const ai = data.ai?.summary?.weatherBrief;
  if (!b) { $('#pick').innerHTML = `<div class="hero"><div><h2>${T('暂无天气总结', 'No summary yet')}</h2></div></div>${side}`; return; }
  const strip = b.strip || [];
  const halves = strip.some(s => s.day || s.night);
  const H = 96; // bar area height, px
  const tot = s => halves ? (s.day?.snow ?? 0) + (s.night?.snow ?? 0) : s.snow ?? 0;
  const peak = Math.max(4, ...strip.flatMap(s => halves ? [s.day?.snowMax ?? 0, s.night?.snowMax ?? 0] : [s.snowMax ?? 0]));
  const bar = (h, k) => !h ? '<span class="hb"></span>' : `<span class="hb ${k}" title="${k === 'day' ? T('白天 6–18 点', 'day 6 am–6 pm') : T('夜间 18 点–次日 6 点', 'night 6 pm–6 am')}: ${h.snow ?? 0}″${h.fzl != null ? ` · ${T('冻结高度', 'freezing level')} ${ftx(h.fzl)} ft` : ''}${h.rain?.length ? ` · ${T('可能下雨', 'rain possible')}: ${esc(h.rain.join(', '))}` : ''}">
      ${h.rain?.length ? '<span class="rainic" aria-hidden="true">🌧</span>' : ''}<i class="mx" style="height:${(h.snowMax ?? 0) / peak * H}px"></i><i class="md" style="height:${(h.snow ?? 0) / peak * H}px"></i></span>`;
  // Freezing level as one line across the strip, two points a day (day, night), on its own scale (0–8,000 ft).
  const FZMAX = 8000;
  const fzPts = halves ? strip.flatMap((s, i) => [['day', 0.27], ['night', 0.73]].map(([k, x]) => s[k]?.fzl != null ? [i + x, s[k].fzl] : null)).filter(Boolean) : [];
  const yFz = v => (1 - Math.min(FZMAX, v) / FZMAX) * H;
  const curve = fzPts.length > 1 ? `<svg class="fzc" viewBox="0 0 ${strip.length} ${H}" preserveAspectRatio="none" style="height:${H}px" aria-hidden="true">
      <polyline points="${fzPts.map(([x, v]) => `${x},${yFz(v).toFixed(1)}`).join(' ')}" vector-effect="non-scaling-stroke"/></svg>
      <div class="fzlab" style="height:${H}px">${fzPts.map(([x, v], k) => k % 2 ? '' : `<span style="left:${x / strip.length * 100}%;top:${yFz(v)}px">${(v / 1000).toFixed(1)}k</span>`).join('')}</div>` : '';
  const cols = strip.map((s, i) => `<button class="sd${i === day ? ' sel' : ''}" data-day="${i}" title="${esc(fmtDay(s.date))}">
      <span class="sv">${tot(s) >= 0.5 ? Math.round(tot(s)) + '″' : ''}</span>
      <span class="sb" style="height:${H}px">${halves ? bar(s.day, 'day') + bar(s.night, 'night') : bar({ snow: s.snow, snowMax: s.snowMax }, 'day')}</span>
      ${s.slr && s.snow >= 1 ? `<span class="rslr" style="--c:${slrInfo(s.slr)[1]}">${Math.round(s.slr)}:1</span>` : '<span class="rslr">&nbsp;</span>'}
      <span class="dl">${esc(WEEK[wdOf(s.date)])}</span></button>`).join('');
  const A = data.ai?.summary;
  const disc = A?.discussion;
  const head = A?.headline ? (EN ? A.headline.en : A.headline.zh) : (EN ? b.headline.en : b.headline.zh);
  const story = A ? (EN ? A.weatherBriefEn || b.text.en : A.weatherBrief) : (EN ? b.text.en : b.text.zh);
  const pts = (disc?.points?.length ? disc.points : b.points || []).map(p => `<li><span class="fine">${esc(p.src)}</span> ${esc(EN ? p.en : p.zh)}</li>`).join('');
  const F = data.figs, figById = Object.fromEntries([...(F?.main || []), ...(F?.more || [])].map(f => [f.id, f]));
  const usedFig = new Set();
  const lesson = (disc?.lesson || []).map(l => {
    const fid = l.fig === 'wv' && figById.wvp ? 'wvp' : l.fig; // the wide Pacific view replaces the regional one
    const f = fid && !usedFig.has(fid) && figById[fid];
    if (f) usedFig.add(f.id);
    const en = EN && l.bodyEn;
    return `<h4>${esc(en ? l.titleEn : l.title)}</h4><p>${esc(en ? l.bodyEn : l.body)}</p>${f ? figHtml(f, en ? l.figLookEn : l.figLook) : ''}`;
  }).join('');
  // No lesson pointed at an image: the build's own pick (from what the discussions talk about) leads.
  const figTop = usedFig.size ? '' : (F?.main || []).map(f => figHtml(f)).join('');
  const topIds = usedFig.size ? [] : (F?.main || []).map(f => f.id);
  const figMore = Object.values(figById).filter(f => !usedFig.has(f.id) && !topIds.includes(f.id));
  const moreHtml = figMore.length ? `<p class="fine figmore">${T('更多实时天气图', 'More live maps')}：${figMore.map(f => `<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(EN ? f.title.en : f.title.zh)}</a>`).join(' · ')}</p>` : '';
  const src = b.sources || {};
  $('#pick').innerHTML = `<div class="hero big">
      <div>
        <p class="lbl">${T('全州天气 · 大局', 'Statewide weather · the big picture')}</p>
        <h2>${esc(head)}</h2>
        ${(() => { // phones: the first sentences, the rest behind 继续读; wide screens: the whole paragraph
          const sen = String(story || '').match(EN ? /[^.!?]+[.!?]+(\s+|$)|[^.!?]+$/g : /[^。！？]+[。！？]?/g) || [];
          const k = phone.matches ? 2 : 3, head = sen.slice(0, k).join(''), rest = sen.slice(k).join('');
          return `<div class="storybox"><p class="story">${esc(head)}${rest.trim() ? `<span class="storyrest">${EN ? ' ' : ''}${esc(rest)}</span>` : ''}</p>${rest.trim() ? `<button type="button" class="storymore" onclick="this.parentElement.classList.toggle('open')"><span class="op">${T('继续读', 'Read on')} ▾</span><span class="cl">${T('收起', 'Collapse')} ▴</span></button>` : ''}</div>`;
        })()}
        <div class="stripw"><div class="strip" style="--n:${strip.length}" role="group" aria-label="${T('未来 7 天', 'Next 7 days')}">${cols}</div>${curve}</div>
        ${halves ? `<div class="legend mini"><span><i class="lg-day"></i>${T('白天', 'day')}</span><span><i class="lg-night"></i>${T('夜间', 'night')}</span><span><b class="fzk">━</b> ${T('冻结高度', 'freezing level')}</span><span>🌧 ${T('有区域下雨', 'rain somewhere')}</span></div>` : ''}
        <p class="slrnote fine"><b>SLR</b>${T('（雪水比）：1 英寸水能下出几英寸雪，比如 10:1 就是 1″ 水 = 10″ 雪。数字越大雪越轻：15:1 以上是轻粉，Cascades 平均约 10:1，8:1 以下又湿又重。', ' (snow-to-liquid ratio): inches of snow from one inch of water; 10:1 means 1″ of water makes 10″ of snow. Higher is lighter: 15:1 and up is light powder, the Cascades average about 10:1, under 8:1 is wet and heavy.')}</p>
        ${note(`${halves ? T('每天两根柱：<b>白天</b>（6–18 点）和<b class="nt">夜间</b>（18 点–次日 6 点）；顶上是两者合计。深色 = 各区新雪中位数，浅色 = 最多的区域，滑雪海拔。<b class="fzk">橙线</b>：冻结高度（各区中位数，0–8,000 ft，标的是白天的值）。🌧：有区域滑雪海拔可能下雨。彩色小字：SLR。点一天切换。', 'Two bars a day: <b>day</b> (6 am–6 pm) and <b class="nt">night</b> (6 pm–6 am); the number on top is both together. Dark = median new snow across zones, light = the snowiest zone, at skiing elevation. <b class="fzk">Orange line</b>: freezing level (median across zones, 0–8,000 ft; labels are the daytime value). 🌧: rain possible at skiing elevation somewhere. Coloured ratio: snow-to-liquid. Tap a day to switch.') : T('柱子：各区新雪中位数（深色）和最多的区域（浅色），滑雪海拔；彩色：SLR。点一天切换。', 'Bars: median new snow across zones (dark) and the snowiest zone (light), at skiing elevation; colour: snow-to-liquid ratio. Tap a day to switch.')}<span class="slrin"><br><b>SLR</b>${T('（雪水比）：1 英寸水能下出几英寸雪。数字越大雪越轻：15:1 以上是轻粉，Cascades 平均约 10:1，8:1 以下又湿又重。', ' (snow-to-liquid ratio): inches of snow from one inch of water. Higher is lighter: 15:1 and up is light powder, the Cascades average about 10:1, under 8:1 is wet and heavy.')}</span>`, '柱子和橙线怎么看', 'Bars and orange line')}
        ${pts ? `<details class="more disc"><summary>${disc?.points?.length ? T('预报员讨论要点 · 天气系统详解', 'Forecaster discussion · how the weather works') : T('预报员讨论要点（关键词提取）', 'Forecaster discussion points (keywords)')}</summary><ul>${pts}</ul>
          ${lesson || figTop || moreHtml ? `<div class="lesson"><h3>${T('看懂这周的天气', 'Understanding this week’s weather')}${EN && lesson && !disc?.lesson?.some(l => l.bodyEn) ? ' <span class="fine">(in Chinese)</span>' : ''}</h3>${figTop ? `<div class="figs">${figTop}</div>` : ''}${lesson}${moreHtml}</div>` : ''}
          ${src.nws?.synopsis && !lesson ? `<p class="en">NWS Seattle: ${esc(src.nws.synopsis)}</p>` : ''}</details>` : ''}
        <p class="src fine">${A ? `${esc(aiLabel(data.ai))} · ${esc(fmtTime(data.ai.generated))}` : T('按各模型数字和 NWAC / NWS 讨论关键词自动生成', 'Generated from the model numbers and NWAC / NWS discussion keywords')}${src.nwac ? ` · NWAC ${esc(src.nwac.author || '')} ${esc(src.nwac.issued || '')}` : ''}${src.nws ? ` · NWS ${esc(fmtTime(src.nws.issued))}` : ''}</p>
      </div>
    </div>${side}`;
}

function zoneSummary(z, d, rank) {
  const wx = d.wx || {};
  const road = z.pass ? (z.pass.closed ? T('封路', 'closed') : z.pass.chains ? T('需雪链', 'chains') : z.pass.traction ? T('建议雪地胎', 'traction') : T('无限制', 'open')) : null;
  const snowTxt = wx.snowRange ? `${wx.snowRange[0]}–${wx.snowRange[1]}″` : num(wx.snowIn, '″');
  const slr = wx.bands?.ski?.slr ?? wx.slr ?? wx.ens?.slr;
  const gust = Math.max(wx.gustMaxMph ?? -1, wx.modelGustMph ?? -1);
  const kft = ft => ft == null ? '—' : `${(ft / 1000).toFixed(1)}k ft`;
  return `<summary>
    <div class="rank">${rank}</div>
    <div class="pyr">${pyramid(d.danger, 56)}</div>
    <div class="zhead">
      <p class="zname">${esc(z.name)}</p>
      <div class="zsub"><span class="zlong">${esc(tx(z, 'sub'))} · </span>${esc(CTR(z))} ${esc(z.nwac?.zone || '—')} · ${T('滑雪海拔', 'skiing')} ${ftx(z.bands?.ski)} ft</div>
    </div>
    <div class="zfacts">
      ${d.surface ? `<p class="surf">${esc(tx(d.surface, 'label'))}</p>` : ''}
      <div class="facts">
        <span><span class="k">${'Avy'}</span>${dnum(d.danger)}</span>
        <span><span class="k">${T('新雪', 'New')}</span>${snowTxt} ${agree(wx.agree)}</span>
        ${slr != null && (wx.snowIn ?? 0) >= 1 ? `<span><span class="k">SLR</span>${slrTag(slr, true)}</span>` : ''}
        ${wx.fzlFt ? `<span><span class="k">${T('冻结', 'Frz')}</span>${kft(wx.fzlFt.mid)}</span>` : ''}
        ${z.depthIn != null ? `<span><span class="k">base</span>~${z.depthIn}″</span>` : ''}
        <span><span class="k">${wx.windMph != null ? T('山脊风', 'Ridge') : T('阵风', 'Gusts')}</span>${num(wx.windMph ?? (gust < 0 ? null : gust), ' mph')}</span>
        ${(dm => dm != null ? `<span title="${esc(T(`从 ${originName()} 出发`, `from ${originName()}`))}"><span class="k">🚗</span>${Math.floor(dm / 60)}:${String(dm % 60).padStart(2, '0')}</span>` : '')(driveFor(z, d))}
        ${road && road !== T('无限制', 'open') ? `<span><span class="k">${T('山口', 'Pass')}</span>${esc(road)}</span>` : ''}
        ${(() => { const zi = data.roads?.zones?.[z.id]; return day <= 1 && zi && ['ice', 'frost', 'cold'].includes(zi.worst) && Date.now() - Date.parse(data.roads.fetched) < 12 * 3600e3 ? `<span title="${T('WSDOT 路面温度传感器', 'WSDOT pavement sensors')}"><span class="k">🧊</span>${T(`路面 ${Math.round(zi.minSurfF)}°F`, `road ${Math.round(zi.minSurfF)}°F`)}</span>` : ''; })()}
      </div>
    </div>
    <div class="score${d.blocked ? ' closed' : ''}">
      <b>${d.score ?? '—'}</b><span class="chip v-${esc(d.verdict)}">${d.blocked ? '🚧 ' : ''}${esc(V(d.verdict))}</span>
      <span class="two">${T('滑雪指数', 'Ski index')} · <span style="color:${icol(d.safety)}">${T('安全', 'Safety')} ${d.safety ?? '—'}</span></span>
    </div>
    <span class="zhint"><span class="op">${T('点开看详情', 'Tap for details')} ▾</span><span class="cl">${T('收起', 'Collapse')} ▴</span></span>
  </summary>`;
}

// Oregon and BC: one folded line under the Washington list, opened to the same zone rows (not ranked with Washington).
const PNW_NAME = { OR: ['俄勒冈', 'Oregon'], BC: ['BC 省', 'British Columbia'] };
function moreList(open) {
  const zs = moreZones();
  if (!zs.length) return '';
  const regs = [...new Set(zs.map(z => z.region))].map(r => T(...(PNW_NAME[r] || [r, r]))).join(' / ');
  const isOpen = zs.some(z => open.has(z.id)) || store.get('pnw-open') === '1';
  const rows = zs.map(z => ({ z, d: z.days[day] })).sort((a, b) => (b.d?.score ?? b.d?.snow ?? -1) - (a.d?.score ?? a.d?.snow ?? -1));
  return `<details class="pnwmore"${isOpen ? ' open' : ''} ontoggle="localStorage.setItem('pnw-open', this.open ? '1' : '0')"><summary>${T(`${regs}（${zs.length} 区）`, `${regs} (${zs.length} zones)`)}<span class="fine">${zs.map(z => esc(z.name.split(' / ')[0])).join(' · ')} · ${T('不参与上面的华州排名', 'not ranked with Washington above')}</span></summary>
    ${rows.map(({ z, d }) => `<details class="zone${d?.blocked ? ' isclosed' : ''}" id="${esc(z.id)}"${open.has(z.id) ? ' open' : ''}>${zoneSummary(z, d, '')}<div class="detail" data-z="${esc(z.id)}"></div></details>`).join('')}</details>`;
}
function renderList() {
  const open = new Set([...document.querySelectorAll('.zone[open]')].map(e => e.id));
  if (location.hash) open.add(location.hash.slice(1));
  $('#list').innerHTML = sorted().map(({ z, d }, k) =>
    `<details class="zone${d.blocked ? ' isclosed' : ''}" id="${esc(z.id)}"${open.has(z.id) ? ' open' : ''}>${zoneSummary(z, d, sort === 'geo' ? '' : (d.score == null || d.blocked ? '' : k + 1 - sorted().slice(0, k).filter(x => x.d.blocked).length))}<div class="detail" data-z="${esc(z.id)}"></div></details>`).join('')
    + moreList(open);
  for (const el of document.querySelectorAll('.zone[open]')) fillDetail(el);
}

function aspectsOf(p) {
  const set = new Set(p.aspects.map(a => a.split(' ')[0]));
  if (set.size === 8) return T('所有坡向', 'all aspects');
  return ASPECTS.map((a, i) => (set.has(a) ? ASP_LBL[i] : null)).filter(Boolean).join(T('、', ', '));
}

// NWAC-style aspect/elevation rose for one avalanche problem: 8 aspects × 3 rings
// (inner = above treeline, middle = near treeline, outer = below treeline).
const LIKE_N = { unlikely: 1, possible: 2, likely: 3, 'very likely': 4, certain: 5 };
function problemRose(p, size = 112) {
  const set = new Set(p.aspects || []);
  const c = size / 2, R = [c * 0.25, c * 0.5, c * 0.74]; // rings leave room for the N/E/S/W labels outside
  const pt = (deg, r) => [c + r * Math.sin(deg * Math.PI / 180), c - r * Math.cos(deg * Math.PI / 180)];
  const rings = ['upper', 'middle', 'lower'];
  let paths = '';
  rings.forEach((band, k) => {
    const r0 = k ? R[k - 1] : 0, r1 = R[k];
    ASPECTS.forEach((asp, i) => {
      const a0 = i * 45 - 22.5, a1 = i * 45 + 22.5;
      const on = set.has(`${asp} ${band}`);
      const [x1, y1] = pt(a0, r1), [x2, y2] = pt(a1, r1);
      const d = r0 ? (() => { const [x3, y3] = pt(a1, r0), [x4, y4] = pt(a0, r0); return `M${x4},${y4} L${x1},${y1} A${r1},${r1} 0 0 1 ${x2},${y2} L${x3},${y3} A${r0},${r0} 0 0 0 ${x4},${y4}Z`; })()
        : `M${c},${c} L${x1},${y1} A${r1},${r1} 0 0 1 ${x2},${y2}Z`;
      paths += `<path d="${d}" class="${on ? 'on' : 'off'}" stroke="var(--card)" stroke-width="1"><title>${ASP_LBL[i]} · ${ELEV[band]}${on ? '' : T('（不在内）', ' (not included)')}</title></path>`;
    });
  });
  const lbl = ASP_LBL.map((t, i) => { const [x, y] = pt(i * 45, c * 0.88); return i % 2 ? '' : `<text x="${x}" y="${y + 4}" text-anchor="middle" class="tk">${t}</text>`; }).join('');
  return `<svg class="prose" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(aspectsOf(p))}">${paths}${lbl}</svg>`;
}
function likeBar(p) {
  const n = LIKE_N[p.likelihood] || 0;
  return `<span class="like">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;
}

// The forecaster's discussion, readable in place: the first paragraphs open, the rest one tap away.
function discussionBlock(text) {
  const paras = String(text).split(/\n+/).map(t => t.trim()).filter(Boolean);
  const head = [], rest = [];
  let n = 0;
  for (const p of paras) (n < 700 ? head : rest).push(p), n += p.length;
  return `<h4 class="sub">${T('预报员讨论', 'Forecast discussion')}</h4>${head.map(p => trP(p)).join('')}
    ${rest.length ? `<details class="more rd"><summary>${T('继续读', 'Read on')}</summary>${rest.map(p => trP(p)).join('')}</details>` : ''}`;
}

// A problem's discussion: the first paragraph (or about 300 characters) in place, the rest behind 继续读.
// Opening any 继续读 in the avalanche section opens all of them (see the toggle listener below).
function probDiscussion(text) {
  const paras = trParas(text);
  if (!paras.length) return '';
  const head = [], rest = [];
  let n = 0;
  for (const p of paras) ((n < 300 || !head.length) ? head : rest).push(p), n += p.length;
  return `<div class="probdisc">${head.map(x => trP(x)).join('')}
    ${rest.length ? `<details class="more rd"><summary>${T('继续读', 'Read on')}</summary>${rest.map(x => trP(x)).join('')}</details>` : ''}</div>`;
}
document.addEventListener('toggle', e => {
  const t = e.target;
  if (t instanceof HTMLDetailsElement && t.matches('details.rd') && t.open) t.closest('section')?.querySelectorAll('details.rd').forEach(x => { x.open = true; });
}, true);

function avySection(z, d) {
  const n = z.nwac;
  const head = `<h3>${T('安全', 'Safety')} · ${d.safety ?? '—'}</h3>${d.safety == null ? `<p class="mute">${T(`这一天没有 ${CTR(z)} 评级`, `No ${CTR(z)} rating for this day`)}</p>` : ''}${reasonsHtml(d.safetyReasons)}`;
  if (!n) return `<section>${head}<p class="mute">${T(`没有取到 ${CTR(z)} 数据。`, `No ${CTR(z)} data.`)}</p></section>`;
  const figs = z.days.slice(0, 2).map((x, i) => `<figure>${pyramid(x.danger, 44)}<figcaption><b>${esc(fmtDay(data.days[i]))}</b><br>${dnum(x.danger, true)}<br><span class="mute">${T('以上 / 附近 / 以下', 'above / near / below')}</span><br><span class="fine">${esc(dangerText(x.danger))}</span></figcaption></figure>`).join('');
  const probs = n.problems.map(p => `<div class="prob"><div class="probtop">${problemRose(p)}<div>
    <b>${esc(EN ? p.name : p.zh)}</b> ${EN ? '' : `<span class="mute">${esc(p.name)}</span>`}
    <p class="fine" style="margin:4px 0">${T('可能性', 'Likelihood')} ${likeBar(p)} ${esc(LIKE[p.likelihood] || p.likelihood || '')}</p>
    <p class="fine" style="margin:4px 0">${T('规模', 'Size')} ${esc(p.size.join('–') || '—')} · ${esc(p.elev.map(e => ELEV[e]).join(T('、', ', ')) || '—')}</p>
    <p class="fine" style="margin:4px 0">${esc(aspectsOf(p))}</p></div></div>
    ${p.discussion ? probDiscussion(p.discussion) : ''}</div>`).join('');
  return `<section>
    ${head}
    <p class="fine" style="margin-top:12px">${T(`${CTR(z)} 雪崩预报`, `${CTR(z)} avalanche forecast`)}</p>
    <div class="dangers">${figs}</div>
    ${n.travelAdvice ? trP(n.travelAdvice, T('出行建议：', 'Travel advice:')) : ''}
    ${n.bottomLine ? trParas(n.bottomLine).map((x, i) => trP(x, i ? '' : 'Bottom line:')).join('') : `<p class="mute">${T('今天没有发布预报。', 'No forecast issued today.')}</p>`}
    ${probs ? `<div class="probs">${probs}</div>` : ''}
    ${n.discussion ? discussionBlock(n.discussion) : ''}
    ${n.media?.length ? `<p class="fine" style="margin:10px 0 4px">${T('预报附带的照片', 'Photos from the forecast')}</p>${gallery(n.media, p => esc((p.caption || '').slice(0, 140)), true)}` : ''}
    <p class="fine">${n.author ? esc(n.author) + ' · ' : ''}${T('发布', 'issued')} ${esc(fmtTime(n.published))} · ${T('到期', 'expires')} ${esc(fmtTime(n.expires))} · <a href="${esc(n.link)}" target="_blank" rel="noopener">${T('NWAC 原文', 'NWAC forecast')}</a></p>
  </section>`;
}

// Eight aspects as a compass rose. Two continuous colour maps, so aspects differ even when all are dry:
// the warmest effective surface temperature in the last 24 h (air + sun + night-sky radiation on a 35°
// slope) and the sunshine absorbed since the last snowfall. The discrete state (crust, wet…) is marked.
const ASTATE = { dry: T('干雪', 'dry'), warmed: T('稍受热', 'warmed'), moist: T('湿重', 'moist'), wet: T('湿软', 'wet'), crust: T('壳', 'crust') };
const ramp = stops => v => {
  if (v == null) return '#999';
  if (v <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) if (v <= stops[i][0]) {
    const [a, ca] = stops[i - 1], [b, cb] = stops[i], f = (v - a) / (b - a);
    const h = c => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16));
    const [x, y] = [h(ca), h(cb)];
    return `rgb(${x.map((q, k) => Math.round(q + (y[k] - q) * f)).join(',')})`;
  }
  return stops[stops.length - 1][1];
};
const TEFF = [[0, '#1d3f78'], [15, '#2e86c1'], [24, '#8fc9ee'], [30, '#eef3f6'], [33, '#f7d36b'], [37, '#ec8a2c'], [42, '#b03a2e']];
const SUNK = [[0, '#eef3f6'], [0.3, '#fbe7a1'], [1, '#f7c948'], [2, '#ec8a2c'], [4, '#b03a2e']];
const teffCol = ramp(TEFF), sunCol = ramp(SUNK);
// depth(a) → inches: when given, each wedge's length is that depth (full length = DEPTH_FULL″) and its number the depth.
const DEPTH_FULL = 18;
function rose(aspects, metric = 'teff', size = 132, depth = null, wind = null) {
  if (!aspects?.length) return '';
  const c = size / 2, R = c - 16, r0 = 10;
  const pt = (deg, rad) => [c + rad * Math.sin(deg * Math.PI / 180), c - rad * Math.cos(deg * Math.PI / 180)];
  const val = a => metric === 'teff' ? a.tEffMaxF : a.sunKWh;
  const col = a => val(a) == null ? '#999' : metric === 'teff' ? teffCol(val(a)) : val(a) < 0.05 ? '#d6dee5' : sunCol(val(a)); // no sun: grey, not white
  const full = depth ? Math.max(DEPTH_FULL, ...aspects.map(a => depth(a) || 0)) : DEPTH_FULL; // the deepest aspect fills the circle
  const wedges = aspects.map((a, i) => {
    const dep = depth ? depth(a) : null;
    const r = depth ? r0 + 4 + (R - r0 - 4) * Math.min(1, Math.max(0, dep) / full) : R;
    const d = i * 45, [x1, y1] = pt(d - 21, r), [x2, y2] = pt(d + 21, r), [x3, y3] = pt(d + 21, r0), [x4, y4] = pt(d - 21, r0);
    const [lx, ly] = pt(d, R + 11), [vx, vy] = pt(d, depth && r - r0 < 26 ? r + 8 : (r + r0) / 2 + 2);
    const v = depth ? dep : val(a);
    const bad = a.state && a.state !== 'dry';
    // Wind: an arc outside the wedge, orange on lee aspects (loading), grey dashes on windward ones (scoured).
    const wk = wind?.lee?.includes(a.a) ? 'lee' : wind?.windward?.includes(a.a) ? 'ww' : null;
    const [wx1, wy1] = pt(d - 19, R + 3), [wx2, wy2] = pt(d + 19, R + 3);
    const warc = wk ? `<path d="M${wx1},${wy1} A${R + 3},${R + 3} 0 0 1 ${wx2},${wy2}" fill="none" stroke="${wk === 'lee' ? '#e07b1f' : '#8a96a3'}" stroke-width="${wk === 'lee' ? 4 : 3}" ${wk === 'ww' ? 'stroke-dasharray="3 3"' : ''}/>` : '';
    const tv = depth && a.tEffMaxF != null ? Math.round(a.tEffMaxF) : null;
    return `<path d="M${x4},${y4} L${x1},${y1} A${r},${r} 0 0 1 ${x2},${y2} L${x3},${y3} A${r0},${r0} 0 0 0 ${x4},${y4}Z" fill="${col(a)}" stroke="${bad ? '#222' : 'var(--card)'}" stroke-width="${bad ? 2 : 1}"><title>${esc(a.a)}: ${esc(EN ? a.en : a.zh)} · ${T('最高雪面有效温度', 'peak surface temp')} ${a.tEffMaxF ?? '—'}°F · ${T('下雪后吸收日照', 'sun absorbed since snow')} ${a.sunKWh ?? '—'} kWh/m² · ${T('融化', 'melt')} ${a.meltFh} °F·h${depth ? ` · ${T('干的新雪', 'dry new snow')} ~${Math.round(dep)}″` : ''}</title></path>
      ${v != null ? `<text x="${vx}" y="${vy + (tv != null ? -1 : 3)}" text-anchor="middle" class="rv">${depth ? `${wind && (wind.lee.includes(a.a) || wind.windward.includes(a.a)) ? '≈' : ''}${Math.round(v)}″` : metric === 'teff' ? `${Math.round(v)}°` : v < 10 ? v.toFixed(1) : Math.round(v)}</text>` : ''}
      ${tv != null ? `<text x="${vx}" y="${vy + 9}" text-anchor="middle" class="rv rt2">${tv}°</text>` : ''}${warc}
      <text x="${lx}" y="${ly + 3}" text-anchor="middle" class="tk">${a.a}</text>`;
  }).join('');
  const ring = depth ? `<circle cx="${c}" cy="${c}" r="${R}" fill="none" stroke="var(--line)" stroke-dasharray="3 3"/>` : '';
  return `<svg class="rose" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${T('各坡向雪面', 'Surface by aspect')}">${ring}${wedges}</svg>`;
}
function colorbar(stops, unit, fmt = v => v) {
  const a = stops[0][0], b = stops[stops.length - 1][0];
  const g = stops.map(([v, c]) => `${c} ${((v - a) / (b - a) * 100).toFixed(0)}%`).join(',');
  return `<div class="cbar"><i style="background:linear-gradient(90deg,${g})"></i><span>${fmt(a)}</span><span>${fmt(b)}${unit}</span></div>`;
}
// Dry new snow on one aspect: the last 3 days' snow (model, the same figure as the headline), none where the sun has crusted or wetted it since,
// a little settled where it was only warmed. Wind loading is not in it (see the lee aspects in the wind notes).
const dryNew = (s, a) => { const n = s.snow72In ?? s.newIn ?? 0; return a.state === 'dry' ? n : a.state === 'warmed' ? n * 0.85 : 0; };
function roses(s, z, d) {
  if (!s?.aspects) return '';
  const old = s.aspects.every(a => a.tEffMaxF === undefined); // data from before the colour maps
  if (old) return '';
  const states = s.aspects.filter(a => a.state && a.state !== 'dry');
  // Air temperature beside the snow-surface temperatures: measured near the skiing elevation and today's forecast high.
  const tp = day === 0 ? nearSki(z?.nwacStations, z) : null;
  const fcHi = d?.wx?.bands?.ski?.tempMaxF;
  const te = s.aspects.map(a => a.tEffMaxF).filter(v => v != null);
  // Wedge length only when the new snow differs between aspects (sun has wetted some); otherwise one number in the caption.
  // Wind on the snow: today's ridge wind (forecast) strong enough to move snow → lee aspects load, windward ones scour.
  const W = d?.wx?.wind, wMph = Math.max(W?.bands?.top?.mph ?? 0, W?.bands?.ski?.mph ?? 0);
  const ASP = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const wi = ASP.indexOf(W?.ridgeDir);
  const wind = W?.lee?.length && wi >= 0 && wMph >= 15 ? { lee: W.lee, windward: [-1, 0, 1].map(k => ASP[(wi + k + 8) % 8]), mph: wMph, dir: W.ridgeDir } : null;
  // Rough wind redistribution of the new snow: nothing below 17 mph (dry snow starts to drift), then a growing
  // share off the windward aspects (up to 45%), 80% of it landing on the lee ones (the rest sublimates).
  const f = wind ? Math.min(0.45, Math.max(0, (wind.mph - 17) / 40)) : 0;
  const base = s.aspects.map(a => dryNew(s, a));
  const wwMean = f ? s.aspects.reduce((t, a, i) => t + (wind.windward.includes(a.a) ? base[i] : 0), 0) / 3 : 0;
  const dry = s.aspects.map((a, i) => !f ? base[i] : wind.windward.includes(a.a) ? base[i] * (1 - f) : wind.lee.includes(a.a) ? base[i] + wwMean * f * 0.8 : base[i]);
  const varies = Math.max(...dry) - Math.min(...dry) >= 1;
  const air = [tp ? T(`实测 <b>${tp.tempF}°F</b>（${esc(tp.name)} ${ftx(tp.tempElev)} ft，24 小时 ${num(tp.tempMin24F)}–${num(tp.tempMax24F)}°）`, `measured <b>${tp.tempF}°F</b> (${esc(tp.name)} ${ftx(tp.tempElev)} ft, 24 h ${num(tp.tempMin24F)}–${num(tp.tempMax24F)}°)`) : '',
    fcHi != null ? T(`${day === 0 ? '今天' : '这天'}预报最高 <b>${fcHi}°F</b>`, `forecast high <b>${fcHi}°F</b>`) : ''].filter(Boolean);
  return `${air.length ? `<p class="airt"><b>${T('气温', 'Air temperature')}</b> ${air.join(' · ')}</p>` : ''}<div class="aspects">
    <figure>${rose(s.aspects, 'teff', 168, varies ? a => dry[s.aspects.indexOf(a)] : null, wind)}<figcaption>${varies
      ? T(`长度和上数：近 3 天新雪${f ? `，≈ 按风粗估（迎风少约 ${Math.round(f * 100)}%）` : '，晒湿/结壳的坡向变短'} · 下数和颜色：雪面最高温度`, `Length and top: last 3 days’ snow${f ? `, ≈ rough wind shift (windward ~${Math.round(f * 100)}% less)` : ', shorter where sun-wetted or crusted'} · bottom and colour: peak surface temp`)
      : T(`数字和颜色：各坡向雪面最高温度 °F（近 3 天新雪各坡向都约 ${Math.round(dry[0])}″，没算风）`, `Number and colour: peak surface temperature °F by aspect (last 3 days’ snow ~${Math.round(dry[0])}″ on every aspect, wind not counted)`)}${colorbar(TEFF, '°F')}
      ${wind ? `<span class="windkey">${T(`<i class="lee"></i>背风：更厚、wind slab<br><i class="ww"></i>迎风：吹薄、吹硬 <span class="fine">（${dirTxt(wind.dir)}风 ~${wind.mph} mph）</span>`, `<i class="lee"></i>lee: deeper, wind slab<br><i class="ww"></i>windward: thinner, packed <span class="fine">(${wind.dir} ~${wind.mph} mph)</span>`)}</span>` : ''}</figcaption></figure>
    <figure>${rose(s.aspects, 'sun')}<figcaption>${T('下雪后累计吸收的日照（越多越容易晒出 sun crust）', 'Sun absorbed since the snow (more = closer to a sun crust)')}${Math.max(...s.aspects.map(a => a.sunKWh ?? 0)) < 0.1 ? `<br><b>${T('下雪后各坡向都还没怎么晒到太阳。', 'No aspect has had much sun since the snow.')}</b>` : ''}${colorbar(SUNK, ' kWh/m²')}</figcaption></figure>
    <div class="asptxt">
      ${note(`${T('35° 坡。新雪 = 模型算的近 3 天新雪（和上面标题同一个数）；下雪后被晒到湿或结壳的坡向算 0，只晒过一点的打 85 折。风大（山脊风 17 mph 以上）时按风粗估搬运：迎风坡（灰色虚线弧）按风速少 0–45%，其中八成堆到背风坡（橙色弧），带 ≈ 的数字就是这样估的。实际差多少很看地形：小的背风坡、沟槽和山脊下沿可以堆好几倍，迎风坡可能吹到露石头，现场看。有效温度 = 湿球温度 + 日照 + 夜空辐射换算的温度：超过 32°F 一段时间雪就会湿、之后冻成壳；粗黑边 = 已经不是干雪。', '35° slopes. Dry new snow = the model’s new snow of the last 3 days (the headline figure); 0 on aspects the sun has wetted or crusted since the snow, 85% where only warmed a little. Wind transport is not included: lee aspects (listed in the wind notes) will be deeper, windward ones thinner. Effective temperature = wet bulb + sun + sky radiation as degrees: above 32°F for a while the snow gets wet, then freezes into a crust; thick black edge = no longer dry.')}`, '坡向图怎么看', 'Aspect chart')}
      ${states.length ? `<p class="fine" style="margin:0 0 4px">${states.map(a => `<b>${esc(a.a)}</b> ${esc(ASTATE[a.state] || a.state)}`).join(' · ')}</p>` : ''}
      ${s.solar ? `<p class="surf">${esc(tx(s.solar, 'label'))}</p>` : ''}</div></div>`;
}

// Snowpit-style sketch of the layers the model weather built (sheltered slope, skiing elevation).
const FLAGTXT = T({ wind: '风', buriedHoar: 'surface hoar', buriedFacets: 'facets', wet: '湿过' }, { wind: 'wind', buriedHoar: 'surface hoar', buriedFacets: 'facets', wet: 'wetted' });
const ratioTxt = pct => `${Math.round(100 / pct)}:1`;   // layer density as snow:water (20% → 5:1)
const densCol = ramp([[5, '#e8f4fd'], [9, '#a9d6f5'], [14, '#5ea9e0'], [20, '#2f7fc0'], [30, '#1d4f80']]);
function pit(sp, z) {
  if (!sp?.layers?.length) return '';
  const W = 300, x0 = 46, bw = 110;
  const total = sp.layers.reduce((s, l) => s + l.thickIn, 0);
  const k = Math.max(3, Math.min(10, 200 / Math.max(1, total)));
  let y = 8, depth = 0, rows = '', lastTick = null;
  const defs = `<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#fff" stroke-width="1.5" opacity=".7"/></pattern></defs>`;
  for (const l of sp.layers) {
    if (l.kind === 'crust') {
      rows += `<rect x="${x0}" y="${y}" width="${bw}" height="5" fill="#7b3f1d"><title>${l.type === 'rain' ? T('rain crust', 'rain crust') : T('melt-freeze crust', 'melt-freeze crust')}</title></rect>
        <text x="${x0 + bw + 8}" y="${y + 6}" class="pl crust">${l.type === 'rain' ? T('rain crust', 'rain crust') : T('melt-freeze crust', 'melt-freeze crust')} · ${esc(fmtShort(l.t))}</text>`;
      y += 7; depth += l.thickIn; continue;
    }
    const h = Math.max(14, l.thickIn * k);
    const flags = l.flags;
    rows += `<rect x="${x0}" y="${y}" width="${bw}" height="${h}" fill="${densCol(l.densityPct)}" stroke="var(--card)"><title>${esc(fmtShort(l.from))} → ${esc(fmtShort(l.to))}: ${T('新雪', 'fresh')} ${l.freshIn}″ → ${T('现在', 'now')} ${l.thickIn}″, ${l.slr0 ? `${T('落下时', 'fell at')} ${l.slr0}:1, ` : ''}${T('现在', 'now')} ${ratioTxt(l.densityPct)}</title></rect>
      ${l.flags.includes('wind') ? `<rect x="${x0}" y="${y}" width="${bw}" height="${h}" fill="url(#hatch)"/>` : ''}
      ${l.flags.includes('buriedHoar') ? `<path d="M${x0} ${y + h} ${Array.from({ length: 11 }, (_, i) => `L${x0 + i * bw / 10} ${y + h - (i % 2 ? 4 : 0)}`).join(' ')}" stroke="#c0392b" fill="none" stroke-width="1.5"/>` : ''}
      ${l.flags.includes('buriedFacets') ? `<line x1="${x0}" y1="${y + h - 1}" x2="${x0 + bw}" y2="${y + h - 1}" stroke="#c0392b" stroke-dasharray="2 3" stroke-width="2"/>` : ''}
      <text x="${x0 + bw / 2}" y="${y + h / 2 + 4}" text-anchor="middle" class="pv${l.densityPct >= 15 ? ' dk' : ''}">${l.thickIn}″</text>
      <text x="${x0 + bw + 8}" y="${y + Math.min(h / 2 + 4, 13)}" class="pl">${esc(fmtShort(l.from))} · ${l.freshIn}″ → ${l.thickIn}″ · ${l.slr0 && l.slr0 !== Math.round(100 / l.densityPct) ? `${l.slr0}→` : ''}${ratioTxt(l.densityPct)}</text>
      ${flags.length ? `<text x="${x0 + bw + 8}" y="${y + Math.min(h / 2 + 4, 13) + 12}" class="pl warnt">${flags.map(f => FLAGTXT[f] || f).join(' · ')}</text>` : ''}
      ${Math.round(depth) !== lastTick ? `<text x="${x0 - 6}" y="${y + 4}" text-anchor="end" class="tk">${Math.round(depth)}″</text>` : ''}`;
    lastTick = Math.round(depth);
    const extra = flags.length ? 12 : 0;
    y += Math.max(h, extra + 16 - 2); depth += l.thickIn;
  }
  if (Math.round(depth) !== lastTick) rows += `<text x="${x0 - 6}" y="${y + 4}" text-anchor="end" class="tk">${Math.round(depth)}″</text>`;
  if (sp.oldIn != null && sp.depthIn != null && sp.modelIn > sp.depthIn + 2) {
    rows += `<text x="${x0}" y="${y + 16}" class="pl warnt">${T(`模型两周的新雪（${Math.round(sp.modelIn)}″）比实测深度（${sp.depthIn}″）还多：模型可能偏多`, `Model snow for two weeks (${Math.round(sp.modelIn)}″) exceeds the measured depth (${sp.depthIn}″): the model may run high`)}</text>`;
    y += 22;
  } else if (sp.oldIn != null) {
    rows += `<rect x="${x0}" y="${y}" width="${bw}" height="26" fill="#b9c3cc"/><text x="${x0 + bw / 2}" y="${y + 17}" text-anchor="middle" class="pv">${sp.oldIn}″</text>
      <text x="${x0 + bw + 8}" y="${y + 17}" class="pl">${T(`更早的雪（${fmtShort(sp.since)} 之前）`, `older snow (before ${fmtShort(sp.since)})`)}</text>`;
    y += 26;
  }
  const svg = `<svg class="pit" width="${W}" height="${y + 6}" viewBox="0 0 ${W} ${y + 6}" role="img" aria-label="${T('积雪分层', 'Snowpack layers')}">${defs}${rows}</svg>`;
  const rsu = sp.stack?.kind === 'rightSideUp' ? `<li class="good">${T(`right side up：最上面 ${sp.stack.depth}″ 落下时 ${sp.stack.upper}:1，比下面的 ${sp.stack.lower}:1 轻`, `Right side up: the top ${sp.stack.depth}″ fell at ${sp.stack.upper}:1, lighter than the ${sp.stack.lower}:1 below`)}</li>` : '';
  // NWAC's own word on the stacking wins over the model's: say so next to the model's line.
  const nwacSays = (z.days?.[0]?.snowReasons || []).map(r => r.t).join(' ').match(/NWAC 说雪层 (upside down|right side up)/)?.[1];
  const nw = c => nwacSays && /upside down|right side up/i.test(c.en || c.zh) ? `<span class="fine">${T(`（NWAC 说 ${nwacSays}，以 NWAC 为准）`, ` (NWAC says ${nwacSays}; trust NWAC)`)}</span>` : '';
  const cons = sp.concerns?.length || rsu ? `<ul class="reasons">${sp.concerns.map(c => `<li class="bad">${esc(EN ? c.en : c.zh)}${nw(c)}</li>`).join('')}${rsu}</ul>` : '';
  return `<div class="pitbox">${note(`${T(`积雪分层估算（滑雪海拔 ${ftx(z.bands?.ski)} ft 的避风缓坡，用过去两周的模型天气逐小时推演，有 NWAC 站的小时用实测气温和降水（雪按 1.3 倍补雨量计少接的部分）：每场雪一层，一场雪里变重或变轻超过 35% 也分层，按 CLM5 压实方案（破坏性变质 + 上覆重量黏性压实 + 融化）沉降；雨/融化后冻成壳；晴朗无风夜晚的 surface hoar、晴冷时的 facets 被下一场雪埋住就是弱层）`, `Estimated layering (sheltered slope at the skiing elevation, ${ftx(z.bands?.ski)} ft, replayed hour by hour from two weeks of model weather, with measured temperature and precipitation where NWAC stations report (snow ×1.3 for gauge undercatch): one layer per snowfall, or per change of 35% in how dense it falls, settled with the CLM5 compaction scheme (destructive metamorphism, overburden viscosity, melt); rain or melt then refreeze makes a crust; surface hoar from clear calm nights and facets from clear cold spells become weak layers once buried)`)}`, '雪层是怎么估算的', 'How the layers are estimated')}
    ${svg}
    <div class="legend"><span><i style="background:${densCol(6)}"></i>${T('轻', 'light')} 17:1</span><span><i style="background:${densCol(12)}"></i>8:1</span><span><i style="background:${densCol(20)}"></i>${T('重', 'dense')} 5:1−</span><span class="fine">${T('15→9:1 = 落下时 → 现在', '15→9:1 = as it fell → now')}</span><span><i style="background:#7b3f1d"></i>${T('壳', 'crust')}</span><span><i class="hatchi"></i>${T('风影响', 'wind')}</span><span><i style="border-bottom:2px dashed #c0392b;background:none"></i>${T('可能的弱层', 'possible weak layer')}</span></div>
    ${cons}
    <p class="fine">${T('只是按模型天气推算的草图，不是雪坑；挖坑和 NWAC 的说法为准。', 'A sketch from model weather, not a snow pit: trust pits and NWAC over it.')}</p></div>`;
}

// Wind by elevation band, the low-level flow and the loaded aspects.
const compass = d => d == null ? null : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((d % 360) + 360) % 360 / 45) % 8];
const DIRZ = { N: '北', NE: '东北', E: '东', SE: '东南', S: '南', SW: '西南', W: '西', NW: '西北' };
const dirTxt = d => (d ? (EN ? d : DIRZ[d] || d) : '—');
// Wind penalty steps, same as scripts/wind.mjs WIND_STEPS (below mph → points).
const WSTEPS = { ski: [[10, 0], [17, 5], [25, 12], [32, 22], [40, 32], [1e9, 45]], top: [[20, 0], [30, 5], [40, 10], [50, 18], [1e9, 26]] };
const stepTxt = k => WSTEPS[k].map(([lim, p], i) => `${i ? WSTEPS[k][i - 1][0] : '<'}${i ? (lim < 1e9 ? '–' + lim : '+') : lim}: ${p ? '−' + p : 0}`).join(' · ');

// One table for the three elevations: the snow numbers and the wind numbers share rows.
function elevTable(z, d) {
  const b = d.wx?.bands || {}, w = d.wx?.wind, pen = d.windPen;
  if (!b.ski && !w?.bands) return '';
  const ptsCell = k => {
    if (k === 'base') return `<span class="fine">${T('不计', 'n/a')}</span>`;
    const p = pen?.[k]?.pts;
    if (p == null) return '—';
    const decides = pen.from === k;
    return `<span class="${p >= 12 ? 'bad' : p ? 'warnc' : ''}" style="${decides ? 'font-weight:700' : 'opacity:.7'}">${p ? '−' + p : '0'}</span>${decides ? ' ◀' : ''}`;
  };
  const row = k => {
    const x = b[k], wb = w?.bands?.[k];
    if (!x && !wb) return '';
    const ft = x?.ft ?? wb?.ft;
    return `<tr class="${k === 'ski' ? 'sel' : ''}"><td>${k === 'base' ? T('底部', 'Base') : k === 'ski' ? T('滑雪海拔', 'Skiing') : T('顶部', 'Top')} <span class="fine">${ft ? ftx(ft) : ''}</span></td>
      <td class="n">${num(x?.snowIn, '″')}</td><td class="n">${x ? slrTag(x.slr, true) : '—'}</td>
      <td class="n">${x?.rainLikely ? `<span class="bad">${T('会下雨', 'rain')}</span>` : x?.rainy && x.rainy[0] !== '0' ? `<span class="warnc">${x.rainy}</span>` : '—'}</td>
      <td class="n">${num(x?.tempMaxF, '°')}</td>
      <td class="n wsep">${wb ? `${wb.mph ?? '—'}<span class="fine"> / ${wb.gust ?? '—'}</span>` : '—'}</td><td class="n">${w ? ptsCell(k) : ''}</td></tr>`;
  };
  return `${note(`${T('三个海拔（模型中位数）：雪是前晚到中午，风是出行时段 7–16 点的平均持续风 / 阵风（mph）；评分用滑雪海拔', 'Three elevations (model median): snow evening to noon; wind = touring-hours (7 am–4 pm) mean sustained / gust, mph; scores use the skiing elevation')}`, '三个海拔怎么看', 'The three elevations')}
    <p class="fine" style="margin:6px 0 2px">${T(`${esc(fmtDay(d.date))} 当天的预报，三个海拔（模型中位数）`, `${esc(fmtDay(d.date))} forecast at three elevations (model median)`)}</p>
    <div class="scroll"><table class="bands"><thead><tr><th>ft</th><th>${T('新雪', 'Snow')}</th><th>${T('SLR', 'SLR')}</th><th>${T('下雨', 'Rain')}</th><th>${T('最高', 'High')}</th><th class="wsep">${T('风 / 阵风', 'Wind / gust')}</th><th>${T('风扣分', 'Wind pts')}</th></tr></thead>
    <tbody>${row('top')}${row('ski')}${row('base')}</tbody></table></div>`;
}

function windNotes(d) {
  const w = d.wx?.wind, pen = d.windPen;
  if (!w?.bands) return '';
  const f = w.flow;
  const arrow = deg => deg == null ? '' : `<svg width="22" height="22" viewBox="-11 -11 22 22" class="warr" aria-hidden="true"><g transform="rotate(${deg + 180})"><path d="M0,-8 L4,4 L0,1 L-4,4Z" fill="currentColor"/></g></svg>`;
  const why = !pen ? '' : !pen.raw
    ? T('风不扣分：滑雪海拔和山脊的持续风都在不扣分的范围。', 'No wind penalty: sustained wind at the skiing elevation and on the ridges is below the first step.')
    : T(`风扣 <b>${pen.total}</b> 分 = 滑雪海拔 −${pen.ski.pts ?? 0} 和山脊 −${pen.top.pts ?? 0} 里较大的那个（不相加）${pen.vary ? `，加风向乱 −${pen.vary.pts}（${pen.vary.shear && !(pen.vary.steady < 0.7) ? '高低空风向相反' : '风向一直在变'}，没有稳定的背风坡可躲）` : ''}${pen.storm ? `，下雪天打 6 折：${pen.raw} → ${pen.total}` : ''}。`,
        `Wind penalty <b>−${pen.total}</b> = the larger of skiing elevation −${pen.ski.pts ?? 0} and ridge −${pen.top.pts ?? 0} (not added)${pen.vary ? `, plus −${pen.vary.pts} for wandering wind (${pen.vary.shear && !(pen.vary.steady < 0.7) ? 'low and upper winds opposed' : 'direction keeps changing'}: no steady lee to hide in)` : ''}${pen.storm ? `, 40% off on a storm day: ${pen.raw} → ${pen.total}` : ''}.`);
  return `${f ? `<p class="surf">${arrow(f.deg)} <b>${T(`${dirTxt(f.dir)}风`, `${dirTxt(f.dir)} flow`)}</b>${f.mph != null ? ` ${f.mph} mph` : ''} <span class="fine">${T('（约 5,000 ft 的低层气流）', '(low-level flow, ~5,000 ft)')}</span> · ${esc(EN ? f.en : f.zh)}</p>` : ''}
    ${w.shear && w.aloft ? `<p class="fine">${T(`高空（约 10,000 ft）是${dirTxt(w.aloft.dir)}风 ${w.aloft.mph} mph，和低层方向相反：山口风和逆温常见，低处冷、高处暖`, `Aloft (~10,000 ft) the wind is ${dirTxt(w.aloft.dir)} at ${w.aloft.mph} mph, opposite the low-level flow: gap winds and inversions are common, cold low and mild high`)}</p>` : ''}
    ${w.lee?.length ? `<p class="fine">${T(`山脊风来自${dirTxt(w.ridgeDir)}（${w.ridgeDirSrc === 'NWAC' ? 'NWAC 预报' : '模型'}）：背风坡 <b>${w.lee.map(dirTxt).join('、')}</b> 容易堆积 wind slab，迎风坡吹硬或吹秃`, `Ridge wind from the ${dirTxt(w.ridgeDir)} (${w.ridgeDirSrc === 'NWAC' ? 'NWAC forecast' : 'models'}): lee aspects <b>${w.lee.join(', ')}</b> load with wind slab; windward slopes get packed or scoured`)}</p>` : ''}
    ${why ? `<p class="surf">${why}</p>` : ''}
    <details class="more"><summary>${T('风扣分怎么算', 'How the wind penalty works')}</summary><p class="fine">${T(`按出行时段的平均持续风分档：滑雪海拔 ${stepTxt('ski')}；山脊（可以躲开，扣得轻）${stepTxt('top')}。分档依据：干雪在 10 m 风速约 7.7 m/s（≈ 17 mph）开始被吹起（Li & Pomeroy 1997），超过它雪面就会被重新堆积成 wind slab、wind crust 或 sastrugi，所以 17 mph 以上扣得快。风向在下雪期间和当天一直变（风向稳定度 < 0.7，或高低空风向相反）、风又大到能吹雪时，各坡向都可能被吹过，再扣 4–8 分。下雪天打 6 折，但滑雪海拔风 ≥ 25 mph 时不打折。`, `Steps on the touring-hours mean sustained wind: skiing elevation ${stepTxt('ski')}; ridge (you can stay off it, so lighter) ${stepTxt('top')}. Why: dry snow starts to drift at a 10 m wind of about 7.7 m/s (≈ 17 mph; Li & Pomeroy 1997); above that the surface is rebuilt into wind slab, wind crust or sastrugi, so the steps climb fast. Wind that wanders through the snowfall and the day (steadiness < 0.7, or opposite low and upper winds) while strong enough to move snow leaves no aspect untouched: 4–8 more. Storm days take 40% off, but not with 25+ mph at the skiing elevation.`)}
      ${T(`风速来源：底部是模型 10 m 风；顶部是 850/700 hPa 自由大气风插值到顶部高度 × 0.8${w.bands.top?.src === 'NWAC' ? '（这一天用 NWAC 山脊风预报）' : ''}；滑雪海拔取两者平均。`, `Sources: base = model 10 m wind; top = free-air wind (850/700 hPa) at the top elevation × 0.8${w.bands.top?.src === 'NWAC' ? ' (NWAC ridgeline forecast this day)' : ''}; skiing elevation = the average of the two.`)}</p></details>`;
}

// Reasons are tagged at the source; older data had no tags, so fall back to the wording.
const ROAD_RE = /封路|雪链|雪地胎|Mazama|NPS|公路|路段|闸门|假日|Longmire/;
const isRoad = r => r.kind === 'road' || (!r.kind && ROAD_RE.test(r.t));
const isWind = r => r.kind === 'wind' || (!r.kind && /^滑雪海拔风约/.test(r.t));

// Today: what the stations measured overnight and this morning, the newest observation, and today's forecast, first.
const VIS_TXT = { good: ['能见度好', 'good visibility'], flat: ['阴天平光', 'flat light'], mixed: ['能见度时好时坏', 'visibility on and off'], poor: ['能见度差', 'poor visibility'], whiteout: ['whiteout', 'whiteout'] };
// Last night, this morning, this afternoon, tonight at the skiing elevation: the past corrected by the
// station gauges and thermometers, the rest forecast (scripts/snowpack.mjs periods).
const PHH = new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/Los_Angeles' });
const hh = iso => Number(PHH.format(new Date(iso))) % 24;
const PER = { night: ['昨晚', 'Last night'], am: ['上午', 'Morning'], pm: ['下午', 'Afternoon'], eve: ['今晚', 'Tonight'] };
function timeline(z) {
  const P = z.today || [];
  if (!P.length) return '';
  const srcTxt = p => p.src === 'fc' ? T('预报', 'fcst') : p.src === 'mix' ? T('实测+预报', 'part meas.') : p.board ? T('雪板实测', 'snow board') : p.gauge ? T('雨量计推算', 'from gauge') : T('模型', 'model');
  const own = (z.nwacStations || []).find(s => s.slug === z.boardStation)?.name;
  const at = p => p.board === own ? '' : `${esc(p.board)} ${ftx(p.boardFt)} ft `; // the list above names the usual board
  const row = p => {
    const r1 = v => v >= 3 ? Math.round(v) : v;
    const span = p.snowFrom && !(hh(p.snowFrom) === hh(p.from) && hh(p.snowTo) === hh(p.to)) ? ` · ${T(`${hh(p.snowFrom)}–${hh(p.snowTo)} 点`, `${hh(p.snowFrom)}–${hh(p.snowTo)}h`)}` : '';
    const snow = p.snowIn >= 0.5
      ? `<b>${r1(p.snowIn)}″</b> ${p.slr ? slrTag(p.slr, true) : ''}<br><span class="fine">${p.board ? T(`${at(p)}雪板 ${p.segs.map(([a, b]) => `${a}→${b}″`).join('，清零后 ')}`, `${at(p)}board ${p.segs.map(([a, b]) => `${a}→${b}″`).join(', cleared, ')}`) : `SWE ${p.sweIn}″${span}`}</span>`
      : `<span class="fine">${p.board ? '0″' : p.snowIn > 0 ? T('零星', 'trace') : '—'}</span>`;
    const rain = p.rainIn >= 0.05 ? `<br><span class="bad">${T('雨', 'rain')} ${p.rainIn}″</span>` : '';
    const sky = p.sunHrs >= 1 ? `☀ ${p.sunHrs}h` : p.cloud != null ? (p.cloud >= 90 ? '☁' : p.cloud >= 50 ? '⛅' : '🌤') : '—';
    return `<tr class="${p.src === 'fc' ? 'fc' : ''}"><th>${T(...PER[p.key])}<br><span class="fine">${srcTxt(p)}</span></th>
      <td>${snow}${rain}</td><td>${p.tMinF ?? '—'}–${p.tMaxF ?? '—'}°</td><td>${p.gustMax ?? '—'}</td><td>${sky}</td></tr>`;
  };
  return `<p class="fine" style="margin:8px 0 2px" title="${T('雪量直接读雪场自己的 NWAC 雪板；没有雪板的区用雨量计推算（乘 1.3 补少接的部分）', 'Snow: the ski area’s own NWAC board, or the NWAC gauge ×1.3 where there is none')}">${T(`滑雪海拔 ${ftx(z.bands?.ski)} ft · 昨晚 18–6 点 · 上午 6–12 · 下午 12–18 · 今晚 18–6`, `Skiing elevation ${ftx(z.bands?.ski)} ft · night 6pm–6am · am 6–12 · pm 12–6 · tonight 6pm–6am`)}</p>
    <div class="scroll"><table class="tl"><thead><tr><th></th><th>${T('雪', 'Snow')}</th><th>${T('气温', 'Temp')}</th><th>${T('阵风', 'Gust')}</th><th>${T('天', 'Sky')}</th></tr></thead><tbody>${P.map(row).join('')}</tbody></table></div>`;
}
// The station whose thermometer is nearest the skiing elevation.
const nearSki = (all, z) => [...(all || [])].filter(s => s.tempF != null && s.tempElev).sort((a, b) => Math.abs(a.tempElev - (z.bands?.ski ?? 0)) - Math.abs(b.tempElev - (z.bands?.ski ?? 0)))[0];
function nowBlock(z, d) {
  if (day !== 0) return '';
  const all = z.nwacStations || [], up = all.filter(s => s.band !== '底部');
  const hi = k => (a, b) => (b[k] || 0) - (a[k] || 0);
  // A real snow board beats a depth-change estimate; then the highest.
  const sn = all.find(s => s.slug === z.boardStation && s.snow24In != null) || [...(up.length ? up : all)].filter(s => s.snow24In != null).sort((a, b) => !!a.snowDerived - !!b.snowDerived || hi('snowElev')(a, b))[0];
  const tp = nearSki(all, z);
  const wd = [...all].filter(s => (s.windMph != null || s.gustMax24Mph != null) && !(s.gustMax24Mph === 0 && !s.windMph)).sort(hi('windElev'))[0]; // 0 all day = rimed or broken sensor
  const L = [];
  if (sn) {
    const st = sn.storm;
    const slr = sn.densityPct ? Math.round(100 / sn.densityPct) : null;
    L.push(T(`<b>新雪板</b> ${esc(sn.name)}（${ftx(sn.snowElev)} ft）24 小时 <b>${sn.snow24In}″</b>${slr ? `，${slrTag(slr, true)}` : ''}${st?.stormSnowIn > sn.snow24In ? `；这一轮累计 ${st.stormSnowIn}″` : ''}${sn.rainIn ? `；<span class="bad">下过雨 ${sn.rainIn}″</span>` : ''}`,
      `<b>Snow board</b> ${esc(sn.name)} (${ftx(sn.snowElev)} ft) 24 h <b>${sn.snow24In}″</b>${slr ? `, ${slrTag(slr, true)}` : ''}${st?.stormSnowIn > sn.snow24In ? `; this storm ${st.stormSnowIn}″` : ''}${sn.rainIn ? `; <span class="bad">rain ${sn.rainIn}″</span>` : ''}`));
  }
  if (tp) L.push(T(`<b>气温</b> 现在 ${tp.tempF}°F（${ftx(tp.tempElev)} ft），24 小时 ${num(tp.tempMin24F)}–${num(tp.tempMax24F)}°F`, `<b>Temp</b> now ${tp.tempF}°F (${ftx(tp.tempElev)} ft), 24 h ${num(tp.tempMin24F)}–${num(tp.tempMax24F)}°F`));
  if (wd) L.push(T(`<b>风</b> ${esc(wd.name)}（${ftx(wd.windElev)} ft）现在 ${num(wd.windMph)} mph，阵风 ${num(wd.gustMph)}，24 小时最大 ${num(wd.gustMax24Mph)}`, `<b>Wind</b> ${esc(wd.name)} (${ftx(wd.windElev)} ft) now ${num(wd.windMph)} mph, gusts ${num(wd.gustMph)}, 24 h max ${num(wd.gustMax24Mph)}`));
  const w = d.wx || {}, v = w.vis;
  const fc = [w.snowRange ? `${T('NWAC 新雪', 'NWAC new snow')} ${w.snowRange[0]}–${w.snowRange[1]}″` : w.snowIn != null ? `${T('新雪', 'new snow')} ~${w.snowIn}″` : '',
    w.fzlFt ? `${T('冻结高度', 'freezing level')} ${ftx(w.fzlFt.mid)} ft` : '',
    w.windMph != null ? `${T('山脊风', 'ridge wind')} ${w.windMph} mph` : '',
    v ? `${T(...VIS_TXT[v.level])}${T(`（${v.poor}% 时间在云里或大雪）`, ` (${v.poor}% of hours in cloud or heavy snow)`)}` : ''].filter(Boolean).join(' · ');
  const time = sn?.time || tp?.time;
  if (!L.length && !fc) return '';
  return `<div class="nowbox">
    ${L.length ? `<p class="fine">${T('气象站实测', 'Stations')}${time ? ` · ${T('截至', 'as of')} ${esc(fmtTime(time))}${T(`（${esc(ago(time))}）`, ` (${esc(ago(time))})`)}` : ''}</p><ul>${L.map(x => `<li>${x}</li>`).join('')}</ul>` : ''}
    ${timeline(z)}
    ${fc ? `<p><b>${T('今天预报', 'Today’s forecast')}</b> ${fc}</p>` : ''}
  </div>`;
}
// The surface part runs to 110 inside the score (so big storm days stay apart); shown on 0–100 with the
// same top scaling the ski index uses (70–110 → 70–100).
// Reasons the box above already says today (forecast snow, visibility) or the meters and the table below
// show (base depth, rain at the base): left out of today's list.
const DUP_NOW = /^(NWAC 预报新雪|预报新雪约|能见度|阴天平光|滑雪海拔积雪约|底部（|新雪 SLR)/;
function snowSection(z, d) {
  const p = d.parts;
  // The 7 days up to the selected day: model analysis for days gone by, forecast (faded, hatched) after today.
  const all = z.recap || [];
  const end = all.findIndex(r => r.date === d.date);
  const rc = end >= 0 ? all.slice(Math.max(0, end - 6), end + 1) : all.filter(r => !r.fc).slice(-7);
  const nFc = rc.filter(r => r.fc).length;
  const bd = !!z.boardStation;
  const peak = Math.max(4, ...rc.map(r => r.snowIn));
  const recap = rc.length ? `<p class="fine" style="margin:12px 0 4px">${nFc
      ? T(`到 ${esc(fmtDay(d.date))} 为止的 7 天（滑雪海拔 ${ftx(z.bands?.ski)} ft）：过去${bd ? '读雪场的新雪板' : '是模型分析'}，浅色斜纹是预报`, `7 days up to ${esc(fmtDay(d.date))} (skiing elevation ${ftx(z.bands?.ski)} ft): past = ${bd ? 'the ski area’s snow board' : 'model analysis'}, faded/hatched = forecast`)
      : T(`过去 7 天（滑雪海拔 ${ftx(z.bands?.ski)} ft，${bd ? '雪场的新雪板' : '模型分析'}）`, `Past 7 days (skiing elevation ${ftx(z.bands?.ski)} ft, ${bd ? 'snow board' : 'model analysis'})`)}</p>
    <div class="recap">${rc.map(r => `<div class="${r.fc ? 'fc' : ''}" title="${r.fc ? T('预报 · ', 'forecast · ') : ''}${esc(r.date)}: ${T('雪', 'snow')} ${r.snowIn}″${r.slr ? ` (${Math.round(r.slr)}:1)` : ''}, ${T('雨', 'rain')} ${r.rainIn}″, ${r.tMinF}–${r.tMaxF}°F, ${T('晴', 'sun')} ${r.sunHrs} h, ${T('阵风', 'gusts')} ${r.gustMax} mph">
      <span class="rv">${r.snowIn >= 0.5 ? Math.round(r.snowIn) : ''}</span>
      <i class="rs" style="height:${r.snowIn / peak * 60}px"></i>${r.rainIn >= 0.05 ? `<i class="rr" title="${T('雨', 'rain')} ${r.rainIn}″"></i>` : ''}
      <span class="rt ${r.tMaxF >= 34 ? 'warm' : ''}">${r.tMaxF}°</span>${r.slr && r.snowIn >= 0.5 ? `<span class="rslr" style="--c:${slrInfo(r.slr)[1]}">${Math.round(r.slr)}:1</span>` : ''}
      <span class="rd">${esc(r.date.slice(5).replace('-', '/'))}</span>${r.sunHrs >= 3 ? `<span class="sun" title="${T('晴', 'sunny')}">☀</span>` : ''}</div>`).join('')}</div>
    <p class="fine">${T('蓝柱：降雪（英寸）· 彩色小字：SLR · 红点：下雨 · 数字：最高气温（橙色 = 高于冰点）· ☀：晴天 3 小时以上', 'Blue: snowfall (in) · colour: snow-to-liquid ratio · red dot: rain · number: high temperature (orange = above freezing) · ☀: 3+ sunny hours')}</p>` : '';
  const s = d.surface;
  const rs = roses(s, z, d);
  return `<section>
    <h3>${T('滑雪指数', 'Ski index')} · ${d.snow ?? '—'}</h3>
    <div class="meters">${meter(T('雪况', 'Snow'), p.surface == null ? null : Math.round(p.surface <= 70 ? p.surface : Math.min(100, 70 + (p.surface - 70) * 0.75)))}${meter(T('base 深度', 'Base depth'), p.cover, (d.depthIn ?? z.depthIn) != null ? `~${d.depthIn ?? z.depthIn}″${day > 0 && d.depthIn != null ? T('（预报）', ' (fcst)') : ''}` : '')}${meter(T('能见度', 'Visibility'), p.weather)}${p.wind != null ? `<div class="meter"><span class="ml">${T('风扣分', 'Wind')}</span><span class="mnote">${p.wind ? '' : T('风不大', 'light wind')}</span><b class="${p.wind <= -12 ? 'bad' : p.wind ? 'warnc' : ''}">${p.wind ? p.wind : 0}</b></div>` : ''}</div>
    ${day === 0 ? `<h4 class="sub">${T('今天：气象站实测和预报', 'Today: stations and forecast')}</h4>` : ''}
    ${nowBlock(z, d)}
    <h4 class="sub">${T('打分依据', 'What the score is based on')}</h4>
    ${reasonsHtml(d.snowReasons.filter(r => !/^雪面：/.test(r.t) && !isRoad(r) && !isWind(r) && !(day === 0 && DUP_NOW.test(r.t))))}
    ${(() => { const et = elevTable(z, d), wn = windNotes(d); return et || wn ? `<details class="more elev"><summary>${T('不同海拔 · 风', 'By elevation · wind')}${d.windPen?.total ? ` <span class="warnc">${T('风扣', 'wind')} −${d.windPen.total}</span>` : ''}</summary>${et}${wn}</details>` : ''; })()}
    ${day === 0 && z.snowpack?.layers?.length ? `<h4 class="sub">${T('积雪结构（模型推算）', 'Snowpack structure (from the models)')}</h4>${pit(z.snowpack, z)}`
      : d.snowpack?.layers?.length ? `<h4 class="sub">${T(`积雪结构（模型推算，按预报推到 ${esc(fmtDay(d.date))}）`, `Snowpack structure (modelled, carried forward on the forecast to ${esc(fmtDay(d.date))})`)}</h4>${pit(d.snowpack, z)}`
      : day > 0 ? `<p class="fine">${T('这一天超出逐小时预报的范围（8 天），没有雪层推算。', 'Beyond the 8-day hourly forecast: no layering for this day.')}</p>` : ''}
    ${rs ? `<h4 class="sub">${T('各坡向雪面：新雪、温度、风', 'Surface by aspect: new snow, temperature, wind')}</h4>` : ''}
    ${s && day > 0 ? `<p class="fine">${T('这一天的雪况是按预报推算的。', 'Snow conditions for this day is projected from the forecast.')}</p>` : ''}
    ${s ? `<p class="surf">${day > 0 ? T('预报 · ', 'Forecast · ') : ''}${T('背阴坡', 'Shaded slopes')}: <b>${esc(tx(s.shaded, 'label'))}</b></p>` : ''}
    ${rs}
    ${recap ? `<h4 class="sub">${T('近 7 天的雪和气温', 'Snow and temperature, 7 days')}</h4>` : ''}
    ${recap}
    ${z.depthStation ? `${note(`${T(`base 深度：${esc(z.depthStation.name)}（${ftx(z.depthStation.ft)} ft）实测 ${z.depthStation.depthIn}″，换算到滑雪海拔约 ${z.depthIn}″（每 1000 ft 最多加 10″）。`, `Base depth: ${esc(z.depthStation.name)} (${ftx(z.depthStation.ft)} ft) reads ${z.depthStation.depthIn}″; about ${z.depthIn}″ at skiing elevation (up to +10″ per 1000 ft).`)}`, 'base 深度怎么换算', 'Base depth')}` : ''}
  </section>`;
}

const FLAG = T({ caught: '有人被卷入', triggered: '人为触发', avalanches: '看到雪崩', cracking: '裂纹', collapsing: '塌陷（whumpf）' }, { caught: 'caught', triggered: 'human-triggered', avalanches: 'avalanches seen', cracking: 'cracking', collapsing: 'collapsing' });
// Photo strip: opens the large image at avalanche.org's media host.
function gallery(ps, cap, grid = false) {
  if (!ps?.length) return '';
  return `<div class="gal${grid ? ' grid' : ''}">${ps.map(p => `<a href="${esc(p.full || p.src)}" target="_blank" rel="noopener"><img src="${esc(p.src)}" loading="lazy" referrerpolicy="no-referrer" alt="${esc(p.caption || '')}"><span>${cap(p)}</span></a>`).join('')}</div>`;
}
const elevNote = (z, ft, est) => {
  if (ft == null) return '';
  const d = ft - (z.bands?.ski ?? ft);
  const rel = Math.abs(d) <= 500 ? T('≈ 滑雪海拔', '≈ skiing elevation') : d > 0 ? T(`比滑雪海拔高 ${ftx(Math.round(d / 100) * 100)} ft`, `${ftx(Math.round(d / 100) * 100)} ft above skiing elevation`) : T(`比滑雪海拔低 ${ftx(Math.round(-d / 100) * 100)} ft`, `${ftx(Math.round(-d / 100) * 100)} ft below skiing elevation`);
  return `${est ? '~' : ''}${ftx(ft)} ft${est ? T('（按坐标估）', ' (from map)') : ''} · ${rel}`;
};
const TRIG = T({ N: '自然', AS: '滑雪者有意触发', AC: '踢檐触发', AR: '滑雪者无意触发', AU: '人为（未知）', AE: '爆破', U: '未知' }, { N: 'natural', AS: 'skier, intentional', AC: 'cornice', AR: 'skier, unintentional', AU: 'human', AE: 'explosive', U: 'unknown' });
function obsSection(z) {
  const obs = z.observations || [];
  const near = obs.filter(o => (o.km ?? 99) <= 25);
  const list = (near.length ? near : obs).slice(0, 6);
  const meta = data.observations;
  const who = o => o.observer === 'professional' || o.observer === 'forecaster' ? T('NWAC 预报员/专业', 'NWAC / professional') : o.observer === 'public' ? T('公众', 'public') : esc(o.observer || '');
  const photos = (o) => (o.photos || []).filter(p => typeof p === 'object');
  const body = list.length ? list.map(o => `<div class="ob">
      <p><b>${esc((o.place || o.zone || '').slice(0, 60))}</b> <span class="fine">${esc(o.date)} · ${who(o)}${o.km != null ? ` · ~${o.km} km` : ''}</span></p>
      ${o.elevFt != null ? `<p class="fine">${elevNote(z, o.elevFt, true)}</p>` : ''}
      ${o.flags.length || o.tags?.length ? `<p class="tags">${o.flags.map(f => `<span class="flag">${esc(FLAG[f] || f)}</span>`).join('')}${(o.tags || []).filter(t => !(t.kind === 'inst' && o.flags.length && /crack|collaps|whumpf/i.test(t.en))).map(t => `<span class="tag t-${esc(t.kind)}">${esc(EN ? t.en : t.zh)}</span>`).join('')}</p>` : ''}
      ${o.gist && !EN ? `<p class="gist">${esc(o.gist)}</p>` : ''}
      ${o.avs?.length ? `<ul class="avs">${o.avs.map(a => `<li>${T('雪崩', 'Avalanche')} ${a.size ? `D${esc(a.size)}` : ''} ${esc(a.problem || '')} · ${esc(a.aspect || '—')}${a.elevFt ? ` · ${elevNote(z, a.elevFt, false)}` : ''}${a.trigger ? ` · ${esc(TRIG[a.trigger] || a.trigger)}` : ''}${a.comments ? `<br><span class="en">${esc(a.comments)}</span>` : ''}</li>`).join('')}</ul>` : ''}
      ${o.gist && !EN ? `<details class="more"><summary>${T('原文', 'Original')}</summary><p class="en">${esc(o.text)}</p></details>`
        : o.text.length > 320 ? `<p class="en">${esc(o.text.slice(0, 300))}…</p><details class="more"><summary>${T('全文', 'More')}</summary><p class="en">${esc(o.text)}</p></details>` : `<p class="en">${esc(o.text)}</p>`}
      ${gallery(photos(o).slice(0, 4), p => esc(p.caption || ''))}
    </div>`).join('') : `<p class="mute">${T('最近两周附近没有观测。', 'No observations nearby in the last two weeks.')}</p>`;
  return `<section class="wide"><h3>${T('现场观测 · NWAC 用户上报', 'Field observations · NWAC')}</h3>
    ${!near.length && obs.length ? `<p class="fine">${T('25 km 内没有观测，下面是同一个 NWAC 区域的。', 'Nothing within 25 km; these are from the same NWAC zone.')}</p>` : ''}
    <div class="obs">${body}</div>
    ${note(`${T('观测未经核实，只代表当时当地。观测本身没有海拔，按坐标从地形图估算；雪崩记录里的海拔和坡向是观测者填的。', 'Observations are unverified and describe one place and time. Their elevation is estimated from the coordinates; avalanche elevation and aspect are as reported.')} ${meta ? T(`抓取于 ${esc(fmtTime(meta.fetched))}${meta.reused ? '（这次没抓到，沿用上一次）' : ''}。`, `Fetched ${esc(fmtTime(meta.fetched))}${meta.reused ? ' (reused from the last run)' : ''}.`) : T('这次没有抓到观测。', 'No observations this run.')} <a href="https://nwac.us/observations/" target="_blank" rel="noopener">${T('NWAC 观测原页面', 'NWAC observations')}</a> · <a href="https://nwac.us/observations/submit" target="_blank" rel="noopener">${T('提交观测', 'Submit one')}</a>`, '观测的局限', 'About observations')}
  </section>`;
}

// Sky over touring hours: the models' median cloud cover (NWS sky cover where the models have none).
const SKY = [[20, '☀️', T('晴', 'clear')], [45, '🌤', T('少云', 'mostly sunny')], [75, '⛅', T('多云', 'partly cloudy')], [101, '☁️', T('阴', 'overcast')]];
// Visibility at skiing elevation (models): in cloud, heavy or blowing snow, flat light.
const VIS = { good: ['👁', T('好', 'good'), ''], flat: ['🌫', T('平光', 'flat light'), ''], mixed: ['🌫', T('时好时坏', 'on and off'), 'warnc'], poor: ['🌫', T('差', 'poor'), 'bad'], whiteout: ['⬜', T('whiteout', 'whiteout'), 'bad'] };
function visCell(w) {
  const v = w.vis;
  if (!v) return '—';
  const [ic, word, c] = VIS[v.level] || VIS.good;
  return `<span class="${c}" title="${esc(T(`出行时段（7–16 点）：${v.poor}% 的小时在云里或大雪/吹雪，${v.whiteout}% whiteout，${v.flat}% 至少平光；${v.n} 个模型中位数。能见度指数 ${v.index}`, `Touring hours (7 am–4 pm): ${v.poor}% in cloud or heavy/blowing snow, ${v.whiteout}% whiteout, ${v.flat}% at least flat light; median of ${v.n} models. Visibility index ${v.index}`))}">${ic} ${word}<br><span class="fine">${v.index}</span></span>`;
}
function skyCell(w) {
  const c = w.cloudPct ?? w.skyAvg;
  if (c == null) return '—';
  const [, icon, word] = SKY.find(([lim]) => c < lim);
  const snowy = (w.snowIn ?? 0) >= 2;
  return `<span title="${T('云量', 'cloud cover')} ${c}%${w.cloudPct != null ? ` (${T('模型中位数', 'model median')}, ${w.cloudN})` : ' (NWS)'}${w.skyAvg != null ? ` · NWS ${w.skyAvg}%` : ''}">${snowy && c >= 75 ? '🌨' : icon} ${word}<br><span class="fine">${c}%</span></span>`;
}

function windGust(w) {
  const g = [w.modelGustMph, w.gustMaxMph].filter(v => v != null);
  const gust = g.length ? Math.max(...g) : null;
  if (w.windMph == null && gust == null) return '—';
  return `${w.windMph != null ? num(w.windMph) : '—'}${gust != null ? `<span class="fine${gust >= 40 ? ' bad' : ''}"> (${gust})</span>` : ''}`;
}
// ---- Zone detail: 7 days split into day (6–18) and night (18–6), one picture instead of a table. Model medians at
// the skiing elevation, from halvesOf() in the build. Scrolls sideways on a phone; tap a day to switch.
function weekChart(z) {
  const hv = (z.halves || []).slice(0, data.days.length);
  if (!hv.some(h => h.day || h.night)) return '';
  const HW = 46, L = 62, W = L + hv.length * 2 * HW + 6; // half-column width, left axis
  const Y = { day: 16, half: 34, snow0: 48, snowH: 110, fz0: 188, fzH: 80, t0: 290, tH: 60, wind: 374, gust: 396, vis: 418, agr: 442 };
  const H = Y.agr + 12;
  const halves = hv.flatMap((h, i) => [['day', h.day], ['night', h.night]].map(([k, v], j) => ({ i, k, v, x: L + (2 * i + j) * HW })));
  const ok = halves.filter(h => h.v);
  // Scale on the medians (with room above for the spread); a model far above runs off the top with a ▲ mark.
  const peak = Math.max(6, ...ok.map(h => h.v.snow ?? 0)) * 1.45;
  const sY = v => Y.snow0 + Y.snowH - Math.min(v, peak) / peak * Y.snowH;
  const FZT = Math.max(8000, Math.ceil((z.topFt + 1000) / 1000) * 1000);
  const fY = v => Y.fz0 + Y.fzH - Math.max(0, Math.min(FZT, v)) / FZT * Y.fzH;
  const temps = ok.flatMap(h => [h.v.tMin, h.v.tMax]).filter(v => v != null);
  const tMid = temps.length ? (Math.min(...temps) + Math.max(...temps)) / 2 : 28, tSpan = Math.max(14, temps.length ? Math.max(...temps) - Math.min(...temps) + 8 : 14);
  const tLo = tMid - tSpan / 2, tHi = tMid + tSpan / 2;
  const tY = v => Y.t0 + Y.tH - (v - tLo) / (tHi - tLo) * Y.tH;
  const cx = h => h.x + HW / 2;
  const out = [];
  // Day columns: night shading, selection, click target.
  hv.forEach((h, i) => {
    const x = L + 2 * i * HW;
    out.push(`<g class="wkd${i === day ? ' sel' : ''}" data-day="${i}" role="button" tabindex="0"><rect class="hit" x="${x}" y="0" width="${2 * HW}" height="${H}"/>
      <rect class="nt" x="${x + HW}" y="${Y.half - 10}" width="${HW}" height="${H - Y.half + 6}"/>
      <text class="dl" x="${x + HW}" y="${Y.day}" text-anchor="middle">${esc(WEEK[wdOf(h.date)])} ${+h.date.slice(5, 7)}/${+h.date.slice(8)}</text>
      ${i ? `<line class="sep" x1="${x}" x2="${x}" y1="4" y2="${H}"/>` : ''}</g>`);
  });
  // Row labels.
  const lab = (y, t) => `<text class="rl" x="${L - 4}" y="${y}" text-anchor="end">${t}</text>`;
  out.push(lab(Y.snow0 + 10, T('新雪 ″', 'new snow ″')), lab(Y.snow0 + 22, T('柱=中位数', 'bar = median')), lab(Y.snow0 + 34, T('点=各模型', 'dots = models')),
    lab(Y.fz0 + 10, T('冻结高度', 'freezing')), lab(Y.fz0 + 22, T('ft', 'level ft')),
    lab(Y.t0 + 10, T('气温 °F', 'temp °F')), lab(Y.wind + 4, T('山脊风 mph', 'ridge wind')), lab(Y.gust + 4, T('阵风 mph', 'gusts mph')), lab(Y.vis + 4, T('能见度', 'visibility')),
    lab(Y.agr - 2, T('模型', 'model')), lab(Y.agr + 9, T('一致度', 'agreement')));
  // Zone elevation band on the freezing-level panel: base–top shaded, skiing elevation dashed.
  const sk = z.bands?.ski;
  out.push(`<rect class="zb" x="${L}" y="${fY(z.topFt)}" width="${W - L - 6}" height="${fY(z.baseFt) - fY(z.topFt)}"/>`,
    sk ? `<line class="ski" x1="${L}" x2="${W - 6}" y1="${fY(sk)}" y2="${fY(sk)}"/>` : '',
    `<text class="ax" x="${L + 3}" y="${fY(z.topFt) - 3}">${T('区域', 'zone')} ${ftx(z.baseFt)}–${ftx(z.topFt)} ft</text>`);
  // 32°F line.
  if (tLo < 32 && tHi > 32) out.push(`<line class="frz" x1="${L}" x2="${W - 6}" y1="${tY(32)}" y2="${tY(32)}"/><text class="ax" x="${L + 3}" y="${tY(32) - 3}">32°</text>`);
  for (const h of halves) {
    const v = h.v, c = cx(h);
    if (!v) continue;
    const cl = v.cloud;
    const sky = cl == null ? '' : (v.snow ?? 0) >= 1 && cl >= 75 ? '🌨' : (v.rain ?? 0) >= 0.05 && cl >= 75 ? '🌧' : h.k === 'night' ? (cl < 45 ? '✨' : '☁️') : SKY.find(([lim]) => cl < lim)[1];
    out.push(`<text class="sky" x="${c}" y="${Y.half + 2}" text-anchor="middle">${sky}<title>${T('云量', 'cloud')} ${cl}%</title></text>`);
    // Snow bar (and rain, if any, as a green cap).
    const sn = v.snow ?? 0, bw = HW - 14;
    if (sn > 0.05) out.push(`<rect class="sb ${h.k}" x="${c - bw / 2}" y="${sY(sn)}" width="${bw}" height="${Y.snow0 + Y.snowH - sY(sn)}" rx="2"><title>${T('新雪', 'new snow')} ${sn}″</title></rect>`);
    // Spread between models: whisker min–max and one dot per model (a strip plot, the poor man's violin).
    const M = v.snowM || [];
    if (M.length >= 3) {
      const top = Y.snow0 + 2, lo = M[0], hi = M[M.length - 1], over = sY(hi) < top;
      out.push(`<g class="spr"><title>${T(`${M.length} 个模型：${M.join(' / ')}″`, `${M.length} models: ${M.join(' / ')}″`)}</title><line x1="${c}" x2="${c}" y1="${Math.max(top, sY(hi))}" y2="${sY(lo)}"/><line x1="${c - 4}" x2="${c + 4}" y1="${sY(lo)}" y2="${sY(lo)}"/>${over ? `<text class="ovr" x="${c}" y="${top + 1}" text-anchor="middle">▲${Math.round(hi)}</text>` : `<line x1="${c - 4}" x2="${c + 4}" y1="${sY(hi)}" y2="${sY(hi)}"/>`}
        ${M.filter(m => sY(m) >= top).map((m, k) => `<circle cx="${c + (k % 2 ? 4 : -4)}" cy="${sY(m)}" r="2"/>`).join('')}</g>`);
    }
    if (sn >= 0.1) out.push(`<text class="sv" x="${c}" y="${Y.snow0 + Y.snowH + 14}" text-anchor="middle">${sn >= 10 ? Math.round(sn) : sn.toFixed(1).replace(/\.0$/, '')}</text>`);
    if ((v.rain ?? 0) >= 0.05) out.push(`<text class="rn" x="${c}" y="${Y.snow0 + Y.snowH - 3}" text-anchor="middle">🌧${v.rain}</text>`);
    // Temperature: min–max bar for the half, numbers above / below.
    if (v.tMin != null && v.tMax != null) out.push(`<line class="tb${v.tMax > 32 ? ' warm' : ''}" x1="${c}" x2="${c}" y1="${tY(v.tMax)}" y2="${tY(v.tMin) + 0.01}"/>
      <text class="tv" x="${c}" y="${tY(v.tMax) - 4}" text-anchor="middle">${v.tMax}</text>${v.tMin !== v.tMax ? `<text class="tv lo" x="${c}" y="${tY(v.tMin) + 11}" text-anchor="middle">${v.tMin}</text>` : ''}`);
    if (v.wind != null) {
      // Arrow points the way the wind blows (downwind); the title gives where it comes from.
      const arrow = v.dir == null ? '' : `<g class="wdir" transform="translate(${c - 11} ${Y.wind}) rotate(${(v.dir + 180) % 360})"><title>${T('风从', 'from')} ${compass(v.dir)} (${v.dir}°)</title><path d="M0,-6 L3.5,2 L0,0.5 L-3.5,2 Z"/></g>`;
      out.push(`${arrow}<text class="wv${v.wind >= 25 ? ' warnc' : ''}${v.wind >= 35 ? ' bad' : ''}" x="${c + 5}" y="${Y.wind + 4}" text-anchor="middle">${v.wind}</text>`);
    }
    if (v.gust != null) out.push(`<text class="gv${v.gust >= 40 ? ' bad' : v.gust >= 25 ? ' warnc' : ''}" x="${c}" y="${Y.gust + 4}" text-anchor="middle">${v.gust}</text>`);
    if (v.poor != null) {
      const lv = v.whiteout >= 50 ? 'wo' : v.poor >= 50 ? 'poor' : v.poor >= 20 ? 'mix' : 'ok';
      const word = { wo: 'WO', poor: T('差', 'poor'), mix: T('一般', 'fair'), ok: T('好', 'good') }[lv];
      out.push(`<rect class="vb ${lv}" x="${h.x + 4}" y="${Y.vis - 7}" width="${HW - 8}" height="14" rx="3"><title>${T(`${v.poor}% 的小时在云里或大雪/吹雪，${v.whiteout}% whiteout`, `${v.poor}% of hours in cloud or heavy/blowing snow, ${v.whiteout}% whiteout`)}</title></rect><text class="vt ${lv}" x="${c}" y="${Y.vis + 4}" text-anchor="middle">${word}</text>`);
    }
  }
  // Freezing level line through all halves.
  const fz = ok.filter(h => h.v.fzl != null);
  if (fz.length > 1) out.push(`<polyline class="fzl" points="${fz.map(h => `${cx(h)},${fY(h.v.fzl).toFixed(1)}`).join(' ')}"/>`,
    ...fz.map(h => `<circle class="fzp" cx="${cx(h)}" cy="${fY(h.v.fzl)}" r="2.5"/><text class="fzv" x="${cx(h)}" y="${fY(h.v.fzl) - 5}" text-anchor="middle">${(h.v.fzl / 1000).toFixed(1)}k</text>`));
  // Model agreement per day, from the daily consensus.
  hv.forEach((h, i) => {
    const a = z.days.find(x => x.date === h.date)?.wx?.agree;
    if (!a) return;
    const word = EN ? a.en : a.zh;
    out.push(`<text class="ag ${a.level}" x="${L + (2 * i + 1) * HW}" y="${Y.agr + 4}" text-anchor="middle">${esc(word)}</text>`);
  });
  return `<div class="wkw"><svg class="wk" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${T('未来 7 天逐半天预报', 'Next 7 days, day and night')}">${out.join('')}</svg></div>
    <div class="legend mini"><span><i class="wkday"></i>${T('白天 6–18 点', 'day 6 am–6 pm')}</span><span><i class="wknight"></i>${T('夜间 18–6 点（灰底）', 'night 6 pm–6 am (shaded)')}</span><span><b class="fzk">━</b> ${T('冻结高度', 'freezing level')}</span><span><b class="skik">┅</b> ${T(`滑雪海拔 ${ftx(sk)} ft`, `skiing elevation ${ftx(sk)} ft`)}</span><span>↑ ${T('风吹去的方向', 'wind blowing toward')}</span></div>
    ${note(T(`<b>柱子</b>：各模型新雪的中位数（滑雪海拔 ${ftx(sk)} ft，按 SLR 换算），白天和夜间分开，数字在柱子下面；<b>小圆点</b>是每个模型自己的数，竖线从最少到最多，点散得越开越没谱，▲ 表示有模型高出图顶。NWAC 预报员的数字在下面的表里，两者不一样时以 NWAC 为准。<b>橙线</b>冻结高度，灰带是这个区的海拔范围：橙线在灰带里面或上面，那一段会下雨或雪变湿重。<b>气温</b>：竖线是这半天的最低到最高（模型中位数），红色 = 超过 32°F。<b>山脊风</b>：区域顶部高度的持续风（自由大气风 × 0.8，和页面其他地方的山脊风同一算法），箭头指向风吹去的方向；<b>阵风</b>是模型地面阵风的最大值。橙色 25+，红色 35+（持续）/ 40+（阵风）mph。<b>能见度</b>：多少小时在云里或大雪/吹雪，WO = 一半以上时间 whiteout。<b>模型一致度</b>：各模型新雪差多少。`,
      `<b>Bars</b>: median new snow across models (skiing elevation ${ftx(sk)} ft, converted with the snow-to-liquid ratio), day and night apart, with the number below; <b>dots</b> are the individual models and the line runs from the lowest to the highest: the wider they spread, the less certain; ▲ marks a model above the top of the chart. The NWAC forecaster's number is in the table below; where they differ, go with NWAC. <b>Orange line</b>: freezing level; the grey band is this zone's elevation range: where the line is inside or above it, expect rain or heavy wet snow. <b>Temperature</b>: each stroke is the half's low to high (model median), red = above 32°F. <b>Ridge wind</b>: sustained wind at the zone's top (free-air wind × 0.8, the same method as the ridge wind elsewhere on the page); the arrow points where the wind blows to. <b>Gusts</b>: the models' strongest surface gust. Orange 25+, red 35+ (sustained) / 40+ (gusts) mph. <b>Visibility</b>: hours in cloud or heavy/blowing snow; WO = whiteout more than half the time. <b>Model agreement</b>: how far apart the models' snow amounts are.`), '这张图怎么看', 'How to read this chart')}`;
}
function wxSection(z, d) {
  const ai = data.ai?.summary?.disagreements || [];
  const rows = z.days.map((x, i) => {
    const w = x.wx || {};
    const e = w.ens;
    const lo = w.modelCount >= 3 ? w.modelMinIn : e?.snow.p10, hi = w.modelCount >= 3 ? w.modelMaxIn : e?.snow.p90;
    const why = w.agree?.level === 'poor' && !EN ? ai.find(a => a.zone === z.name && a.date === x.date) : null;
    return `<tr class="${i === day ? 'sel' : ''}"><td>${esc(fmtDay(x.date))}${x.safety == null ? `<br><span class="fine">${T('无雪崩预报', 'no avalanche rating')}</span>` : ''}${x.blocked ? `<br><span class="fine bad">${T('路不通', 'road closed')}</span>` : ''}</td>
      <td class="n"><b>${w.snowRange ? `${w.snowRange[0]}–${w.snowRange[1]}` : num(w.snowIn)}″</b>${lo != null ? `<br><span class="fine">${lo}–${hi}″</span>` : ''}</td>
      <td>${agree(w.agree)}${why ? `<p class="aiwhy">${esc(why.why)}</p>` : ''}</td>
      <td class="n">${slrTag(w.bands?.ski?.slr ?? w.slr ?? e?.slr)}</td>
      <td class="n">${fzlCell(w.fzlFt, z)}</td>
      <td class="n">${w.snowLevelMaxFt != null ? ftx(w.snowLevelMaxFt) : '—'}</td>
      <td class="n">${windGust(w)}</td>
      <td class="n">${num(w.tempMinF)}–${num(w.tempMaxF)}</td>
      <td class="n">${skyCell(w)}</td>
      <td class="n">${visCell(w)}</td>
      <td class="n">${e?.pRain != null ? e.pRain + '%' : '—'}</td></tr>`;
  }).join('');
  return `<section class="wide"><h3>${T('未来 7 天 · 白天和夜间', 'Next 7 days · day and night')}</h3>
    ${weekChart(z)}
    <details class="more cons"><summary>${T('逐日表格：模型范围和一致度、SLR、雪线、NWAC 新雪', 'Daily table: model range and agreement, SLR, snow level, NWAC snow')}</summary>
    <div class="scroll"><table class="cons">
      <thead><tr><th>${T('日期', 'Day')}</th><th>${T('新雪', 'New snow')}<br><span class="fine">${T('前晚到中午', 'eve. to noon')}</span></th><th>${T('模型一致度', 'Agreement')}</th><th>${T('SLR', 'SLR')}</th><th>${T('冻结高度 ft', 'Freezing lvl ft')}<br><span class="fine">${T('中位 · 模型范围 · 最高', 'median · models · peak')}</span></th><th>${T('雪线 ft', 'Snow lvl ft')}<br><span class="fine">NWAC / NWS</span></th><th>${T('风 mph', 'Wind mph')}<br><span class="fine">${T('持续（阵风）', 'sustained (gust)')}</span></th><th>${T('气温 °F', 'Temp °F')}</th><th>${T('天空', 'Sky')}<br><span class="fine">${T('7–16 点云量', 'cloud 7 am–4 pm')}</span></th><th>${T('能见度', 'Visibility')}<br><span class="fine">${T('滑雪海拔 · 指数', 'skiing elev. · index')}</span></th><th>${T('下雨概率', 'Rain chance')}</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    ${slrLegend()}
    ${note(`${T(`<b>SLR</b>是 1 英寸水能下出几英寸雪，越高越轻，Cascades 平均约 10:1。按滑雪海拔（${ftx(z.bands?.ski)} ft）降水时的湿球温度和风估算：0°C 左右约 7:1，−2°C 约 10:1，−6°C 约 16:1，−10°C 左右最轻；阵风大会压实。<b>冻结高度</b>由每个模型的温度廓线（滑雪海拔、850、700 hPa）用同一种方法算出（ECMWF AIFS、GFS、ICON、HRDPS、HRRR），大字是中位数，小字是各模型之间的范围（不是一天里的起伏）和最高的那个小时；和其他模型差 2,000 ft 以上的单个模型不计。红色 = 高过区域顶部（${ftx(z.topFt)} ft），橙色 = 最高时超过底部（${ftx(z.baseFt)} ft）。`,
      `<b>Snow-to-liquid ratio</b>: inches of snow per inch of water; higher is lighter, the Cascades average about 10:1. Estimated from the wet-bulb temperature and wind at the skiing elevation (${ftx(z.bands?.ski)} ft): about 7:1 near 0°C, 10:1 at −2°C, 16:1 at −6°C, lightest near −10°C; strong wind packs it. <b>Freezing level</b> worked out the same way from each model's temperature profile (skiing elevation, 850 and 700 hPa: ECMWF AIFS, GFS, ICON, HRDPS, HRRR); large = median, small = the spread between models (not the swing through the day) and the peak hour; a single model 2,000+ ft from all the others is left out. Red = above the top (${ftx(z.topFt)} ft), orange = above the base (${ftx(z.baseFt)} ft) at its peak.`)}<br>
    ${T('新雪优先用 NWAC 预报员数字，其次是各模型中位数，第 3 天以后用集合预报中位数。小字是范围：近两天是 7 个模型的最小到最大，之后是集合预报的 10%–90%。', 'New snow: the NWAC forecaster first, then the model median, then the ensemble median after day 2. Small print is the range: min–max of 7 models for two days, then the ensemble 10–90%.')}`, 'SLR、冻结高度、新雪来源', 'SLR, freezing level, snow sources')}
    </details>
    <details class="more"><summary>${T('展开：NWAC 山地天气、NWS 和每个模型', 'More: NWAC mountain weather, NWS and each model')}</summary>
      ${nwacWxBlock(z, d)}${nwsBlock(z, d)}${modelTable(z)}
    </details>
  </section>`;
}

function nwsBlock(z, d) {
  const w = z.nws;
  if (!w) return `<p class="mute">${T('没有取到 NWS 数据。', 'No NWS data.')}</p>`;
  const wx = d.wx || {};
  const periods = (w.periods || []).map(p => `<div><b>${esc(p.name)}</b><span>${esc(p.short)}, ${esc(p.temp)}°F, ${esc(p.wind)}${p.pop ? `, ${T('降水', 'precip')} ${esc(p.pop)}%` : ''}</span></div>`).join('');
  return `<p class="fine" style="margin:12px 0 4px">${T('NWS 网格预报', 'NWS grid forecast')} · ${esc(fmtDay(data.days[day]))}</p>
    <div class="facts">
      <span><span class="k">${T('新雪（前晚到中午）', 'Snow (eve. to noon)')}</span>${num(wx.nwsSnowIn, '″')}</span>
      <span><span class="k">${T('雪线', 'Snow level')}</span>${num(wx.snowLevelMinFt)}–${num(wx.nwsSnowLevelMaxFt)} ft</span>
      <span><span class="k">${T('气温', 'Temp')}</span>${num(wx.tempMinF)}–${num(wx.tempMaxF)}°F</span>
      <span><span class="k">${T('风 / 阵风', 'Wind / gust')}</span>${num(wx.windAvgMph)} / ${num(wx.gustMaxMph)} mph</span>
      <span><span class="k">${T('云量', 'Sky')}</span>${num(wx.skyAvg, '%')}</span>
    </div>
    <div class="periods">${periods}</div>
    <p class="fine">NWS ${esc(w.office)} · ${T('更新', 'updated')} ${esc(fmtTime(w.updated))}</p>`;
}

function nwacWxBlock(z, d) {
  const wx = d.wx || {};
  if (!wx.nwacText?.length && !wx.snowRange && !wx.nwacWind?.length) return '';
  return `<div class="nwx">
    <p class="fine" style="margin:0 0 4px">${T('NWAC 山地天气预报', 'NWAC mountain weather')} · ${esc(data.mwf?.author || '')} · ${esc(data.mwf?.issued || '')}</p>
    ${wx.nwacText.flatMap(trParas).map(t => trP(t)).join('')}
    <div class="facts">
      ${wx.snowRange ? `<span><span class="k">${T('新雪', 'Snow')} @5000′ · ${esc(z.nwacStation)}</span>${wx.snowRange[0]}–${wx.snowRange[1]}″</span>` : ''}
      ${wx.snowLevelSrc === 'NWAC' && wx.snowLevelMaxFt ? `<span><span class="k">${T('雪线', 'Snow level')}</span>${ftx(wx.snowLevelMaxFt)} ft</span>` : ''}
      ${wx.nwacWind.length ? `<span><span class="k">${T('山脊风', 'Ridge wind')}</span>${esc(wx.nwacWind.join('; '))}</span>` : ''}
    </div></div>`;
}

function modelTable(z) {
  const ms = z.models || [];
  if (!ms.length) return '';
  const rows = [];
  const nw = z.days.map(d => d.wx);
  if (nw.some(w => w?.snowRange)) rows.push({ label: T('NWAC 预报员', 'NWAC forecaster'), note: T('人工预报，@5000′', 'human forecast, @5000′'), days: nw.map(w => ({ snowIn: w?.snowRange ? (w.snowRange[0] + w.snowRange[1]) / 2 : null, txt: w?.snowRange ? `${w.snowRange[0]}–${w.snowRange[1]}` : null })), human: true });
  if (z.nws) rows.push({ label: 'NWS', note: T('官方网格预报', 'official grid forecast'), days: z.days.map(d => ({ snowIn: d.wx?.nwsSnowIn ?? null })), next72In: null });
  rows.push(...ms.map(m => ({ ...m, note: EN ? '' : m.note })));
  const all = rows.flatMap(r => r.days.map(x => x?.snowIn ?? 0)).concat(ms.map(m => m.next72In ?? 0));
  const peak = Math.max(4, ...all);
  const cell = (v, txt, slr) => v == null ? '<td class="n mute">—</td>' :
    `<td class="n"><span class="mb"><i style="width:${Math.min(100, v / peak * 100)}%"></i></span>${esc(txt ?? v)}″${slr && v >= 1 ? `<br><span class="fine">${Math.round(slr)}:1</span>` : ''}</td>`;
  const body = rows.map(r => `<tr${r.human ? ' class="hum"' : ''}><td>${esc(r.label)}<br><span class="fine">${esc(r.note || '')}</span></td>
    ${data.days.map((_, i) => cell(r.days[i]?.snowIn, r.days[i]?.txt, r.days[i]?.slr)).join('')}
    ${r.next72In !== undefined ? cell(r.next72In) : '<td class="n mute">—</td>'}
    <td class="n">${r.days[day]?.rainIn ? `<span class="no">${esc(r.days[day].rainIn)}″ ${T('雨', 'rain')}</span>` : (r.days[day]?.gustMaxMph != null ? esc(r.days[day].gustMaxMph) + ' mph' : '—')}</td></tr>`).join('');
  return `<p class="fine" style="margin:12px 0 4px">${T('各模型新雪（前晚到中午）和 SLR', 'New snow by model (evening to noon) and snow-to-liquid ratio')}</p>
    <div class="scroll"><table class="models">
      <thead><tr><th>${T('预报', 'Forecast')}</th>${data.days.map(d => `<th>${esc(fmtDay(d))}</th>`).join('')}<th>${T('未来 72 小时', 'Next 72 h')}</th><th>${esc(fmtDay(data.days[day]))}<br><span class="fine">${T('阵风 / 雨', 'gust / rain')}</span></th></tr></thead>
      <tbody>${body}</tbody></table></div>
    <p class="fine">${T(`模型数值是滑雪海拔（约 ${ftx(z.bands?.ski)} ft）的降雪。HRDPS 和 HRRR 只预报约 48 小时。`, `Model values are for the skiing elevation (about ${ftx(z.bands?.ski)} ft). HRDPS and HRRR run about 48 hours.`)}</p>`;
}

const BAND_EN = { 底部: 'base', 中部: 'mid', 上部: 'upper', 高山: 'above' };
// Since the last storm began / above the last crust, from the station's rolling history.
function stormCell(s) {
  const st = s.storm;
  if (!st) return '—';
  const parts = [];
  if (st.stormSnowIn != null && st.stormStart) {
    const when = st.ongoing ? T('还在下', 'still snowing') : T(`${ago(st.stormEnd).replace('前', '')}前停`, `ended ${ago(st.stormEnd)}`);
    parts.push(`<b>${st.partial ? '≥' : ''}${st.stormSnowIn}″</b>${st.stormSlr ? ` ${slrTag(st.stormSlr, true)}` : ''}<br><span class="fine">${T(`${fmtDay(new Date(st.stormStart).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }))} 起`, `since ${fmtDay(new Date(st.stormStart).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }))}`)} · ${when}</span>`);
  }
  return parts.join('') || '—';
}
function crustCell(s) {
  const st = s.storm;
  if (!st) return '—';
  if (st.aboveCrustIn == null) return `<span class="fine">${T(`${Math.round(st.hours / 24)} 天内没有壳`, `no crust in ${Math.round(st.hours / 24)} days`)}</span>`;
  return `<b>${st.aboveCrustIn}″</b><br><span class="fine">${st.crustKind === 'rain' ? T('rain crust', 'rain crust') : T('melt-freeze crust', 'melt crust')} · ${esc(ago(st.crustAt))}</span>`;
}
function nwacStationSection(z) {
  const st = z.nwacStations || [];
  if (!st.length) return '';
  const sp = (s, k, c) => window.bcSpark ? window.bcSpark(window.bcSeries(s.hourly, k), 90, 24, c) : '';
  const rows = st.map(s => `<tr class="${s.band === '底部' ? 'lowst' : ''}"><td><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a><br><span class="fine">${ftx(s.snowElev || s.tempElev)} ft${s.band ? ` · <b>${esc(EN ? BAND_EN[s.band] : s.band)}</b>` : ''} · ${s.time ? esc(ago(s.time)) : '—'}</span></td>
    <td class="n">${num(s.snow24In, '″')}${s.snowDerived && s.snow24In != null ? '<span class="fine">*</span>' : ''}<br><span class="fine">SWE ${num(s.swe24In, '″')}</span></td>
    <td class="n">${s.densityPct != null ? `${s.slrSrc === 'temp' ? '<span class="fine">≈</span>' : ''}${slrTag(100 / s.densityPct, true)}<br><span class="fine"${s.slrSrc === 'temp' && s.slrRange ? ` title="${esc(T(`读数只能说明 ${s.slrRange[0]}–${s.slrRange[1]}:1，按下雪时气温取值`, `readings allow ${s.slrRange[0]}–${s.slrRange[1]}:1; value from the temperature`))}"` : ''}>${esc(slrInfo(100 / s.densityPct)[2])}${s.slrSrc === 'temp' ? T(' · 按气温', ' · by temp') : ''}</span>` : `<span class="fine">${(s.snow24In ?? 0) < 1.5 ? T('24h 没下', 'no new snow') : T('无雪量计', 'no gauge')}</span>`}</td>
    <td class="n">${num(s.depthIn, '″')}</td>
    <td class="n">${stormCell(s)}</td>
    <td class="n">${crustCell(s)}</td>
    <td class="n">${s.rainIn ? `<span class="bad">${s.rainIn}″</span>` : '—'}</td>
    <td class="n">${num(s.tempF, '°')}<br><span class="fine">${num(s.tempMin24F)}–${num(s.tempMax24F)}</span></td>
    <td class="n">${num(s.gustMax24Mph)}</td>
    <td>${sp(s, 2, '#2171b5')}<br>${sp(s, 1, '#e6550d')}</td></tr>`).join('');
  return `<section class="wide nst"><h3>${T('NWAC 气象站 · 过去 24 小时（高的在上）', 'NWAC stations · last 24 h (highest first)')}</h3><div class="scroll"><table>
    <thead><tr><th>${T('站点 · 海拔带', 'Station · band')}</th><th>${T('新雪', 'Snow')}</th><th>${T('SLR', 'SLR')}</th><th>${T('雪深', 'Depth')}</th><th>${T('本轮风暴', 'This storm')}<br><span class="fine">${T('新雪 · SLR', 'snow · SLR')}</span></th><th>${T('壳上', 'Above crust')}</th><th>${T('降雨', 'Rain')}</th><th>${T('气温 °F', 'Temp °F')}</th><th>${T('最大阵风', 'Max gust')}</th><th><span style="color:#2171b5">${T('雪深', 'depth')}</span> / <span style="color:#e6550d">${T('气温', 'temp')}</span></th></tr></thead><tbody>${rows}</tbody></table></div>
    ${note(`${T('海拔带是相对这个区域的：底部的站（灰色）不代表滑雪的地方，评分优先用高处的站。SLR = 新雪 ÷ SWE：17:1 很轻，10:1 普通，7:1 偏重。* 没有 24 小时新雪板，用雪深变化估算。本轮风暴和壳上新雪来自站点每小时数据的累积记录（最多 14 天，刚开始记录时会偏少，前面标 ≥）。', 'Bands are relative to this zone: base stations (grey) are not where people ski, and scores prefer the higher stations. SLR = new snow ÷ SWE: 17:1 very light, 10:1 average, 7:1 dense. * No 24 h board; estimated from the depth change. Storm totals and snow above the crust come from the station hourly record kept here (up to 14 days; marked ≥ while the record is still short).')}`, '站点数据怎么看', 'Reading station data')}</section>`;
}

function stationSection(z) {
  const st = z.stations || [];
  if (!st.length && z.nwacStations?.length) return '';
  if (!st.length) {
    return `<section><h3>${T('气象站', 'Stations')}</h3><p class="mute">${T('附近没有取到气象站数据。', 'No station data nearby.')}</p>
      <p><a href="https://nwac.us/data-portal/" target="_blank" rel="noopener">${T('NWAC 气象站数据', 'NWAC station data')}</a></p></section>`;
  }
  const rows = st.map(s => `<tr><td>${esc(s.name)}<br><span class="fine">${ftx(s.elevFt)} ft · ${esc(ago(s.time))}</span></td>
    <td class="n">${num(s.tempF, '°')}<br><span class="fine">${num(s.tempMin24F)}–${num(s.tempMax24F)}</span></td>
    <td class="n">${num(s.windMph)}/${num(s.gustMph)}<br><span class="fine">24h max ${num(s.gustMax24Mph)}</span></td>
    <td class="n">${num(s.depthIn, '″')}<br><span class="fine">24h ${num(s.depth24In)} · 72h ${num(s.depth72In)}</span></td></tr>`).join('');
  return `<section><h3>${T('气象站', 'Stations')}</h3><div class="scroll"><table>
    <thead><tr><th>${T('站点', 'Station')}</th><th>${T('气温 °F', 'Temp °F')}</th><th>${T('风/阵风 mph', 'Wind/gust mph')}</th><th>${T('雪深', 'Depth')}</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function roadSection(z, d) {
  const p = z.pass;
  const notes = d.snowReasons.filter(isRoad);
  const rn = z.roadNotes;
  // NPS road status / alerts, read from the park's pages every 6 hours.
  const nps = (rn?.pages || []).filter(pg => pg.lines?.length).map(pg => `<div class="npsbox"><p class="fine" style="margin:0 0 4px"><b>${esc(EN ? pg.labelEn || pg.label : pg.label)}</b> · ${T('抓取于', 'read')} ${esc(fmtTime(rn.fetched))}</p>
      <ul>${pg.lines.map(l => `<li class="en">${esc(l)}</li>`).join('')}</ul></div>`).join('');
  const npsLinks = (z.roadPages || []).map(pg => `<a href="${esc(pg.url)}" target="_blank" rel="noopener">${esc(EN ? pg.labelEn || pg.label : pg.label)}</a>`).join(' · ');
  let body;
  if (p) {
    body = `<p><b>${esc(p.name)}</b>${p.elevFt ? ` · ${esc(p.elevFt)} ft` : ''}${p.tempF != null ? ` · ${esc(p.tempF)}°F` : ''}</p>
      <p>${T('路面', 'Road')}: ${esc(p.road || '—')}</p>
      ${p.weather ? `<p>${T('天气', 'Weather')}: ${esc(p.weather)}</p>` : ''}
      ${p.restrictions.map(r => `<p><b>${esc(r.dir || '')}</b> ${esc(r.text)}</p>`).join('') || `<p>${T('无通行限制', 'No restrictions')}</p>`}
      <p class="fine">WSDOT ${T('更新', 'updated')} ${esc(fmtTime(p.updated))}</p>`;
  } else {
    body = `<p class="mute">${data.status['WSDOT 山口']?.errors?.[0]?.includes('WSDOT_ACCESS_CODE') ? T('还没有设置 WSDOT access code。', 'WSDOT access code not set.') : T('这个区域没有对应的 WSDOT 山口数据。', 'No WSDOT pass data for this zone.')}</p>`;
  }
  const zi = data.roads?.zones?.[z.id];
  if (zi && Date.now() - Date.parse(data.roads.fetched) < 12 * 3600e3) body += `<p class="fine" style="margin-top:8px">${T(`路面温度 · WSDOT 道路气象站（30 km 内，${esc(fmtTime(data.roads.fetched))}）`, `Pavement temperature · WSDOT road-weather stations (within 30 km, ${esc(fmtTime(data.roads.fetched))})`)}</p><ul class="icel">${iceRows(zi.stations)}</ul>`;
  return `<section><h3>${T('路况', 'Roads')}</h3>${body}
    ${notes.length ? reasonsHtml(notes) : ''}
    ${nps}
    ${npsLinks ? `<p class="fine">${T('当天开不开以官方为准：', 'Check the official status the same day: ')}${npsLinks}</p>` : ''}
    <p class="fine">${T(`车程是从 ${esc(originName())} 出发、正常路况下的估计${originOf()?.id !== data.drive?.origins?.[0]?.id ? '（OpenStreetMap 路线，按 Mercer Island 的实测车程校准）' : ''}。`, `Drive time from ${esc(originName())} in normal conditions${originOf()?.id !== data.drive?.origins?.[0]?.id ? ' (OpenStreetMap routing, calibrated to the checked Mercer Island times)' : ''}.`)} <a href="https://wsdot.com/travel/real-time/mountainpasses" target="_blank" rel="noopener">${T('WSDOT 山口路况', 'WSDOT mountain passes')}</a></p></section>`;
}

// ▶ on a camera: swap the still for the provider's live player (loaded only on click: video is heavy).
document.addEventListener('click', e => {
  const b = e.target.closest('button.camlive');
  if (!b || !/^https:\/\//.test(b.dataset.live || '')) return;
  const box = b.closest('.camimg');
  box.innerHTML = `<iframe src="${esc(b.dataset.live)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="no-referrer-when-downgrade" loading="lazy"></iframe>`;
});

function camSection(z) {
  const cams = z.cams || [];
  const t = Math.floor(Date.now() / 300000); // a fresh image every 5 minutes
  const src = c => c.noBust ? c.img : `${c.img}${c.img.includes('?') ? '&' : '?'}t=${t}`;
  const fail = `onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'camfail',textContent:'${T('图片加载失败，点开原页面', 'Image failed to load; open the source')}'}))"`;
  const tag = c => c.km != null ? ` · ${esc(c.km)} km` : c.shot ? ` · ${T('直播截图（每 6 小时）', 'live-stream still (every 6 h)')}` : c.src === 'extra' ? ` · ${T('直链', 'direct')}` : c.src === 'page' ? ` · ${T('官方页面', 'official page')}` : '';
  // Live players: a ▶ button loads the player in place when the provider allows embedding; else a link to the page.
  const liveBtn = c => !c.live ? '' : c.embed
    ? `<button class="camlive" data-live="${esc(c.live)}" title="${T('在这里播放直播', 'Play the live stream here')}">▶ ${T('直播', 'Live')}</button>`
    : `<a class="camlive" href="${esc(c.link || c.live)}" target="_blank" rel="noopener">▶ ${T('直播（官方页面）', 'Live (official page)')}</a>`;
  const figs = cams.map(c => `<figure><div class="camimg">${c.img
      ? `<a href="${esc(c.link || c.img)}" target="_blank" rel="noopener"><img loading="lazy" referrerpolicy="no-referrer" src="${esc(src(c))}" alt="${esc(tx(c, 'title'))}" ${fail}></a>`
      : `<span class="camfail">${T('只有直播，点 ▶ 播放', 'Live stream only: press ▶')}</span>`}${liveBtn(c)}</div><figcaption>${esc(tx(c, 'title'))}${tag(c)}</figcaption></figure>`).join('');
  const wsdot = cams.some(c => !c.src);
  return `<section class="wide"><h3>${T('摄像头和链接', 'Cameras and links')}</h3>
    ${figs ? `<div class="cams">${figs}</div>` : ''}
    ${!wsdot ? `<p class="fine">${T('附近没有 WSDOT 公路摄像头（或没有设置 WSDOT access code）。', 'No WSDOT highway cameras nearby (or no WSDOT access code).')}</p>` : ''}
    ${(z.camPages || []).length ? `<p class="fine">${T('官方摄像头页面：', 'Official webcam pages: ')}${z.camPages.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(new URL(u).hostname.replace(/^www\./, ''))}</a>`).join(' · ')}</p>` : ''}
    ${note(`${T('雪场 / NPS 摄像头每 6 小时自动从官方摄像头页面找（config/zones.json 的 camPages）；只有直播视频的，每次截一张图，能嵌入的点 ▶ 直接看直播。其余是 WSDOT 公路摄像头。', 'Ski-area / NPS cameras are found every 6 hours on their official webcam pages (camPages in config/zones.json); live-video-only cameras get a fresh still each time, and ▶ plays the stream here where the provider allows it. The rest are WSDOT highway cameras.')}`, '摄像头来源', 'Camera sources')}
    <div class="links" style="margin-top:10px">${z.links.map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(tx(l, 'label'))}</a>`).join('')}</div></section>`;
}

function fillDetail(el) {
  const box = el.querySelector('.detail');
  if (box.dataset.done === String(day)) return;
  const z = data.zones.find(x => x.id === el.id);
  const d = z.days[day];
  box.innerHTML = `
    ${d.blocked ? `<section class="wide"><p class="surf bad">${T('🚧 这一天路不通（滑雪指数照算，只作参考）', '🚧 Road closed this day (snow still scored, for reference)')}</p></section>` : ''}
    ${snowSection(z, d)}${avySection(z, d)}${wxSection(z, d)}${obsSection(z)}${nwacStationSection(z)}${stationSection(z)}${roadSection(z, d)}${camSection(z)}`;
  box.dataset.done = String(day);
}

// o: { zones, el, today, title, label(z) → html } for the North America tab; defaults are the Washington zones.
function renderOutlook(o = {}) {
  const zones = o.zones || waZones(), box = $(o.el || '#outlook');
  const dates = zones.find(z => z.ens?.length)?.ens.map(e => e.date) || [];
  if (!dates.length) { box.innerHTML = ''; return; }
  const today = o.today ?? data.days[0];
  const col = v => v == null ? 'transparent' : v < 0.5 ? 'var(--c0)' : v < 2 ? 'var(--c1)' : v < 4 ? 'var(--c2)' : v < 8 ? 'var(--c3)' : v < 12 ? 'var(--c4)' : 'var(--c5)';
  const head = dates.map((d, i) => {
    const [, m, dd] = d.split('-').map(Number);
    return `<th class="${d < today ? 'past' : ''} ${i >= 8 ? 'lr' : ''}">${EN ? WEEK[wdOf(d)].slice(0, 2) : WEEK[wdOf(d)].slice(1)}<br>${m}/${dd}</th>`;
  }).join('');
  const showX = localStorage.getItem('otlx') !== '0';
  const kft = ft => ft == null ? '' : ft >= 9950 ? `${Math.round(ft / 1000)}k` : `${(ft / 1000).toFixed(1)}k`;
  const arr = deg => deg == null ? '' : `<svg width="11" height="11" viewBox="-6 -6 12 12" aria-hidden="true"><g transform="rotate(${deg + 180})"><path d="M0,-5 L3,3 L0,1 L-3,3Z" fill="currentColor"/></g></svg>`;
  // Ridge wind shading in NWAC's purple: light under 15 mph, darker with speed.
  const wcol = v => v == null || v < 15 ? 'transparent' : v < 25 ? 'var(--w1)' : v < 40 ? 'var(--w2)' : 'var(--w3)';
  const rows = zones.map(z => {
    const cls = (e, i) => `${e.date < today ? 'past' : ''} ${i >= 8 ? 'lr' : ''}`;
    const ens = z.ens || [];
    // Snow level as one curve across the snow row, drawn over the cells (cell by cell, joined at the edges):
    // median with the 25–75% band, scaled to this row's own range so the swings show; dashed = skiing elevation.
    const CH = 56, PAD = 7;
    const slAll = ens.flatMap(e => [e.snowLevel?.p25, e.snowLevel?.p75]).concat(z.bands?.ski).filter(v => v != null);
    const sLo = Math.max(0, Math.min(...slAll) - 300), sHi = Math.max(...slAll) + 300;
    const yS = v => (CH - PAD - (Math.min(sHi, Math.max(sLo, v)) - sLo) / (sHi - sLo || 1) * (CH - 2 * PAD)).toFixed(1);
    const slv = ens.map(e => e.snowLevel);
    const edge = (i, k, side) => { const a = slv[i]?.[k], b = slv[i + side]?.[k]; return a == null ? null : b == null ? a : (a + b) / 2; };
    const skiY = yS(z.bands?.ski ?? 0);
    const slCurve = (e, i) => {
      const sl = e.snowLevel;
      if (sl?.p50 == null) return '';
      const slc = sl.p50 > z.topFt ? 'bad' : sl.p50 > (z.bands?.ski ?? z.baseFt) ? 'warnc' : '';
      return `<svg class="slc" viewBox="0 0 100 ${CH}" preserveAspectRatio="none" aria-hidden="true">
          <line x1="0" x2="100" y1="${skiY}" y2="${skiY}" class="ski" vector-effect="non-scaling-stroke"/>
          ${sl.p25 != null && sl.p75 != null ? `<polygon class="band" points="0,${yS(edge(i, 'p75', -1))} 50,${yS(sl.p75)} 100,${yS(edge(i, 'p75', 1))} 100,${yS(edge(i, 'p25', 1))} 50,${yS(sl.p25)} 0,${yS(edge(i, 'p25', -1))}"/>` : ''}
          <polyline class="med ${slc}" points="0,${yS(edge(i, 'p50', -1))} 50,${yS(sl.p50)} 100,${yS(edge(i, 'p50', 1))}" vector-effect="non-scaling-stroke"/></svg><span class="xl ${slc}">${kft(sl.p50)}</span>`;
    };
    const cells = ens.map((e, i) => {
      // Spread: the members' 25–75% range in brackets after the median (older data has only 10–90%).
      const lo = e.p25 ?? e.p10, hi = e.p75 ?? e.p90;
      // Written as ± half the 25–75% width: shorter than a range; the exact range is in the tooltip.
      const pm = (a, b) => `±${Math.max(1, Math.round((b - a) / 2))}`;
      const rg = hi >= 1 ? `<span class="rg">(${pm(lo, hi)})</span>` : '';
      // Snow and rain icons: ❄ when snow is the median outcome, 🌧 with the median rain (water) when it rains.
      const wet = e.p50 >= 0.5 || e.rain >= 0.05 || e.pRain >= 40;
      // Sky (ECMWF members' touring-hours cloud cover, median) on dry days; on wet days ❄/🌧 already say it.
      const sk = !wet && e.sky ? SKY.find(([lim]) => e.sky.p50 < lim) : null;
      const ic = `${e.p50 >= 0.5 ? '<span class="ic sn" aria-hidden="true">❄</span>' : ''}${e.rain >= 0.05 ? `<span class="ic rn2">🌧${String(e.rain).replace(/^0/, '')}</span>` : e.pRain >= 40 ? '<span class="ic rn2">🌧</span>' : ''}${sk ? `<span class="ic sky">${sk[1]}</span>` : ''}`;
      return `<td class="${cls(e, i)}" style="background:${col(e.p50)};color:${e.p50 >= 4 ? '#fff' : 'inherit'}"
      title="${esc(z.name)} ${esc(e.date)}: ${T('新雪中位数', 'median')} ${e.p50}″ (25–75%: ${e.p25 ?? '—'}–${e.p75 ?? '—'}″, 10–90%: ${e.p10}–${e.p90}″), ≥6″ ${e.pSnow6}%${e.water != null ? `, ${T('降水', 'precip')} ${e.water}″` : ''}, ${T('下雨', 'rain')} ${e.pRain ?? '—'}%${e.rain ? ` (${e.rain}″)` : ''}${e.slr ? `, ${Math.round(e.slr)}:1` : ''}${e.sky ? `, ${T('云量', 'cloud')} ${e.sky.p50}% (${T('晴天概率', 'clear-day chance')} ${e.sky.pClear}%)` : ''}, ${T('最高', 'high')} ${e.tMax}°F · ECMWF ${e.ecmwf}″ / GEFS ${e.gefs}″">
      ${showX ? slCurve(e, i) : ''}${ic}<span class="v">${e.p50 >= 0.5 ? Math.round(e.p50) : e.p50 != null && hi >= 1 ? '0' : ''}${rg}</span></td>`;
    }).join('');
    const w = z.weeks || [];
    const wk = x => x ? `<td class="wk" title="25–75%: ${Math.round(x.p25 ?? x.p10)}–${Math.round(x.p75 ?? x.p90)}″ · 10–90%: ${Math.round(x.p10)}–${Math.round(x.p90)}″"><b>${Math.round(x.p50)}″</b><br><span class="fine">(±${Math.max(1, Math.round(((x.p75 ?? x.p90) - (x.p25 ?? x.p10)) / 2))})</span></td>` : '<td class="wk">—</td>';
    const xcells = ens.map((e, i) => {
      const k = e.p50 >= 0.5 ? slrInfo(e.slr) : null, sl = e.snowLevel, wd = e.wind;
      return `<td class="x ${cls(e, i)}" title="${esc(e.date)}: ${T('SLR', 'SLR')} ${e.slr ? Math.round(e.slr) + ':1' : '—'}${sl ? ` · ${T('雪线', 'snow level')} ${ftx(sl.p50)} ft (${ftx(sl.p25)}–${ftx(sl.p75)})` : ''}${wd ? ` · ${T('山脊风', 'ridge wind')} ${T(`${dirTxt(compass(wd.dir))}风`, `from ${compass(wd.dir)}`)} ${wd.p25}–${wd.p75} mph` : ''}${e.gust != null ? ` · ${T('最大阵风', 'max gust')} ${e.gust} mph` : ''}">
        <span class="xs" style="color:${k ? k[1] : 'var(--mute)'}">${k ? `${Math.round(e.slr)}:1` : '·'}</span>
        <span class="xw" style="background:${wcol(wd?.p50)}">${wd ? `${arr(wd.dir)}${wd.p50}` : ''}${e.gust != null ? `<span class="xg${e.gust >= 40 ? ' bad' : ''}">(${e.gust})</span>` : ''}</span></td>`;
    }).join('');
    return `<tr><th class="zn">${o.label ? o.label(z) : `<a href="#${esc(z.id)}">${esc(z.name)}</a><br><span class="fine">${esc((tx(z.days[0]?.surface, 'label') || '').slice(0, EN ? 30 : 18))}</span>`}</th>${cells}${wk(w[0])}${wk(w[1])}</tr>
      ${showX ? `<tr class="xrow"><th class="zn fine">${T('SLR · 山脊风', 'SLR · ridge wind')}</th>${xcells}<td></td><td></td></tr>` : ''}`;
  }).join('');
  box.innerHTML = `<h2>${o.title || T('全州未来 16 天 · 集合预报', 'Statewide · next 16 days · ensembles')} <button class="otlx">${showX ? T('简洁', 'Compact') : T('显示 SLR / 雪线 / 风', 'Show SLR / snow level / wind')}</button></h2>
    <div class="scroll"><table class="heat${showX ? ' sl' : ''}"><thead><tr><th class="zn">${o.head || T('区域 · 现在雪况', 'Zone · snow now')}</th>${head}<th class="wk">${T('第 1 周', 'Week 1')}</th><th class="wk">${T('第 2 周', 'Week 2')}</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="legend">${T('每天新雪中位数（英寸）：', 'Median new snow per day (in):')}
      ${[['<0.5', 'var(--c0)'], ['0.5–2', 'var(--c1)'], ['2–4', 'var(--c2)'], ['4–8', 'var(--c3)'], ['8–12', 'var(--c4)'], ['12+', 'var(--c5)']].map(([t, c]) => `<span><i style="background:${c}"></i>${t}</span>`).join('')}
      <span>❄ ${T('以雪为主', 'snow')}</span><span>☀️🌤⛅☁️ ${T('不下雪的日子：出行时段（7–16 点）云量，ECMWF 成员中位数', 'dry days: touring-hours (7–16) cloud cover, ECMWF member median')}</span><span>🌧.3 ${T('雨量中位数（水，英寸）；只有 🌧 = 下雨概率 ≥ 40%', 'median rain (water, in); 🌧 alone = rain chance ≥ 40%')}</span>
      <span>${T('括号 ±：成员 25%–75% 范围宽度的一半（英寸），鼠标悬停看具体范围；雪量分布偏向多的一侧，所以上下不完全对称。周合计是每个成员一周加起来再算', 'brackets ±: half the width of the members’ 25–75% range (in); hover for the exact range. Snow amounts skew high, so it is not quite symmetric. Weekly: each member’s week added up first')}</span></div>
    ${showX ? `<div class="legend">${T('雪格子里的橙线：雪线（每行按自己的范围缩放，阴影 = 成员 25%–75%，虚线 = 滑雪海拔，线在虚线上方就是滑雪海拔可能下雨；右下角数字是千英尺，<b class="warnc">橙</b> 高于滑雪海拔，<b class="bad">红</b> 高于区域顶部）', 'orange line in the snow cells: snow level (each row on its own scale, shading = members 25–75%, dashed = skiing elevation, so a line above the dash means rain is possible there; the corner number is thousand ft, <b class="warnc">orange</b> above the skiing elevation, <b class="bad">red</b> above the top)')} ·
      ${T('第二行：', 'Second row: ')}${T('SLR（颜色同上面的说明）', 'snow-to-liquid ratio (colours as elsewhere)')} ·
      ${T('山脊风 mph（白天平均持续风，箭头指向风吹去的方向），括号里是当天最大阵风中位数（10 m，红 ≥ 40）：', 'ridge wind mph (daytime mean sustained, arrow points downwind); in brackets the median daily max gust (10 m, red ≥ 40):')} ${[['15–25', 'var(--w1)'], ['25–40', 'var(--w2)'], ['40+', 'var(--w3)']].map(([t, c]) => `<span><i style="background:${c}"></i>${t}</span>`).join('')}</div>` : ''}
    ${note(`${T('ECMWF 集合（51 个成员）和 GEFS（31 个成员），滑雪海拔，雪量按湿球温度的 SLR 换算。雪线和山脊风只有 ECMWF 集合（GEFS 在 Open-Meteo 上没有高空层）：雪线 = 温度廓线（滑雪海拔、850、700 hPa）降到 0°C 的高度减 1,000 ft；山脊风 = 区域顶部高度的自由大气风 × 0.8，白天（6–18 点）平均，取成员中位数。第 9 天以后（浅色）只看趋势。', 'ECMWF ensemble (51 members) and GEFS (31 members) at the skiing elevation, snow from a wet-bulb snow-to-liquid ratio. Snow level and ridge wind come from the ECMWF ensemble only (GEFS has no upper levels on Open-Meteo): snow level = the 0°C height of the temperature profile (skiing elevation, 850, 700 hPa) minus 1,000 ft; ridge wind = 0.8 × free-air wind at the zone top, daytime (6 am–6 pm) mean, member median. After day 9 (faded) look at trends only.')}`, '集合预报怎么算的', 'How the ensembles work')}`;
  box.querySelector('.otlx').onclick = () => { localStorage.setItem('otlx', showX ? '0' : '1'); renderOutlook(o); };
}

function renderAfd() {
  const names = T({ SEW: '西雅图（喀斯喀特西坡、奥林匹克）', OTX: '斯波坎（喀斯喀特东坡）', PDT: '彭德尔顿（南部东坡）' }, { SEW: 'Seattle (west slopes, Olympics)', OTX: 'Spokane (east slopes)', PDT: 'Pendleton (southern east slopes)' });
  const m = data.mwf;
  $('#afd').innerHTML = (m?.synopsis ? `<h2>${T('天气概述 · NWAC', 'Weather synopsis · NWAC')}</h2><div class="syn">${trParas(m.synopsis).map(x => trP(x)).join('')}${m.extended ? `<details class="more"><summary>${T('后几天展望', 'Extended')}</summary>${trParas(m.extended).map(x => trP(x)).join('')}</details>` : ''}<p class="fine">${esc(m.author || '')} · ${esc(m.issued || '')} · <a href="https://nwac.us/weather/forecast" target="_blank" rel="noopener">${T('NWAC 山地天气原文', 'NWAC mountain weather')}</a></p></div>` : '')
    + `<h2>${T('NWS 预报员讨论', 'NWS forecast discussions')}</h2>` + Object.entries(data.afd || {}).filter(([, v]) => v).map(([k, v]) =>
    `<details><summary>${esc(names[k] || k)} · ${esc(fmtTime(v.issued))}</summary><pre>${esc(v.text)}</pre></details>`).join('');
}

const STATUS_EN = { NWAC: 'NWAC', 'WSDOT 山口': 'WSDOT passes', NWS: 'NWS', 'NWS 预报讨论': 'NWS discussions', 气象站: 'Synoptic stations', SNOTEL: 'SNOTEL', 'NWAC 山地天气': 'NWAC mountain weather', 'NWAC 气象站': 'NWAC stations', 'Open-Meteo 模型': 'Open-Meteo models', 'Windy 模型': 'Windy models', 雪面历史: 'Surface history', 集合预报: 'Ensembles', '集合预报（山脊风/雪线）': 'Ensembles (ridge wind / snow level)', 'NWAC 用户观测': 'NWAC observations', 中文翻译: 'Chinese translation', 分层风: 'Wind by elevation', 'AI 总结': 'AI summary', '测试构建（缓存数据）': 'Test build (cached data)', '摄像头（雪场/NPS 页面）': 'Webcams (ski area / NPS pages)', '摄像头（直链）': 'Webcams (direct links)', 天气示意图: 'Weather figures', '车程（OSRM）': 'Drive times (OSRM)', 'WSDOT 摄像头': 'WSDOT cameras', 'WSDOT 路面气象站': 'WSDOT road-weather stations', 'WSDOT 交通事件': 'WSDOT highway alerts', '路面（未来几小时）': 'Road ice (next hours)' };
const err = e => (EN ? String(e).replace(/^未设置 (\S+)/, '$1 not set') : e);
function renderFoot() {
  $('#weights').innerHTML = [[T('雪况', 'Snow'), 70], [T('能见度 / 天气', 'Visibility / weather'), 30]]
    .map(([k, v]) => `<div><span>${k}</span><span><i style="width:${v}%"></i></span><b>${v}%</b></div>`).join('')
    + `${note(`${T('再减去风扣分：按出行时段的平均持续风分档，滑雪海拔 10/17/25/32/40 mph 起扣 5/12/22/32/45 分，山脊 20/30/40/50 mph 起扣 5/10/18/26 分，取两者较大的一个，不相加；风向乱再扣 4–8；下雪天打 6 折（滑雪海拔 ≥ 25 mph 不打折）。17 mph 是干雪起吹的风速（Li & Pomeroy 1997）。', 'Minus a wind penalty in steps on the touring-hours mean sustained wind: skiing elevation from 10/15/20/30/40 mph → 3/6/12/20/30, ridge from 20/30/40/50 mph → 3/6/10/15; the larger of the two counts (not the sum); halved on storm days.')}`, '风扣分规则', 'Wind penalty')}`;
  $('#status').innerHTML = `<div class="st">${Object.entries(data.status).map(([k, s]) =>
    `<span>${esc(EN ? STATUS_EN[k] || k : k)}</span><span class="${s.fail ? 'no' : s.ok ? 'ok' : 'mute'}">${s.ok ? T(`成功 ${s.ok}`, `ok ${s.ok}`) : ''}${s.fail ? T(` 失败 ${s.fail}`, ` failed ${s.fail}`) : ''}${!s.ok && !s.fail ? T('未启用', 'off') : ''}${s.errors.length ? ` · ${esc(EN && s.errorsEn?.length ? s.errorsEn[0] : err(s.errors[0]))}` : ''}</span>`).join('')}</div>`;
}


// ---------- North America tab (data/na.json, scripts/build-na.mjs) ----------
let region = store.get('region', 'wa');
let na = null, naDay = 0, naSort = store.get('na-sort', 'ski'), naMap = null, naLayers = null;
const REGION_ZH = { AK: '阿拉斯加', BC: '卑诗省', AB: '艾伯塔', QC: '魁北克', WA: '华盛顿', OR: '俄勒冈', CA: '加州', ID: '爱达荷', MT: '蒙大拿', WY: '怀俄明', UT: '犹他', CO: '科罗拉多', NM: '新墨西哥', AZ: '亚利桑那', VT: '佛蒙特', NH: '新罕布什尔', NY: '纽约' };
const REGION_ORDER = Object.keys(REGION_ZH);
const regionName = r => EN ? r : REGION_ZH[r] || r;
const naDanger = dg => !dg ? `<span class="fine">${T('无评级', 'no rating')}</span>`
  : dg.level ? `<span class="dnum" title="${esc(T(`最高等级 ${DANGER[dg.level]}（没有分海拔）`, `Highest rating ${DANGER[dg.level]} (no elevation bands)`))}"><i style="background:${DCOL[dg.level]};color:${dg.level === 2 ? '#222' : '#fff'}">${dg.level}</i></span>`
  : dnum(dg);
const kft1 = ft => ft == null ? '—' : ft < 500 ? '<0.5k' : `${(ft / 1000).toFixed(1)}k`;
function naSorted() {
  const zs = [...na.zones];
  if (naSort === 'geo') return zs.sort((a, b) => REGION_ORDER.indexOf(a.region) - REGION_ORDER.indexOf(b.region) || b.lat - a.lat);
  return zs.sort((a, b) => (b.days[naDay]?.ski ?? -1) - (a.days[naDay]?.ski ?? -1));
}
const naGeo = () => [...na.zones].sort((a, b) => REGION_ORDER.indexOf(a.region) - REGION_ORDER.indexOf(b.region) || b.lat - a.lat);

function naMapDraw() {
  if (!window.L) return;
  if (!naMap) {
    naMap = L.map('naMap', { scrollWheelZoom: false, zoomSnap: 0.5, worldCopyJump: true });
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 16, attribution: 'Tiles © Esri' }).addTo(naMap);
    naMap.fitBounds(L.latLngBounds(na.zones.map(z => [z.lat, z.lon])).pad(0.05));
    naMap.on('click', () => naMap.scrollWheelZoom.enable());
    naLayers = { areas: L.layerGroup().addTo(naMap), pts: L.layerGroup().addTo(naMap) };
    const DHEX = ['#9aa6b0', '#50b848', '#fff200', '#f7941e', '#ed1c24', '#231f20'];
    L.geoJSON(na.areas, {
      style: f => { const l = f.properties.level; return { color: '#33414c', weight: 0.8, fillColor: l > 0 ? DHEX[l] : '#9aa6b0', fillOpacity: l > 0 ? 0.42 : 0.12 }; },
      onEachFeature: (f, ly) => { const p = f.properties; ly.bindPopup(`<b>${esc(p.name)}</b><br>${esc(p.centerName || p.center)}<br>${T('今天', 'Today')}：${p.level > 0 ? `${p.level} ${DANGER[p.level]}` : T('无评级', 'no rating')}${p.off ? T('（休季）', ' (off season)') : ''}${p.link ? `<br><a href="${esc(p.link)}" target="_blank" rel="noopener">${T('原文预报', 'Forecast')}</a>` : ''}`); },
    }).addTo(naLayers.areas);
  }
  naMap.invalidateSize();
  naLayers.pts.clearLayers();
  for (const z of na.zones) {
    const d = z.days[naDay];
    const html = `<div class="namk" style="--c:${icol(d?.ski)}"><span style="color:${icol(d?.ski)}">${d?.ski ?? '—'}</span>${d?.newIn >= 1 ? `<small>${Math.round(d.newIn)}″</small>` : ''}</div>`;
    L.marker([z.lat, z.lon], { icon: L.divIcon({ className: '', html, iconSize: null, iconAnchor: [14, 12] }), title: z.name })
      .bindPopup(`<b>${esc(z.name)}</b>${resortTag(z)} · ${esc(regionName(z.region))}<br>${T('滑雪指数', 'Ski index')} <b>${d?.ski ?? '—'}</b> · ${T('安全', 'Safety')} <b>${d?.safety ?? '—'}</b><br>${(d?.reasons || []).map(r => `${r.good === false ? '−' : r.good ? '+' : '·'} ${esc(R(r))}`).join('<br>')}${z.av ? `<br><a href="${esc(z.av.link)}" target="_blank" rel="noopener">${esc(z.av.centerName)} · ${esc(z.av.zone)}</a>` : ''}`)
      .addTo(naLayers.pts);
  }
}

const naMeta = () => { if (na) $('#meta').textContent = T(`雪崩预报更新于 ${fmtTime(na.generated)}（${ago(na.generated)}）· 集合预报每 12 小时更新，上次 ${fmtTime(na.ensFetched)}`, `Avalanche forecasts updated ${fmtTime(na.generated)} (${ago(na.generated)}) · ensembles every 12 h, last ${fmtTime(na.ensFetched)}`); };
// Ski-resort destinations: weather at the resort; the danger rating is the backcountry forecast around it.
const resortTag = z => z.kind === 'resort' || z.resortToo ? ` <span class="rtag" title="${T(z.kind === 'resort' ? '雪场：天气按雪场算；雪崩等级是周边野雪的预报，雪场内有巡逻控雪' : '这片野雪区里也有热门雪场', z.kind === 'resort' ? 'Ski resort: weather at the resort; the danger rating is the surrounding backcountry forecast (patrol controls in-bounds)' : 'This backcountry zone also holds a popular resort')}">${T('雪场', 'resort')}</span>` : '';
function naTable() {
  const rows = naSorted().map(z => {
    const d = z.days[naDay] || {}, e = z.ens[naDay] || {};
    const sl = e.snowLevel?.p50, wd = e.wind;
    const k = e.p50 >= 0.5 ? slrInfo(e.slr) : null;
    const why = (d.reasons || []).filter(r => !/^新雪约|^About .* new snow/.test(r.t)).map(r => `<span class="${r.good === false ? 'b' : r.good ? 'g' : ''}">${esc(R(r))}</span>`).join(' · ');
    return `<tr><td class="zn"><b>${esc(z.name)}</b>${resortTag(z)}<small>${esc(regionName(z.region))} · ${T('滑雪海拔', 'ski elev.')} ${z.skiFt.toLocaleString()} ft</small></td>
      <td>${naDanger(d.danger)}${z.av ? `<small class="fine" style="display:block"><a href="${esc(z.av.link)}" target="_blank" rel="noopener">${esc(z.av.center === 'AvCan' ? z.av.centerName : z.av.center)} · ${esc(z.av.zone)}</a></small>` : `<small class="fine" style="display:block">${T('不在预报区内', 'outside forecast areas')}</small>`}</td>
      <td class="n"><span class="big" style="color:${icol(d.safety)}">${d.safety ?? '—'}</span></td>
      <td class="n"><span class="big" style="color:${icol(d.ski)}">${d.ski ?? '—'}</span></td>
      <td class="n">${d.newIn != null ? `${d.newIn >= 1 ? Math.round(d.newIn) : d.newIn}″` : '—'}${k ? `<br><span style="color:${k[1]}">${Math.round(e.slr)}:1</span>` : ''}</td>
      <td class="n hide-s">${wd ? `${wd.p50} mph` : '—'}${e.gust != null ? `<br><span class="fine">(${e.gust})</span>` : ''}</td>
      <td class="n hide-s"${sl != null && sl > z.skiFt && (e.water ?? 0) >= 0.1 ? ' style="color:var(--bad)"' : ''}>${kft1(sl)}<br><span class="fine">/ ${kft1(z.skiFt)}</span></td>
      <td class="why">${why}</td></tr>`;
  }).join('');
  return `<table class="natab"><thead><tr><th>${T('区域', 'Zone')}</th><th>${T('Avy 等级', 'Avy rating')}</th><th class="n">${T('安全', 'Safety')}</th><th class="n">${T('滑雪', 'Ski')}</th><th class="n">${T('新雪 · SLR', 'New · SLR')}</th><th class="n hide-s">${T('山脊风（阵风）', 'Ridge wind (gust)')}</th><th class="n hide-s">${T('雪线 / 滑雪海拔', 'Snow level / ski elev.')}</th><th>${T('说明', 'Notes')}</th></tr></thead><tbody>${rows}</tbody></table>`;
}

// full: rebuild the page and the map; otherwise only the day buttons, sort buttons, table and map labels.
function renderNA(full = true) {
  updateAsk();
  const box = $('#na');
  if (!na) { box.innerHTML = `<p class="fine">${T('正在加载北美数据…', 'Loading North America…')}</p>`; return; }
  const dates = (na.zones.find(z => z.days.length)?.days || []).map(d => d.date).slice(0, 7);
  if (naDay >= dates.length) naDay = 0;
  naMeta();
  if (!full && $('#naTbl')) {
    for (const b of document.querySelectorAll('#naDays button')) b.setAttribute('aria-pressed', String(+b.dataset.d === naDay));
    for (const b of document.querySelectorAll('#naSort button')) b.setAttribute('aria-pressed', String(b.dataset.s === naSort));
    $('#naTbl').innerHTML = naTable();
    naMapDraw();
    return;
  }
  const st = Object.entries(na.status || {}).map(([k, s]) => `<span>${esc(EN ? STATUS_EN[k] || k : k)}</span><span class="${s.fail ? 'no' : s.ok ? 'ok' : 'mute'}">${s.ok ? T(`成功 ${s.ok}`, `ok ${s.ok}`) : ''}${s.fail ? T(` 失败 ${s.fail}`, ` failed ${s.fail}`) : ''}${s.errors?.length ? ` · ${esc(EN && s.errorsEn?.length ? s.errorsEn[0] : err(s.errors[0]))}` : ''}</span>`).join('');
  box.innerHTML = `<h2>${T('北美 · 滑雪指数和雪崩预报', 'North America · ski index and avalanche forecasts')}</h2>
    <p class="fine">${T('美国（含阿拉斯加）和加拿大 43 个热门野雪区，用同一套简化规则：雪崩预报来自各地预报中心，天气来自 ECMWF / GEFS 集合预报。没有积雪深度、雪面历史和用户观测，比华盛顿州那一页粗得多，只适合看大范围哪里在下雪。', '43 popular backcountry zones in the US (incl. Alaska) and Canada, all on one simplified rule set: avalanche forecasts from the local centers, weather from the ECMWF / GEFS ensembles. No snowpack depth, surface history or observations, so it is much coarser than the Washington page: use it to see where it is snowing.')}</p>
    <div class="ctlrow"><div class="seg light scrollx" id="naDays">${dates.map((d, i) => { const [, m, dd] = d.split('-').map(Number); return `<button data-d="${i}" aria-pressed="${i === naDay}">${i === 0 ? T('今天', 'Today') : WEEK[wdOf(d)]} ${m}/${dd}</button>`; }).join('')}</div></div>
    <div id="naMap" class="map"></div>
    <div class="legend">${T('底色：各预报区<b>今天</b>的最高 Avy 等级', 'Fill: each forecast area’s highest Avy rating <b>today</b>')} ${[1, 2, 3, 4, 5].map(l => `<span><i style="background:${DCOL[l]}"></i>${l} ${DANGER[l]}</span>`).join('')}<span><i style="background:var(--d0)"></i>${T('无评级 / 休季', 'no rating / off season')}</span> · ${T('标签：所选日期的滑雪指数，小字是新雪（英寸）', 'Labels: ski index on the chosen day, small = new snow (in)')}</div>
    <h2>${T('各区', 'Zones')} <span class="seg light" id="naSort"><button data-s="ski" aria-pressed="${naSort === 'ski'}">${T('按滑雪指数', 'By ski index')}</button><button data-s="geo" aria-pressed="${naSort === 'geo'}">${T('按地区', 'By region')}</button></span></h2>
    <div class="scroll" id="naTbl">${naTable()}</div>
    ${note(`<p>${T('<b>Avy 等级</b>：美国来自 avalanche.org 汇总的各预报中心（有三档海拔的显示三个数字：林线以上 / 附近 / 以下；犹他等只给最高等级的显示一个数字），加拿大来自 Avalanche Canada（含 Parks Canada、Avalanche Québec）。预报中心一般只发今天和明天；有的区域没有评级或在休季。<b>安全指数</b>的换算和华盛顿州一样（林线以上 45%、附近 40%、以下 15%；低 100、中等 72、显著 35、高 5），但不扣雪崩问题分。', '<b>Avy ratings</b>: US from the centers on avalanche.org (three digits = alpine / near / below treeline; one digit where a center gives only the highest rating, e.g. Utah); Canada from Avalanche Canada (incl. Parks Canada and Avalanche Québec). Centers usually rate today and tomorrow only; some areas have no rating or are off season. The <b>safety index</b> uses the Washington weights (alpine 45%, near 40%, below 15%; Low 100, Moderate 72, Considerable 35, High 5) without the problem deductions.')}</p>
      <p>${T('<b>滑雪指数</b>：新雪（前一天中午到当天中午，集合中位数）换成雪况分，下雨、雪线高过滑雪海拔、白天回暖、SLR 湿重会扣分，轻雪加分；占 70%。天气（阴天平光）占 30%。下雨时天气分再扣 30。再按山脊风扣分（20/30/40/50 mph 起扣 5/10/18/26，下雪天打 6 折）。没有积雪深度系数，所以初雪季底子薄的地方会被高估。滑雪海拔是我估的，可以在 config/na-zones.json 里改。', '<b>Ski index</b>: new snow (noon to noon, ensemble median) mapped to a surface score, minus rain, a snow level above the skiing elevation, daytime warming or dense snow, plus light snow; 70%. Weather (flat light; rain −30) 30%. Minus ridge wind (from 20/30/40/50 mph: 5/10/18/26, ×0.6 on storm days). No snowpack-depth factor, so thin early-season places read too high. Skiing elevations are estimates in config/na-zones.json.')}</p>`, '这页怎么算的', 'How this page works')}
    <section id="naOutlook" class="outlook16"></section>
    <h2>${T('数据来源', 'Data sources')}</h2><div class="st">${st}</div>
    <p class="fine">avalanche.org · Avalanche Canada (api.avalanche.ca) · Open-Meteo (ECMWF ENS, GEFS)</p>`;
  renderOutlook({ zones: naGeo().map(z => ({ ...z, bands: { ski: z.skiFt }, baseFt: z.skiFt })), el: '#naOutlook', today: '',
    title: T('北美未来 16 天 · 集合预报', 'North America · next 16 days · ensembles'), head: T('区域', 'Zone'),
    label: z => `${esc(z.name)}<br><span class="fine">${esc(regionName(z.region))}</span>` });
  naMap?.remove(); naMap = null;
  naMapDraw();
}

async function loadNA() {
  try {
    const res = await fetch('data/na.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    na = await res.json();
  } catch (e) {
    if (!na) { $('#na').innerHTML = `<p class="fine">${T('北美数据加载失败。', 'Could not load North America data.')}</p>`; return; }
  }
  if (region === 'na') renderNA();
}

// Keep the chat panel out of the initial render. The page works without this optional module.
const ask = $('#snow-princess');
let askVersion = 0;
async function updateAsk() {
  const version = ++askVersion;
  if (!ask?.open) return;
  const isNA = region === 'na', feed = isNA ? na : data;
  const box = $('#snow-ask');
  if (!feed) {
    box.textContent = T('等待预报数据，若加载失败请联网刷新。', 'Waiting for data. Refresh online if loading fails.');
    return;
  }
  try {
    const { mount } = await import('./snow-princess.js');
    if (version === askVersion) mount(box, { feed, index: isNA ? naDay : day, na: isNA, en: EN, fmtDay });
  } catch {
    box.textContent = T('请联网刷新后重试。', 'Refresh online to retry.');
  }
}
ask?.addEventListener('toggle', updateAsk);
// Put the panel in the right column under the chart (Washington) or above the table (North America).
// Phones: a one-line button right above the statewide weather. Wide screens: open in the right column.
let askOpened = false;
function placeAsk() {
  if (!ask) return;
  if (region === 'na') { const host = $('#na'); if (host && ask.nextElementSibling !== host) host.before(ask); return; }
  if (phone.matches) { const pick = $('#pick'); if (pick && ask.nextElementSibling !== pick) pick.before(ask); return; }
  const host = $('#pick')?.lastElementChild;
  if (!host) return;
  if (ask.parentElement !== host) host.append(ask);
  if (!askOpened) { askOpened = true; ask.open = true; }
}
phone.addEventListener?.('change', () => { if (data) render(); else placeAsk(); });
let scrolledY = false;
addEventListener('scroll', () => { const s = scrolledY ? scrollY > 40 : scrollY > 160; if (s !== scrolledY) { scrolledY = s; document.body.classList.toggle('scrolled', s); } }, { passive: true });
if (ask && location.hash === '#snow-princess') ask.open = true;

function setRegion(r) {
  region = r; store.set('region', r);
  updateAsk();
  document.body.classList.toggle('na', r === 'na');
  placeAsk();
  for (const b of document.querySelectorAll('#region button')) b.setAttribute('aria-pressed', String(b.dataset.r === r));
  const h1 = document.querySelector('.brand h1');
  const ttl = r === 'na' ? ['北美雪况全景', 'North America snow, the big picture'] : ['PNW 雪况全景', 'PNW snow, the big picture'];
  h1.textContent = T(...ttl); h1.dataset.en = ttl[1]; document.title = T(...ttl); // data-en: i18n.js applies it after this runs
  if (r === 'na') { if (!$('#naTbl')) renderNA(); if (!na) loadNA(); }
  else if (data) { renderHeader(); try { window.mapRender?.(data, day); } catch {} }
}
$('#region').addEventListener('click', e => { const b = e.target.closest('button[data-r]'); if (b) setRegion(b.dataset.r); });
$('#na').addEventListener('click', e => {
  const d = e.target.closest('#naDays button[data-d]');
  if (d) { naDay = +d.dataset.d; renderNA(false); return; }
  const s = e.target.closest('#naSort button[data-s]');
  if (s) { naSort = s.dataset.s; store.set('na-sort', naSort); renderNA(false); }
});

const aiLabel = a => a?.source === 'local' ? `${a.model || 'AI'}${T('（本地运行）', ' (run locally)')}` : 'Claude';
// ---- Road ice near the chosen start point (WSDOT pavement sensors + the next hours), shown only when it matters ----
const ICE = {
  ice: ['可能结冰', 'Ice likely', 'bad'], frost: ['结霜 / 黑冰', 'Frost / black ice', 'bad'], cold: ['路面低于冰点（湿了就结冰）', 'Below freezing (ice where wet)', 'warn'],
  watch: ['接近冰点', 'Near freezing', 'warn'], ok: ['正常', 'OK', ''],
};
const iceTag = r => r && ICE[r] ? `<span class="icetag ${ICE[r][2]}">${T(ICE[r][0], ICE[r][1])}</span>` : '';
const hourOf = t => t ? new Date(/Z$/.test(t) ? t : t + 'Z').toLocaleString(EN ? 'en-US' : 'zh-CN', { timeZone: 'America/Los_Angeles', weekday: 'short', hour: 'numeric', hour12: EN }) : '';
const iceRows = list => (list || []).map(s => `<li><b>${esc(s.name)}</b>${s.elevFt != null ? ` <span class="fine">${ftx(s.elevFt)} ft${s.km != null ? ` · ${s.km} km` : ''}</span>` : ''} · ${T('路面', 'pavement')} <b>${Math.round(s.surfF)}°F</b>${s.freezeF != null && s.freezeF < 31.5 ? ` <span class="fine">（${T('有融雪剂，冰点', 'treated, freezes at')} ${Math.round(s.freezeF)}°F）</span>` : ''}${s.airF != null ? ` · ${T('气温', 'air')} ${Math.round(s.airF)}°F` : ''} ${iceTag(s.risk)}</li>`).join('');
function renderRoadIce() {
  const box = $('#roadice');
  if (!box) return;
  const R = data.roads, o = originOf(), r = o && R?.origins?.[o.id];
  const a = r?.area, w = r?.wx, al = r?.alerts;
  const sev = ['ice', 'frost'].includes(a?.worst) || w?.level === 'refreeze' ? 2 : ['cold', 'watch'].includes(a?.worst) || w?.level || (al?.crashes ?? 0) >= 3 ? 1 : 0;
  const old = !R || Date.now() - Date.parse(R.fetched) > 12 * 3600e3;
  if (!sev || old) { box.hidden = true; box.innerHTML = ''; return; }
  const chips = [a ? `${T('路面最低', 'coldest pavement')} ${Math.round(a.minSurfF)}°F` : '',
    w?.freezeAt ? T(`${hourOf(w.freezeAt)}起气温到冰点`, `air at freezing from ${hourOf(w.freezeAt)}`) : '',
    al?.crashes ? T(`WSDOT 事故 ${al.crashes} 起`, `${al.crashes} WSDOT crash alerts`) : ''].filter(Boolean);
  const why = [];
  if (w?.level === 'refreeze') why.push(T(`过去 12 小时有降水 ${w.wet12In}″${w.snow12In ? `（雪 ${w.snow12In}″）` : ''}，气温${hourOf(w.freezeAt)}降到冰点以下（最低约 ${w.minF}°F）：路上的积水、雪泥和被压实的雪会再冻成冰，常常是透明的薄冰（黑冰），看起来只是湿路面。${w.clearing ? '之后转晴，路面散热更快、冻得更硬。' : ''}`,
    `${w.wet12In}″ of precipitation in the last 12 h${w.snow12In ? ` (${w.snow12In}″ as snow)` : ''}, then the air drops below freezing from ${hourOf(w.freezeAt)} (low about ${w.minF}°F): water, slush and packed snow left on the road refreeze, often as clear thin ice (black ice) that looks like a wet road.${w.clearing ? ' Clearing skies after that let the pavement cool faster.' : ''}`));
  if (w?.level === 'snow') why.push(T('正在下接近 32°F 的湿雪：落在路上先化成雪泥和水膜，车一压就变成滑的压实雪。', 'Wet snow near 32°F is falling: it turns to slush and a water film on the road, and packs into slick snow under traffic.'));
  if (w?.level === 'cold') why.push(T(`气温会降到 ${w.minF}°F：融雪、洒水和背阴处的水会结冰。`, `The air drops to ${w.minF}°F: melt-off, spray and shaded wet spots will freeze.`));
  why.push(T('桥面、高架、匝道、树荫和水边最先结冰（上下都散热）；坡道、弯道和红绿灯前最容易打滑。', 'Bridges, overpasses, ramps, shade and waterfronts freeze first (they lose heat from above and below); hills, curves and intersections are where cars slide.'));
  box.className = 'roadice wa-only sev' + sev;
  box.innerHTML = `<summary><b>🧊 ${T(`路面结冰风险 · ${esc(originName())}周边`, `Road ice · around ${esc(originName())}`)}</b>${a ? ' ' + iceTag(a.worst) : ''}${chips.length ? ` <span class="fine">${esc(chips.join(' · '))}</span>` : ''} <span class="more">▾</span></summary>
    <div class="rib"><ul class="why">${why.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    ${a ? `<p class="fine">${T(`WSDOT 道路气象站（路面温度传感器），${a.n} 个站在 25 km 内，最冷的几个：`, `WSDOT road-weather stations (pavement sensors), ${a.n} within 25 km; the coldest:`)}</p><ul class="icel">${iceRows(a.stations)}</ul>` : ''}
    ${al?.recent?.length ? `<p class="fine">${T('最近的 WSDOT 交通事件：', 'Recent WSDOT alerts:')}</p><ul class="icel">${al.recent.map(x => `<li><span class="en">${esc(x.road ? x.road + ': ' : '')}${esc(x.head)}</span>${x.start ? ` <span class="fine">${esc(fmtTime(x.start))}</span>` : ''}</li>`).join('')}</ul>` : ''}
    <p class="fine">${T(`快照：${esc(fmtTime(R.fetched))}（${ago(R.fetched)}），路况变化很快，出门前看`, `Snapshot ${esc(fmtTime(R.fetched))} (${ago(R.fetched)}); roads change fast, check`)} <a href="https://wsdot.com/travel/real-time/map/" target="_blank" rel="noopener">WSDOT ${T('实时路况地图', 'real-time map')}</a>${T('。按规则估计，不是路面模型；“有融雪剂”的冰点来自传感器测到的路面化学品。', '. Rule-based, not a pavement model; the treated freezing point comes from the sensor’s reading of the chemical on the road.')}</p></div>`;
  box.hidden = false;
}

function render() {
  if (region !== 'na') updateAsk();
  renderHeader();
  renderPick();
  renderRoadIce();
  placeAsk();
  try { window.mapRender?.(data, day); } catch (e) { console.warn('map', e); }
  renderOutlook();
  if (!window.phoneRender?.(data, day)) renderList();
  renderAfd();
  renderFoot();
  if (region === 'na') naMeta();
}

async function load() {
  try {
    const res = await fetch('data/latest.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    data = await res.json();
  } catch (e) {
    if (!data) { $('#meta').textContent = T('数据加载失败，请联网后重试。', 'Could not load data. Try again when online.'); return; }
  }
  if (data.days.length && day >= data.days.length) day = 0;
  // First load after 3 pm: today's touring day is over, so start on tomorrow (today stays one tap away).
  if (!dayPicked) {
    const now = new Date(), today = now.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
    const hr = +now.toLocaleString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hour12: false }) % 24;
    const i = data.days.indexOf(today);
    day = i < 0 ? 0 : Math.min(data.days.length - 1, i + (hr >= 15 ? 1 : 0));
  }
  render();
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

document.addEventListener('change', e => {
  if (e.target.id !== 'origin') return;
  originId = e.target.value; store.set('wa-origin', originId);
  render();
});
const pickDay = e => {
  const b = e.target.closest('button[data-day], .wkd[data-day]');
  if (!b) return;
  day = +b.dataset.day; dayPicked = true;
  render();
};
$('#days').addEventListener('click', pickDay);
$('#pick').addEventListener('click', pickDay);
document.addEventListener('click', e => { if (e.target.closest('.wkd[data-day]')) pickDay(e); });
$('#sort').addEventListener('click', e => {
  const b = e.target.closest('button[data-sort]');
  if (!b) return;
  sort = b.dataset.sort;
  store.set('wa-sort', sort);
  render();
});
$('#list').addEventListener('toggle', e => {
  if (e.target.matches('.zone') && e.target.open) {
    fillDetail(e.target);
    history.replaceState(null, '', '#' + e.target.id);
  }
}, true);
window.addEventListener('hashchange', () => {
  const el = document.getElementById(location.hash.slice(1));
  if (ask && el === ask) ask.open = true;
  if (el && el.matches('.zone')) { el.open = true; el.scrollIntoView(); }
});
window.addEventListener('online', load);
window.addEventListener('offline', () => data && renderHeader());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && data && Date.now() - Date.parse(data.generated) > 30 * 60e3) load();
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
window.phoneSetup?.({ phone, T, tx, EN, $, esc, store, icol, WEEK, wdOf, DANGER, fmtDay, ago, dnum, pyramid, reasonsHtml, CTR, driveFor, sorted, moreZones,
  avySection, snowSection, wxSection, obsSection, nwacStationSection, stationSection, roadSection, camSection });
setRegion(region);
load();
}

// Sticky header: on scroll only the date row stays in view (its offset depends on the wrapped layout).
function stickHeader() {
  const top = document.querySelector('.top'), days = document.getElementById('days');
  if (!top) return;
  const off = days && days.offsetParent ? days.getBoundingClientRect().top - top.getBoundingClientRect().top - 4 : top.offsetHeight;
  top.style.top = `${-Math.max(0, Math.round(off))}px`;
}
// Scroll rows lose the edge fade once scrolled to the end.
function edgeFade(el) {
  const f = () => el.classList.toggle('atend', el.scrollLeft + el.clientWidth >= el.scrollWidth - 4);
  el.addEventListener('scroll', f, { passive: true }); f();
}
addEventListener('resize', stickHeader);
addEventListener('load', () => { stickHeader(); document.querySelectorAll('.scrollx,#days').forEach(edgeFade); });
document.querySelector('#region')?.addEventListener('click', () => setTimeout(stickHeader, 0));
// Every opened fold that is taller than a screen-ish gets a 收起 button at its bottom: tap it to close the fold
// and land back on its heading instead of scrolling all the way up.
document.addEventListener('toggle', e => {
  const d = e.target;
  if (!(d instanceof HTMLDetailsElement) || !d.open || d.matches('details.orig')) return;
  setTimeout(() => {
    if (!d.open || d.querySelector(':scope > .foldup')) return;
    if (d.scrollHeight < Math.min(420, innerHeight * 0.6)) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'foldup';
    const en = window.LANG === 'en';
    const s = d.querySelector(':scope > summary');
    const name = (s?.querySelector('.zname')?.textContent || s?.textContent || '').replace(/[▾ⓘ]/g, '').split(/[·（(:：]/)[0].trim().slice(0, 20);
    b.textContent = (en ? 'Collapse' : '收起') + (name ? ` · ${name}` : '') + ' ▲';
    b.addEventListener('click', () => {
      d.open = false;
      const top = d.getBoundingClientRect().top;
      if (top < 0 || top > innerHeight) d.scrollIntoView({ block: 'start' });
    });
    d.appendChild(b);
  }, 0);
}, true);
