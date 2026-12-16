{
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DANGER = ['无', '低', '中等', '显著', '高', '极高'];
const DCOL = ['var(--d0)', 'var(--d1)', 'var(--d2)', 'var(--d3)', 'var(--d4)', 'var(--d5)'];
const ELEV = { lower: '林线以下', middle: '林线附近', upper: '林线以上' };
const LIKE = { unlikely: '不太可能', possible: '可能', likely: '很可能', 'very likely': '非常可能', certain: '几乎肯定' };
const ASPECTS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const ASP_ZH = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const VCOL = { 推荐: 'var(--good)', 可以考虑: 'var(--accent)', 谨慎: '#e0962b', 不推荐: 'var(--bad)', 无预报: 'var(--mute)', 无雪崩预报: 'var(--mute)' };
const AGCOL = { good: 'var(--good)', fair: '#c98a1b', poor: 'var(--bad)' };
// Index → colour (0 red … 100 green) for the two separate indices.
const icol = v => v == null ? 'var(--mute)' : v >= 75 ? 'var(--good)' : v >= 60 ? 'var(--accent)' : v >= 42 ? '#e0962b' : 'var(--bad)';
const meter = (label, v, sub = '') => `<div class="meter"><span class="ml">${label}</span><span class="mbar"><i style="width:${v ?? 0}%;background:${icol(v)}"></i></span><b style="color:${icol(v)}">${v ?? '—'}</b>${sub ? `<span class="fine">${sub}</span>` : ''}</div>`;
const agree = a => a ? `<span class="ag" style="--c:${AGCOL[a.level]}">${esc(a.zh)}</span>` : '';
const hasSafety = () => data.zones.some(z => z.days[day]?.safety != null);

let data = null;
let day = 0;
let sort = 'score';
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
sort = store.get('wa-sort', 'score');

const fmtTime = iso => {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('zh-CN', { timeZone: 'America/Los_Angeles', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
};
const fmtDay = ymd => {
  const [y, m, d] = ymd.split('-').map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${m}月${d}日 ${WEEK[w]}`;
};
const ago = iso => {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 60) return `${min} 分钟前`;
  if (min < 48 * 60) return `${Math.round(min / 60)} 小时前`;
  return `${Math.round(min / 1440)} 天前`;
};
const fmtDrive = m => `${Math.floor(m / 60) ? Math.floor(m / 60) + ' 小时 ' : ''}${m % 60 ? (m % 60) + ' 分' : ''}`.trim();
const num = (v, unit = '') => (v == null ? '—' : `${v}${unit}`);

// Danger "pyramid": three bands, alpine on top.
function pyramid(dg, size = 56) {
  const lv = dg ? [dg.atl, dg.ntl, dg.btl] : [null, null, null];
  const h = size, w = size, b = h / 3;
  const hw = y => (w / 2) * (y / h); // apex at the top
  const band = (i, v) => {
    const y0 = i * b, y1 = (i + 1) * b;
    const fill = v > 0 ? DCOL[v] : DCOL[0];
    const pts = [[w / 2 - hw(y0), y0], [w / 2 + hw(y0), y0], [w / 2 + hw(y1), y1], [w / 2 - hw(y1), y1]].map(p => p.map(n => n.toFixed(1)).join(',')).join(' ');
    return `<polygon points="${pts}" fill="${fill}" stroke="var(--card)" stroke-width="1.5"><title>${['林线以上', '林线附近', '林线以下'][i]}：${v > 0 ? DANGER[v] : '无评级'}</title></polygon>`;
  };
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="雪崩危险：林线以上 ${lv[0] > 0 ? DANGER[lv[0]] : '无'}，林线附近 ${lv[1] > 0 ? DANGER[lv[1]] : '无'}，林线以下 ${lv[2] > 0 ? DANGER[lv[2]] : '无'}">${lv.map((v, i) => band(i, v)).join('')}</svg>`;
}

const dangerText = dg => (dg && dg.ntl > 0 ? `${DANGER[dg.btl]} / ${DANGER[dg.ntl]} / ${DANGER[dg.atl]}` : '无评级');

function reasonsHtml(reasons, n = 99) {
  return `<ul class="why">${reasons.slice(0, n).map(r => `<li class="${r.good === true ? 'g' : r.good === false ? 'b' : ''}">${esc(r.t)}</li>`).join('')}</ul>`;
}

function sorted() {
  const zs = data.zones.map((z, i) => ({ z, i, d: z.days[day] }));
  if (sort === 'geo') return zs;
  // With an NWAC rating: overall score. Beyond NWAC's two days: snow conditions only.
  const key = x => x.d.score ?? (hasSafety() ? -1 : x.d.snow ?? -1);
  return zs.sort((a, b) => key(b) - key(a));
}

function renderHeader() {
  const age = ago(data.generated);
  $('#meta').textContent = `数据更新于 ${fmtTime(data.generated)}（${age}）· 从 ${data.origin.name} 出发`;
  $('#days').innerHTML = data.days.map((d, i) => {
    const rated = data.zones.some(z => z.days[i]?.safety != null);
    const [, m, dd] = d.split('-').map(Number);
    const wd = WEEK[new Date(Date.UTC(+d.slice(0, 4), m - 1, dd)).getUTCDay()];
    return `<button role="tab" data-day="${i}" aria-selected="${i === day}" class="${rated ? '' : 'norate'}" title="${rated ? '有 NWAC 雪崩预报' : '只有天气和雪况，没有雪崩预报'}"><span>${i === 0 && d === new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }) ? '今天' : wd}</span><small>${m}/${dd}</small></button>`;
  }).join('');
  for (const b of document.querySelectorAll('#sort button')) b.setAttribute('aria-pressed', String(b.dataset.sort === sort));
  const stale = Date.now() - Date.parse(data.generated) > 3 * 3600e3;
  const off = $('#offline');
  if (!navigator.onLine || stale) {
    off.hidden = false;
    off.textContent = !navigator.onLine
      ? `离线模式：显示的是 ${fmtTime(data.generated)} 缓存的数据。`
      : `数据已经 ${age} 没有更新，可能是自动更新暂停了。`;
  } else off.hidden = true;
}

function scatter() {
  const W = 360, H = 300, P = 34;
  const x = v => P + (v / 100) * (W - P - 10), y = v => H - P - (v / 100) * (H - P - 10);
  const pts = data.zones.map(z => ({ z, d: z.days[day] })).filter(p => p.d.safety != null && p.d.snow != null);
  // Spread labels that would overlap.
  const placed = [];
  const dots = pts.sort((a, b) => b.d.snow - a.d.snow).map(({ z, d }) => {
    const cx = x(d.safety), cy = y(d.snow);
    let ly = cy + 4;
    while (placed.some(q => Math.abs(q.x - cx) < 70 && Math.abs(q.y - ly) < 12)) ly += 12;
    placed.push({ x: cx, y: ly });
    const right = cx < W - 90;
    return `<a href="#${esc(z.id)}"><circle cx="${cx}" cy="${cy}" r="7" fill="${VCOL[d.verdict]}" stroke="var(--card)" stroke-width="2"><title>${esc(z.name)}：安全 ${d.safety} · 雪况 ${d.snow} · 综合 ${d.score}</title></circle>
      <text x="${right ? cx + 10 : cx - 10}" y="${ly}" text-anchor="${right ? 'start' : 'end'}">${esc(z.name)}</text></a>`;
  }).join('');
  return `<svg class="scatter" viewBox="0 0 ${W} ${H}" role="img" aria-label="各区域的安全指数和雪况指数">
    <rect x="${x(60)}" y="${y(100)}" width="${x(100) - x(60)}" height="${y(60) - y(100)}" class="q-good"/>
    <line x1="${x(60)}" y1="${y(0)}" x2="${x(60)}" y2="${y(100)}" class="q"/><line x1="${x(0)}" y1="${y(60)}" x2="${x(100)}" y2="${y(60)}" class="q"/>
    <text x="${x(98)}" y="${y(97)}" text-anchor="end" class="ql">安全 + 好雪</text>
    <text x="${x(2)}" y="${y(97)}" class="ql">好雪但危险</text>
    <text x="${x(98)}" y="${y(3)}" text-anchor="end" class="ql">安全但雪一般</text>
    <text x="${x(2)}" y="${y(3)}" class="ql">都不理想</text>
    <line x1="${x(0)}" y1="${y(0)}" x2="${x(100)}" y2="${y(0)}" class="ax"/><line x1="${x(0)}" y1="${y(0)}" x2="${x(0)}" y2="${y(100)}" class="ax"/>
    <text x="${(x(0) + x(100)) / 2}" y="${H - 6}" text-anchor="middle" class="al">安全指数 →（NWAC 雪崩预报）</text>
    <text transform="translate(12 ${(y(0) + y(100)) / 2}) rotate(-90)" text-anchor="middle" class="al">雪况指数 →（雪面 · 天气 · 交通）</text>
    ${dots}</svg>`;
}

function snowRank() {
  const zs = data.zones.map(z => ({ z, d: z.days[day] })).filter(p => p.d.snow != null).sort((a, b) => b.d.snow - a.d.snow);
  return `<div class="rail"><h3>雪况排名 · NWAC 不预报这一天的雪崩危险</h3>${zs.map(({ z, d }) =>
    `<a href="#${esc(z.id)}"><span>${esc(z.name)}</span><span class="bar"><i style="width:${d.snow}%;background:${icol(d.snow)}"></i></span><b>${d.snow}</b></a>`).join('')}
    <p class="fine">出发前查当天 NWAC 预报。大量新雪、下雨或升温会提高危险。</p></div>`;
}

function renderPick() {
  const rated = hasSafety();
  const zs = sorted().filter(x => (rated ? x.d.score : x.d.snow) != null).sort((a, b) => rated ? b.d.score - a.d.score : b.d.snow - a.d.snow);
  const top = zs[0];
  const side = rated ? `<div class="rail"><h3>安全 × 雪况</h3>${scatter()}<p class="fine">右上角是又安全雪又好的区域。点圆点看详情。</p></div>` : snowRank();
  if (!top) {
    $('#pick').innerHTML = `<div class="hero"><div><p class="lbl">${esc(fmtDay(data.days[day]))}</p><h2>暂无评分</h2><p>数据获取失败。</p></div></div>${side}`;
    return;
  }
  const { z, d } = top;
  const close = zs.filter(x => (rated ? x.d.score >= d.score - 3 : x.d.snow >= d.snow - 3)).length > 1;
  $('#pick').innerHTML = `<div class="hero">${pyramid(d.danger, 96)}<div>
    <p class="lbl">${esc(fmtDay(data.days[day]))} ${rated ? '首选' : '雪况最好'}${close ? '（几个区域分数接近）' : ''}</p>
    <h2>${esc(z.name)}</h2>
    ${rated ? `<span class="chip v-${esc(d.verdict)}">${esc(d.verdict)} · 综合 ${d.score}</span>` : '<span class="chip v-无雪崩预报">没有雪崩预报</span>'}
    <span class="mute" style="margin-inline-start:8px">车程约 ${esc(fmtDrive(d.driveMin))}</span>
    <div class="meters">${meter('安全', d.safety)}${meter('雪况', d.snow)}</div>
    ${d.surface ? `<p class="surf">雪面：<b>${esc(d.surface.label)}</b></p>` : ''}
    ${reasonsHtml([...d.safetyReasons.slice(0, 2), ...d.snowReasons.slice(1, 3)], 4)}
    <p style="margin:10px 0 0"><a href="#${esc(z.id)}">看详情</a></p>
  </div></div>${side}`;
}

function zoneSummary(z, d, rank) {
  const wx = d.wx || {};
  const road = z.pass ? (z.pass.closed ? '封路' : z.pass.chains ? '需雪链' : z.pass.traction ? '建议雪地胎' : '无限制') : null;
  const snowTxt = wx.snowRange ? `${wx.snowRange[0]}–${wx.snowRange[1]}″` : num(wx.snowIn, '″');
  return `<summary>
    <div class="rank">${rank}</div>
    ${pyramid(d.danger, 56)}
    <div>
      <p class="zname">${esc(z.name)}</p>
      <div class="zsub">${esc(z.sub)} · NWAC ${esc(z.nwac?.zone || '—')}</div>
      ${d.surface ? `<p class="surf">雪面：${esc(d.surface.label)}</p>` : ''}
      <div class="facts">
        <span><span class="k">危险</span>${esc(dangerText(d.danger))}</span>
        <span><span class="k">新雪</span>${snowTxt} ${agree(wx.agree)}</span>
        ${(wx.slr ?? wx.ens?.slr) != null && (wx.snowIn ?? 0) >= 1 ? `<span><span class="k">雪水比</span>${slrTag(wx.slr ?? wx.ens?.slr, true)} ${esc(slrInfo(wx.slr ?? wx.ens?.slr)[2])}</span>` : ''}
        ${wx.fzlFt ? `<span><span class="k">冻结高度</span>${esc(wx.fzlFt.mid.toLocaleString())} ft</span>` : ''}
        <span><span class="k">雪线</span>${wx.snowLevelMaxFt != null ? esc(wx.snowLevelMaxFt.toLocaleString()) + ' ft' : '—'}</span>
        <span><span class="k">${wx.windMph != null ? '山脊风' : '阵风'}</span>${num(wx.windMph ?? (Math.max(wx.gustMaxMph ?? -1, wx.modelGustMph ?? -1) < 0 ? null : Math.max(wx.gustMaxMph ?? -1, wx.modelGustMph ?? -1)), ' mph')}</span>
        <span><span class="k">车程</span>${esc(fmtDrive(d.driveMin))}</span>
        ${road ? `<span><span class="k">山口</span>${esc(road)}</span>` : ''}
      </div>
    </div>
    <div class="score">
      <b>${d.score ?? '—'}</b><span class="chip v-${esc(d.verdict)}">${esc(d.verdict)}</span>
      <span class="two"><span style="color:${icol(d.safety)}">安全 ${d.safety ?? '—'}</span> · <span style="color:${icol(d.snow)}">雪况 ${d.snow ?? '—'}</span></span>
    </div>
  </summary>`;
}

function renderList() {
  const open = new Set([...document.querySelectorAll('.zone[open]')].map(e => e.id));
  if (location.hash) open.add(location.hash.slice(1));
  $('#list').innerHTML = sorted().map(({ z, d }, k) =>
    `<details class="zone" id="${esc(z.id)}"${open.has(z.id) ? ' open' : ''}>${zoneSummary(z, d, sort === 'geo' ? '' : (d.score == null ? '' : k + 1))}<div class="detail" data-z="${esc(z.id)}"></div></details>`).join('');
  for (const el of document.querySelectorAll('.zone[open]')) fillDetail(el);
}

function aspectsOf(p) {
  const set = new Set(p.aspects.map(a => a.split(' ')[0]));
  if (set.size === 8) return '所有坡向';
  return ASPECTS.map((a, i) => (set.has(a) ? ASP_ZH[i] : null)).filter(Boolean).join('、');
}

function avySection(z, d) {
  const n = z.nwac;
  const head = `<h3>安全 · ${d.safety ?? '—'}</h3>${meter('安全指数', d.safety, d.safety == null ? '这一天没有 NWAC 评级' : '')}${reasonsHtml(d.safetyReasons)}`;
  if (!n) return `<section>${head}<p class="mute">没有取到 NWAC 数据。</p></section>`;
  const figs = z.days.slice(0, 2).map((x, i) => `<figure>${pyramid(x.danger, 44)}<figcaption><b>${esc(fmtDay(data.days[i]))}</b><br>${esc(dangerText(x.danger))}<br><span class="mute">以下 / 附近 / 以上</span></figcaption></figure>`).join('');
  const probs = n.problems.map(p => `<div class="prob"><b>${esc(p.zh)}</b> <span class="mute">${esc(p.name)}</span><br>
    <span class="mute">${esc(LIKE[p.likelihood] || p.likelihood || '')} · 规模 ${esc(p.size.join('–') || '—')} · ${esc(p.elev.map(e => ELEV[e]).join('、') || '—')} · ${esc(aspectsOf(p))}</span>
    ${p.discussion ? `<details class="more"><summary>原文说明</summary><p class="en">${esc(p.discussion)}</p></details>` : ''}</div>`).join('');
  return `<section>
    ${head}
    <p class="fine" style="margin-top:12px">NWAC 雪崩预报</p>
    <div class="dangers">${figs}</div>
    ${n.bottomLine ? `<p class="en"><b>Bottom line：</b>${esc(n.bottomLine)}</p>` : '<p class="mute">今天没有发布预报。</p>'}
    ${probs ? `<div class="probs">${probs}</div>` : ''}
    ${n.discussion ? `<details class="more"><summary>危险讨论（原文）</summary><p class="en" style="white-space:pre-line">${esc(n.discussion)}</p></details>` : ''}
    <p class="fine">${n.author ? esc(n.author) + ' · ' : ''}发布 ${esc(fmtTime(n.published))} · 到期 ${esc(fmtTime(n.expires))} · <a href="${esc(n.link)}" target="_blank" rel="noopener">NWAC 原文</a></p>
  </section>`;
}

function snowSection(z, d) {
  const p = d.parts;
  const rc = z.recap || [];
  const peak = Math.max(4, ...rc.map(r => r.snowIn));
  const recap = rc.length ? `<p class="fine" style="margin:12px 0 4px">过去 7 天（区域中部海拔，模型分析）</p>
    <div class="recap">${rc.map(r => `<div title="${esc(r.date)}：雪 ${r.snowIn}″${r.slr ? `（${Math.round(r.slr)}:1）` : ''}，雨 ${r.rainIn}″，${r.tMinF}–${r.tMaxF}°F，晴 ${r.sunHrs} 小时，阵风 ${r.gustMax} mph">
      <span class="rv">${r.snowIn >= 0.5 ? Math.round(r.snowIn) : ''}</span>
      <i class="rs" style="height:${r.snowIn / peak * 60}px"></i>${r.rainIn >= 0.05 ? `<i class="rr" title="雨 ${r.rainIn}″"></i>` : ''}
      <span class="rt ${r.tMaxF >= 34 ? 'warm' : ''}">${r.tMaxF}°</span>${r.slr && r.snowIn >= 0.5 ? `<span class="rslr" style="--c:${slrInfo(r.slr)[1]}">${Math.round(r.slr)}:1</span>` : ''}
      <span class="rd">${esc(r.date.slice(5).replace('-', '/'))}</span>${r.sunHrs >= 3 ? '<span class="sun" title="晴">☀</span>' : ''}</div>`).join('')}</div>
    <p class="fine">蓝柱：降雪（英寸）· 彩色小字：雪水比 · 红点：下雨 · 数字：最高气温（橙色 = 高于冰点）· ☀：晴天 3 小时以上</p>` : '';
  const s = d.surface;
  return `<section>
    <h3>雪况 · ${d.snow ?? '—'}</h3>
    <div class="meters">${meter('雪面', p.surface)}${meter('天气', p.weather)}${meter('交通', p.access)}</div>
    ${s && day > 0 ? '<p class="fine">这一天的雪面是按预报推算的。</p>' : ''}
    ${s ? `<p class="surf">背阴坡：<b>${esc(s.shaded.label)}</b>${s.solar && s.solar.label !== '和背阴坡差不多' ? `<br>向阳坡：<b>${esc(s.solar.label)}</b>` : ''}</p>` : ''}
    ${reasonsHtml(d.snowReasons.filter(r => !/^雪面：/.test(r.t)))}
    ${recap}
    <p class="fine">雪面是按过去 7 天的气温、降水、日照和风推算的（下雨或升温后再冻 → 壳；之后的新雪会盖住它），再用 NWAC 气象站、NWAC 预报用词和附近用户观测修正。只是估计，以现场为准。</p>
  </section>`;
}

const FLAG = { caught: '有人被卷入', triggered: '人为触发', avalanches: '看到雪崩', cracking: '裂纹', collapsing: '塌陷（whumpf）' };
function obsSection(z) {
  const obs = z.observations || [];
  const near = obs.filter(o => (o.km ?? 99) <= 25);
  const list = (near.length ? near : obs).slice(0, 6);
  const meta = data.observations;
  const body = list.length ? list.map(o => `<div class="ob">
      <p><b>${esc((o.place || o.zone || '').slice(0, 60))}</b> <span class="fine">${esc(o.date)} · ${o.observer === 'professional' || o.observer === 'forecaster' ? 'NWAC 预报员/专业' : o.observer === 'public' ? '公众' : esc(o.observer || '')}${o.km != null ? ` · 距约 ${o.km} km` : ''}</span></p>
      ${o.flags.length ? `<p>${o.flags.map(f => `<span class="flag">${esc(FLAG[f] || f)}</span>`).join('')}</p>` : ''}
      ${o.text.length > 320 ? `<p class="en">${esc(o.text.slice(0, 300))}…</p><details class="more"><summary>全文</summary><p class="en">${esc(o.text)}</p></details>` : `<p class="en">${esc(o.text)}</p>`}
    </div>`).join('') : '<p class="mute">最近两周附近没有观测。</p>';
  return `<section class="wide"><h3>现场观测 · NWAC 用户上报</h3>
    ${!near.length && obs.length ? '<p class="fine">25 km 内没有观测，下面是同一个 NWAC 区域的。</p>' : ''}
    <div class="obs">${body}</div>
    <p class="fine">观测未经核实，只代表当时当地。${meta ? `抓取于 ${esc(fmtTime(meta.fetched))}${meta.reused ? '（这次没抓到，沿用上一次）' : ''}。` : '这次没有抓到观测。'} <a href="https://nwac.us/observations/" target="_blank" rel="noopener">NWAC 观测原页面</a> · <a href="https://nwac.us/observations/submit" target="_blank" rel="noopener">提交观测</a></p>
  </section>`;
}

// Snow-to-liquid ratio: 10:1 means 10″ of snow per 1″ of water (10% density). Higher = lighter.
const SLR_SCALE = [[8, '#c0392b', '湿重'], [11, '#e08e0b', '偏重'], [14, '#8a8f98', '中等'], [17, '#3b8bd0', '轻'], [99, '#1f4e9c', '干粉']];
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
  const cls = f.mid > z.topFt ? 'bad' : f.hi > z.baseFt ? 'warnc' : '';
  return `<b class="${cls}">${f.mid.toLocaleString()}</b><br><span class="fine">${f.lo.toLocaleString()}–${f.hi.toLocaleString()}</span>`;
}

function wxSection(z, d) {
  // Compact: one row per day with the model consensus and how well the models agree.
  const ai = data.ai?.summary?.disagreements || [];
  const rows = z.days.map((x, i) => {
    const w = x.wx || {};
    const e = w.ens;
    const lo = w.modelCount >= 3 ? w.modelMinIn : e?.snow.p10, hi = w.modelCount >= 3 ? w.modelMaxIn : e?.snow.p90;
    const why = w.agree?.level === 'poor' ? ai.find(a => a.zone === z.name && a.date === x.date) : null;
    return `<tr class="${i === day ? 'sel' : ''}"><td>${esc(fmtDay(x.date))}${x.safety == null ? '<br><span class="fine">无雪崩预报</span>' : ''}</td>
      <td class="n"><b>${w.snowRange ? `${w.snowRange[0]}–${w.snowRange[1]}` : num(w.snowIn)}″</b>${lo != null ? `<br><span class="fine">${lo}–${hi}″</span>` : ''}</td>
      <td>${agree(w.agree)}${why ? `<p class="aiwhy">${esc(why.why)}</p>` : w.agree?.level === 'poor' && !data.ai ? '<p class="fine">设置 AI 总结后会解释分歧</p>' : ''}</td>
      <td class="n">${slrTag(w.slr ?? e?.slr)}</td>
      <td class="n">${fzlCell(w.fzlFt, z)}</td>
      <td class="n">${w.snowLevelMaxFt != null ? w.snowLevelMaxFt.toLocaleString() : '—'}</td>
      <td class="n">${num(w.windMph ?? w.modelGustMph ?? w.gustMaxMph)}</td>
      <td class="n">${num(w.tempMinF)}–${num(w.tempMaxF)}</td>
      <td class="n">${e?.pRain != null ? e.pRain + '%' : '—'}</td></tr>`;
  }).join('');
  return `<section class="wide"><h3>天气预报 · 模型共识</h3>
    <div class="scroll"><table class="cons">
      <thead><tr><th>日期</th><th>新雪<br><span class="fine">前晚到中午</span></th><th>模型一致度</th><th>雪水比</th><th>冻结高度 ft<br><span class="fine">中位 · 范围</span></th><th>雪线 ft<br><span class="fine">NWAC / NWS</span></th><th>风 mph</th><th>气温 °F</th><th>下雨概率</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    ${slrLegend()}
    <p class="fine"><b>雪水比</b>是 1 英寸水能下出几英寸雪（10:1 = 密度 10%），越高越轻越粉，Cascades 平均约 10:1。按降水时的湿球温度和风估算：0°C 左右约 7:1，−2°C 约 10:1，−6°C 约 16:1，−10°C 左右枝状晶体最轻；阵风大会把雪吹碎压实。新雪深度 = 降水 × 雪水比（Open-Meteo 原始数据固定按 7:1 算）。<b>冻结高度</b>是 0°C 的高度（GFS、ICON、HRRR，前晚到当天下午），红色 = 高过区域顶部（${esc(z.topFt.toLocaleString())} ft），橙色 = 最高时超过区域底部（${esc(z.baseFt.toLocaleString())} ft），可能下雨或湿雪。雪线一般比冻结高度低约 1000 ft。</p>
    <p class="fine">新雪优先用 NWAC 预报员数字，其次是各模型中位数，第 3 天以后用集合预报（ECMWF 51 个 + GEFS 31 个成员）中位数。小字是范围：近两天是 7 个模型的最小到最大，之后是集合预报的 10%–90%。下雨概率是集合成员中区域海拔会下雨（≥0.1″）的比例。</p>
    <details class="more"><summary>展开：NWAC 山地天气、NWS 和每个模型</summary>
      ${nwacWxBlock(z, d)}${nwsBlock(z, d)}${modelTable(z)}
    </details>
  </section>`;
}

function nwsBlock(z, d) {
  const w = z.nws;
  if (!w) return '<p class="mute">没有取到 NWS 数据。</p>';
  const wx = d.wx || {};
  const periods = (w.periods || []).map(p => `<div><b>${esc(p.name)}</b><span>${esc(p.short)}，${esc(p.temp)}°F，${esc(p.wind)}${p.pop ? `，降水 ${esc(p.pop)}%` : ''}</span></div>`).join('');
  return `<p class="fine" style="margin:12px 0 4px">NWS 网格预报 · ${esc(fmtDay(data.days[day]))}</p>
    <div class="facts">
      <span><span class="k">新雪（前晚到中午）</span>${num(wx.nwsSnowIn, '″')}</span>
      <span><span class="k">雪线</span>${num(wx.snowLevelMinFt)}–${num(wx.nwsSnowLevelMaxFt)} ft</span>
      <span><span class="k">气温</span>${num(wx.tempMinF)}–${num(wx.tempMaxF)}°F</span>
      <span><span class="k">风 / 阵风</span>${num(wx.windAvgMph)} / ${num(wx.gustMaxMph)} mph</span>
      <span><span class="k">云量</span>${num(wx.skyAvg, '%')}</span>
    </div>
    <div class="periods">${periods}</div>
    <p class="fine">NWS ${esc(w.office)} · 更新 ${esc(fmtTime(w.updated))}</p>`;
}

function nwacWxBlock(z, d) {
  const wx = d.wx || {};
  if (!wx.nwacText?.length && !wx.snowRange && !wx.nwacWind?.length) return '';
  return `<div class="nwx">
    <p class="fine" style="margin:0 0 4px">NWAC 山地天气预报 · ${esc(data.mwf?.author || '')} · ${esc(data.mwf?.issued || '')}</p>
    ${wx.nwacText.map(t => `<p class="en">${esc(t)}</p>`).join('')}
    <div class="facts">
      ${wx.snowRange ? `<span><span class="k">新雪 @5000′ · ${esc(z.nwacStation)}</span>${wx.snowRange[0]}–${wx.snowRange[1]}″</span>` : ''}
      ${wx.snowLevelSrc === 'NWAC' && wx.snowLevelMaxFt ? `<span><span class="k">雪线</span>${esc(wx.snowLevelMaxFt.toLocaleString())} ft</span>` : ''}
      ${wx.nwacWind.length ? `<span><span class="k">山脊风</span>${esc(wx.nwacWind.join('；'))}</span>` : ''}
    </div></div>`;
}

function modelTable(z) {
  const ms = z.models || [];
  if (!ms.length) return '';
  const rows = [];
  const nw = z.days.map(d => d.wx);
  if (nw.some(w => w?.snowRange)) rows.push({ label: 'NWAC 预报员', note: '人工预报，@5000′', days: nw.map(w => ({ snowIn: w?.snowRange ? (w.snowRange[0] + w.snowRange[1]) / 2 : null, txt: w?.snowRange ? `${w.snowRange[0]}–${w.snowRange[1]}` : null })), human: true });
  if (z.nws) rows.push({ label: 'NWS', note: '官方网格预报', days: z.days.map(d => ({ snowIn: d.wx?.nwsSnowIn ?? null })), next72In: null });
  rows.push(...ms);
  const all = rows.flatMap(r => r.days.map(x => x?.snowIn ?? 0)).concat(ms.map(m => m.next72In ?? 0));
  const peak = Math.max(4, ...all);
  const cell = (v, txt) => v == null ? '<td class="n mute">—</td>' :
    `<td class="n"><span class="mb"><i style="width:${Math.min(100, v / peak * 100)}%"></i></span>${esc(txt ?? v)}″</td>`;
  const body = rows.map(r => `<tr${r.human ? ' class="hum"' : ''}><td>${esc(r.label)}<br><span class="fine">${esc(r.note || '')}</span></td>
    ${data.days.map((_, i) => cell(r.days[i]?.snowIn, r.days[i]?.txt)).join('')}
    ${r.next72In !== undefined ? cell(r.next72In) : '<td class="n mute">—</td>'}
    <td class="n">${r.days[day]?.rainIn ? `<span class="no">${esc(r.days[day].rainIn)}″ 雨</span>` : (r.days[day]?.gustMaxMph != null ? esc(r.days[day].gustMaxMph) + ' mph' : '—')}</td></tr>`).join('');
  return `<p class="fine" style="margin:12px 0 4px">各模型新雪（前晚到中午）</p>
    <div class="scroll"><table class="models">
      <thead><tr><th>预报</th>${data.days.map(d => `<th>${esc(fmtDay(d))}<br><span class="fine">前晚到中午</span></th>`).join('')}<th>未来 72 小时</th><th>${esc(fmtDay(data.days[day]))}<br><span class="fine">阵风 / 雨</span></th></tr></thead>
      <tbody>${body}</tbody></table></div>
    <p class="fine">模型数值是区域海拔（约 ${esc(Math.round((z.baseFt + z.topFt) / 2).toLocaleString())} ft）的降雪，不考虑地形风吹。HRDPS 和 HRRR 只预报约 48 小时。</p>`;
}

function nwacStationSection(z) {
  const st = z.nwacStations || [];
  if (!st.length) return '';
  const sp = (s, k, c) => window.bcSpark ? window.bcSpark(window.bcSeries(s.hourly, k), 90, 24, c) : '';
  const rows = st.map(s => `<tr><td><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a><br><span class="fine">${esc((s.snowElev || s.tempElev)?.toLocaleString() ?? '—')} ft · ${s.time ? esc(ago(s.time)) : '—'}</span></td>
    <td class="n">${num(s.snow24In, '″')}${s.snowDerived && s.snow24In != null ? '<span class="fine">*</span>' : ''}<br><span class="fine">SWE ${num(s.swe24In, '″')}</span></td>
    <td class="n">${s.densityPct != null ? `${slrTag(100 / s.densityPct, true)}<br><span class="fine">${s.densityPct}% · ${esc(s.density)}</span>` : '—'}</td>
    <td class="n">${s.rainIn ? `<span class="bad">${s.rainIn}″</span>` : '—'}</td>
    <td class="n">${num(s.tempF, '°')}<br><span class="fine">${num(s.tempMin24F)}–${num(s.tempMax24F)}</span></td>
    <td class="n">${num(s.gustMax24Mph)}</td>
    <td>${sp(s, 2, '#2171b5')}<br>${sp(s, 1, '#e6550d')}</td></tr>`).join('');
  return `<section class="wide nst"><h3>NWAC 气象站 · 过去 24 小时</h3><div class="scroll"><table>
    <thead><tr><th>站点</th><th>新雪</th><th>雪水比<br><span class="fine">密度</span></th><th>降雨</th><th>气温 °F</th><th>最大阵风</th><th><span style="color:#2171b5">雪深</span> / <span style="color:#e6550d">气温</span></th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="fine">雪水比 = 新雪 ÷ SWE，密度是它的倒数：6% ≈ 17:1 很轻，10% = 10:1 普通，14% ≈ 7:1 偏重。降雨按雨量计处气温 34°F 以上的降水估算。* 没有 24 小时新雪板，用雪深变化估算，会被沉降低估。
    别人现场看到的情况（裂纹、塌陷声、雪崩）：<a href="https://nwac.us/observations/" target="_blank" rel="noopener">NWAC 用户观测</a>。</p></section>`;
}

function stationSection(z) {
  const st = z.stations || [];
  if (!st.length && z.nwacStations?.length) return '';
  if (!st.length) {
    return `<section><h3>气象站</h3><p class="mute">${data.status['气象站']?.errors?.[0]?.includes('SYNOPTIC') ? '还没有设置 Synoptic token，暂时只能看 NWAC 网站。' : '附近没有取到气象站数据。'}</p>
      <p><a href="https://nwac.us/data-portal/" target="_blank" rel="noopener">NWAC 气象站数据</a></p></section>`;
  }
  const rows = st.map(s => `<tr><td>${esc(s.name)}<br><span class="fine">${esc(s.elevFt?.toLocaleString() ?? '—')} ft · ${esc(ago(s.time))}</span></td>
    <td class="n">${num(s.tempF, '°')}<br><span class="fine">${num(s.tempMin24F)}–${num(s.tempMax24F)}</span></td>
    <td class="n">${num(s.windMph)}/${num(s.gustMph)}<br><span class="fine">24h 最大 ${num(s.gustMax24Mph)}</span></td>
    <td class="n">${num(s.depthIn, '″')}<br><span class="fine">24h ${num(s.depth24In)} · 72h ${num(s.depth72In)}</span></td></tr>`).join('');
  return `<section><h3>气象站</h3><div class="scroll"><table>
    <thead><tr><th>站点</th><th>气温 °F</th><th>风/阵风 mph</th><th>雪深</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="fine">雪深变化会受沉降影响，通常比实际新雪少。<a href="https://nwac.us/data-portal/" target="_blank" rel="noopener">NWAC 气象站</a></p></section>`;
}

function roadSection(z, d) {
  const p = z.pass;
  const notes = d.reasons.filter(r => /封路|雪链|雪地胎|Mazama|NPS/.test(r.t));
  let body;
  if (p) {
    body = `<p><b>${esc(p.name)}</b>${p.elevFt ? ` · ${esc(p.elevFt)} ft` : ''}${p.tempF != null ? ` · ${esc(p.tempF)}°F` : ''}</p>
      <p>路面：${esc(p.road || '—')}</p>
      ${p.weather ? `<p>天气：${esc(p.weather)}</p>` : ''}
      ${p.restrictions.map(r => `<p><b>${esc(r.dir || '')}</b> ${esc(r.text)}</p>`).join('') || '<p>无通行限制</p>'}
      <p class="fine">WSDOT 更新 ${esc(fmtTime(p.updated))}</p>`;
  } else {
    body = `<p class="mute">${data.status['WSDOT 山口']?.errors?.[0]?.includes('WSDOT_ACCESS_CODE') ? '还没有设置 WSDOT access code。' : '这个区域没有对应的 WSDOT 山口数据。'}</p>`;
  }
  return `<section><h3>路况</h3>${body}
    ${notes.length ? reasonsHtml(notes) : ''}
    <p class="fine">车程是从 ${esc(data.origin.name)} 出发、正常路况下的估计。<a href="https://wsdot.com/travel/real-time/mountainpasses" target="_blank" rel="noopener">WSDOT 山口路况</a></p></section>`;
}

function camSection(z) {
  const cams = z.cams || [];
  const t = Math.floor(Date.now() / 300000); // bust cache every 5 min
  const figs = cams.map(c => `<figure><a href="${esc(c.img)}" target="_blank" rel="noopener"><img loading="lazy" src="${esc(c.img)}?t=${t}" alt="${esc(c.title)}"></a><figcaption>${esc(c.title)} · ${esc(c.km)} km</figcaption></figure>`).join('');
  return `<section class="wide"><h3>摄像头和链接</h3>
    ${figs ? `<div class="cams">${figs}</div>` : '<p class="mute">设置 WSDOT access code 后会显示附近的公路摄像头。雪场摄像头请从下面的链接进入。</p>'}
    <div class="links" style="margin-top:10px">${z.links.map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join('')}</div></section>`;
}

function fillDetail(el) {
  const box = el.querySelector('.detail');
  if (box.dataset.done === String(day)) return;
  const z = data.zones.find(x => x.id === el.id);
  const d = z.days[day];
  box.innerHTML = `
    <section class="wide"><h3>${d.score != null ? `综合 ${d.score} · ${esc(d.verdict)}` : esc(d.verdict)}</h3>
      <div class="meters two">${meter('安全', d.safety)}${meter('雪况', d.snow)}</div>
      <p class="fine">综合 = 安全 55% + 雪况 45%；林线附近“显著”时最多 54，任何一层“高”及以上时最多 20，封路最多 10。</p>
    </section>
    ${snowSection(z, d)}${avySection(z, d)}${wxSection(z, d)}${obsSection(z)}${nwacStationSection(z)}${stationSection(z)}${roadSection(z, d)}${camSection(z)}`;
  box.dataset.done = String(day);
}

function renderOutlook() {
  const dates = data.zones.find(z => z.ens?.length)?.ens.map(e => e.date) || [];
  if (!dates.length) { $('#outlook').innerHTML = ''; return; }
  const today = data.days[0];
  const col = v => v == null ? 'transparent' : v < 0.5 ? 'var(--c0)' : v < 2 ? 'var(--c1)' : v < 4 ? 'var(--c2)' : v < 8 ? 'var(--c3)' : v < 12 ? 'var(--c4)' : 'var(--c5)';
  const head = dates.map((d, i) => {
    const [, m, dd] = d.split('-').map(Number);
    const wd = WEEK[new Date(Date.UTC(+d.slice(0, 4), m - 1, dd)).getUTCDay()].slice(1);
    return `<th class="${d < today ? 'past' : ''} ${i >= 8 ? 'lr' : ''}">${wd}<br>${m}/${dd}</th>`;
  }).join('');
  const rows = data.zones.map(z => {
    const cells = (z.ens || []).map((e, i) => `<td class="${e.date < today ? 'past' : ''} ${i >= 8 ? 'lr' : ''}" style="background:${col(e.p50)};color:${e.p50 >= 4 ? '#fff' : 'inherit'}"
      title="${esc(z.name)} ${esc(e.date)}：新雪中位数 ${e.p50}″（10%–90%：${e.p10}–${e.p90}″），≥6″ 的概率 ${e.pSnow6}%，下雨概率 ${e.pRain ?? '—'}%，最高 ${e.tMax}°F，阵风 ${e.gust} mph · ECMWF ${e.ecmwf}″ / GEFS ${e.gefs}″">
      ${e.p50 >= 0.5 ? Math.round(e.p50) : ''}${e.pRain >= 40 ? '<i class="rain"></i>' : ''}${e.p90 - e.p10 > Math.max(6, e.p50 * 1.6) ? '<i class="unc"></i>' : ''}</td>`).join('');
    const w = z.weeks || [];
    const wk = x => x ? `<td class="wk"><b>${Math.round(x.p50)}″</b><br><span class="fine">${Math.round(x.p10)}–${Math.round(x.p90)}</span></td>` : '<td class="wk">—</td>';
    return `<tr><th class="zn"><a href="#${esc(z.id)}">${esc(z.name)}</a><br><span class="fine">${esc(z.days[0]?.surface?.label?.slice(0, 18) || '')}</span></th>${cells}${wk(w[0])}${wk(w[1])}</tr>`;
  }).join('');
  $('#outlook').innerHTML = `<h2>未来 16 天 · 集合预报</h2>
    <div class="scroll"><table class="heat"><thead><tr><th class="zn">区域 · 现在雪面</th>${head}<th class="wk">第 1 周</th><th class="wk">第 2 周</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="legend">每天新雪中位数（英寸，当地日历日）：
      ${[['<0.5', 'var(--c0)'], ['0.5–2', 'var(--c1)'], ['2–4', 'var(--c2)'], ['4–8', 'var(--c3)'], ['8–12', 'var(--c4)'], ['12+', 'var(--c5)']].map(([t, c]) => `<span><i style="background:${c}"></i>${t}</span>`).join('')}
      <span><i class="rain dot"></i>下雨概率 ≥ 40%</span><span><i class="unc dot"></i>成员分歧大</span></div>
    <p class="fine">ECMWF 集合（51 个成员）和 GEFS（31 个成员）一起算中位数和 10%–90% 范围，区域中部海拔。第 9 天以后（浅色）只看趋势：哪几天可能有大风暴、会不会下雨。周总量是每天中位数相加，范围是近似值。鼠标停在格子上看详情。</p>`;
}

function renderAfd() {
  const names = { SEW: '西雅图（喀斯喀特西坡、奥林匹克）', OTX: '斯波坎（喀斯喀特东坡）', PDT: '彭德尔顿（南部东坡）' };
  const m = data.mwf;
  $('#afd').innerHTML = (m?.synopsis ? `<h2>天气概述 · NWAC</h2><div class="syn"><p class="en">${esc(m.synopsis)}</p>${m.extended ? `<details class="more"><summary>后几天展望</summary><p class="en">${esc(m.extended)}</p></details>` : ''}<p class="fine">${esc(m.author || '')} · ${esc(m.issued || '')} · <a href="https://nwac.us/weather/forecast" target="_blank" rel="noopener">NWAC 山地天气原文</a></p></div>` : '')
    + `<h2>NWS 预报员讨论</h2>` + Object.entries(data.afd || {}).filter(([, v]) => v).map(([k, v]) =>
    `<details><summary>${esc(names[k] || k)} · ${esc(fmtTime(v.issued))}</summary><pre>${esc(v.text)}</pre></details>`).join('');
}

function renderFoot() {
  $('#weights').innerHTML = [['安全', 55], ['雪况', 45]]
    .map(([k, v]) => `<div><span>${k}</span><span><i style="width:${v * 2}%"></i></span><b>${v}%</b></div>`).join('');
  $('#status').innerHTML = `<div class="st">${Object.entries(data.status).map(([k, s]) =>
    `<span>${esc(k)}</span><span class="${s.fail ? 'no' : s.ok ? 'ok' : 'mute'}">${s.ok ? `成功 ${s.ok}` : ''}${s.fail ? ` 失败 ${s.fail}` : ''}${!s.ok && !s.fail ? '未启用' : ''}${s.errors.length ? ` · ${esc(s.errors[0])}` : ''}</span>`).join('')}</div>`;
}

function renderBrief() {
  const box = $('#brief');
  const b = data.brief, ai = data.ai?.summary?.weatherBrief;
  if (!b && !ai) { box.hidden = true; return; }
  box.hidden = false;
  const src = b?.sources || {};
  const pts = (b?.points || []).map(p => `<li><span class="fine">${esc(p.src)}</span> ${esc(p.zh)}</li>`).join('');
  box.innerHTML = `<h2>天气一段话</h2>
    <p>${esc(ai || b.text)}</p>
    ${ai && b?.days?.length ? `<details class="more"><summary>逐日数字</summary><p>${esc(b.days.map(d => d.text).join(''))}</p></details>` : ''}
    ${pts ? `<details class="more"><summary>讨论原文要点${ai ? '' : '（按关键词提取）'}</summary><ul>${pts}</ul>
      ${src.nws?.synopsis ? `<p class="en">NWS Seattle：${esc(src.nws.synopsis)}</p>` : ''}</details>` : ''}
    <p class="src">${ai ? `Claude 根据 NWAC 和 NWS 讨论写的 · ${esc(fmtTime(data.ai.generated))}` : '按 NWAC 山地天气和 NWS 西雅图预报讨论的关键词、以及各模型数字自动生成；设置 AI 总结后由 Claude 改写'}${src.nwac ? ` · NWAC ${esc(src.nwac.author || '')} ${esc(src.nwac.issued || '')}` : ''}${src.nws ? ` · NWS ${esc(fmtTime(src.nws.issued))}` : ''}</p>`;
}

function renderAi() {
  const box = $('#ai');
  const a = data.ai;
  const s = a?.summary;
  const dd = s?.days?.find(x => x.date === data.days[day]);
  if (!s) { box.hidden = true; return; }
  box.hidden = false;
  const zl = list => list.map(p => `<li><b>${esc(p.zone)}</b>：${esc(p.why)}</li>`).join('');
  box.innerHTML = `<div class="aihead"><h2>AI 总结</h2><span class="fine">Claude · ${esc(fmtTime(a.generated))}${a.stale ? ' · 这次更新失败，显示的是上一版' : ''}</span></div>
    ${dd ? `<p class="headline">${esc(dd.headline)}</p>
    <div class="aicols">${dd.picks.length ? `<div><h3 class="good">可以去</h3><ul>${zl(dd.picks)}</ul></div>` : ''}
    ${dd.avoid.length ? `<div><h3 class="bad">不建议</h3><ul>${zl(dd.avoid)}</ul></div>` : ''}</div>` : `<p class="mute">AI 总结只写了前几天，没有 ${esc(fmtDay(data.days[day]))}。</p>`}
    <details class="more"><summary>雪况、现场观测、风险和模型分歧</summary>
      <p><b>雪况：</b>${esc(s.snow)}</p>
      ${s.observations ? `<p><b>现场观测：</b>${esc(s.observations)}</p>` : ''}
      ${s.hazards.length ? `<p><b>注意：</b></p><ul>${s.hazards.map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
      ${s.disagreements?.length ? `<p><b>模型分歧：</b></p><ul>${s.disagreements.map(x => `<li><b>${esc(x.zone)} ${esc(x.date.slice(5))}</b>：${esc(x.why)}</li>`).join('')}</ul>` : ''}
      <p><b>不确定：</b>${esc(s.uncertainty)}</p>
    </details>
    <p class="fine">AI 根据本页数据自动生成，可能出错。以 NWAC 原文为准。</p>`;
}

function render() {
  renderHeader();
  renderBrief();
  renderAi();
  renderPick();
  try { window.mapRender?.(data, day); } catch (e) { console.warn('map', e); }
  renderOutlook();
  renderList();
  renderAfd();
  renderFoot();
}

async function load() {
  try {
    const res = await fetch('data/latest.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    data = await res.json();
  } catch (e) {
    if (!data) {
      $('#meta').textContent = '数据加载失败，请联网后重试。';
      return;
    }
  }
  if (data.days.length && day >= data.days.length) day = 0;
  render();
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

$('#days').addEventListener('click', e => {
  const b = e.target.closest('button[data-day]');
  if (!b) return;
  day = +b.dataset.day;
  render();
});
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
  if (el && el.matches('.zone')) { el.open = true; el.scrollIntoView(); }
});
window.addEventListener('online', load);
window.addEventListener('offline', () => data && renderHeader());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && data && Date.now() - Date.parse(data.generated) > 30 * 60e3) load();
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
load();
}
