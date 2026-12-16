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
const VCOL = { 推荐: 'var(--good)', 可以考虑: 'var(--accent)', 谨慎: '#e0962b', 不推荐: 'var(--bad)', 无预报: 'var(--mute)' };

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
  return zs.sort((a, b) => (b.d.score ?? -1) - (a.d.score ?? -1));
}

function renderHeader() {
  const age = ago(data.generated);
  $('#meta').textContent = `数据更新于 ${fmtTime(data.generated)}（${age}）· 从 ${data.origin.name} 出发`;
  $('#days').innerHTML = data.days.map((d, i) => `<button role="tab" data-day="${i}" aria-selected="${i === day}">${esc(fmtDay(d))}</button>`).join('');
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

function renderPick() {
  const zs = sorted().filter(x => x.d.score != null).sort((a, b) => b.d.score - a.d.score);
  const top = zs[0];
  const geo = data.zones.map(z => ({ z, d: z.days[day] }));
  const rail = `<div class="rail"><h3>全部区域 · 由北到南</h3>${geo.map(({ z, d }) =>
    `<a href="#${esc(z.id)}"><span>${esc(z.name)}</span><span class="bar"><i style="width:${d.score ?? 0}%;background:${VCOL[d.verdict]}"></i></span><b>${d.score ?? '—'}</b></a>`).join('')}</div>`;
  if (!top) {
    $('#pick').innerHTML = `<div class="hero"><div><p class="lbl">${esc(fmtDay(data.days[day]))}</p><h2>暂无评分</h2><p>NWAC 还没有发布这一天的预报，或数据获取失败。</p></div></div>${rail}`;
    return;
  }
  const { z, d } = top;
  const sameScore = zs.filter(x => x.d.score >= d.score - 3).length > 1;
  $('#pick').innerHTML = `<div class="hero">${pyramid(d.danger, 96)}<div>
    <p class="lbl">${esc(fmtDay(data.days[day]))} 首选${sameScore ? '（几个区域分数接近）' : ''}</p>
    <h2>${esc(z.name)}</h2>
    <span class="chip v-${esc(d.verdict)}">${esc(d.verdict)} · ${d.score}</span>
    <span class="mute" style="margin-inline-start:8px">车程约 ${esc(fmtDrive(d.driveMin))}</span>
    ${reasonsHtml(d.reasons, 4)}
    <p style="margin:10px 0 0"><a href="#${esc(z.id)}">看详情</a></p>
  </div></div>${rail}`;
}

function zoneSummary(z, d, rank) {
  const wx = d.wx || {};
  const road = z.pass ? (z.pass.closed ? '封路' : z.pass.chains ? '需雪链' : z.pass.traction ? '建议雪地胎' : '无限制') : null;
  return `<summary>
    <div class="rank">${rank}</div>
    ${pyramid(d.danger, 56)}
    <div>
      <p class="zname">${esc(z.name)}</p>
      <div class="zsub">${esc(z.sub)} · NWAC ${esc(z.nwac?.zone || '—')}</div>
      <div class="facts">
        <span><span class="k">危险</span>${esc(dangerText(d.danger))}</span>
        <span><span class="k">新雪</span>${wx.snowRange ? `${wx.snowRange[0]}–${wx.snowRange[1]}″` : num(wx.snowIn, '″')}</span>
        <span><span class="k">雪线</span>${wx.snowLevelMaxFt != null ? esc(wx.snowLevelMaxFt.toLocaleString()) + ' ft' : '—'}</span>
        <span><span class="k">${wx.windMph != null ? '山脊风' : '阵风'}</span>${num(wx.windMph ?? (Math.max(wx.gustMaxMph ?? -1, wx.modelGustMph ?? -1) < 0 ? null : Math.max(wx.gustMaxMph ?? -1, wx.modelGustMph ?? -1)), ' mph')}</span>
        <span><span class="k">车程</span>${esc(fmtDrive(d.driveMin))}</span>
        ${road ? `<span><span class="k">山口</span>${esc(road)}</span>` : ''}
      </div>
      ${reasonsHtml(d.reasons, 3)}
    </div>
    <div class="score"><b>${d.score ?? '—'}</b><span class="chip v-${esc(d.verdict)}">${esc(d.verdict)}</span></div>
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

function avySection(z) {
  const n = z.nwac;
  if (!n) return `<section><h3>雪崩预报</h3><p class="mute">没有取到 NWAC 数据。</p></section>`;
  const figs = z.days.map((d, i) => `<figure>${pyramid(d.danger, 44)}<figcaption><b>${esc(fmtDay(data.days[i]))}</b><br>${esc(dangerText(d.danger))}<br><span class="mute">以下 / 附近 / 以上</span></figcaption></figure>`).join('');
  const probs = n.problems.map(p => `<div class="prob"><b>${esc(p.zh)}</b> <span class="mute">${esc(p.name)}</span><br>
    <span class="mute">${esc(LIKE[p.likelihood] || p.likelihood || '')} · 规模 ${esc(p.size.join('–') || '—')} · ${esc(p.elev.map(e => ELEV[e]).join('、') || '—')} · ${esc(aspectsOf(p))}</span>
    ${p.discussion ? `<details class="more"><summary>原文说明</summary><p class="en">${esc(p.discussion)}</p></details>` : ''}</div>`).join('');
  return `<section>
    <h3>雪崩预报 · NWAC</h3>
    <div class="dangers">${figs}</div>
    ${n.bottomLine ? `<p class="en"><b>Bottom line：</b>${esc(n.bottomLine)}</p>` : '<p class="mute">今天没有发布预报。</p>'}
    ${probs ? `<div class="probs">${probs}</div>` : ''}
    ${n.discussion ? `<details class="more"><summary>危险讨论（原文）</summary><p class="en" style="white-space:pre-line">${esc(n.discussion)}</p></details>` : ''}
    <p class="fine">${n.author ? esc(n.author) + ' · ' : ''}发布 ${esc(fmtTime(n.published))} · 到期 ${esc(fmtTime(n.expires))} · <a href="${esc(n.link)}" target="_blank" rel="noopener">NWAC 原文</a></p>
  </section>`;
}

function wxSection(z, d) {
  const w = z.nws;
  if (!w) return `<section><h3>天气</h3><p class="mute">没有取到 NWS 数据。</p></section>`;
  const wx = d.wx || {};
  const o = w.outlook || [];
  const peak = Math.max(1, ...o.map(x => x.snowIn || 0));
  const bars = o.map(x => {
    const h = new Date(x.t).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hour12: false });
    const night = +h >= 18 || +h < 6;
    return `<div class="${night ? 'night' : ''}" title="${esc(fmtTime(x.t))} 起 6 小时：降雪 ${x.snowIn ?? 0}″，雪线 ${x.snowLevelFt ?? '—'} ft，${x.tempF ?? '—'}°F">
      <span>${x.snowIn ? x.snowIn : ''}</span><i style="height:${((x.snowIn || 0) / peak) * 80}%"></i></div>`;
  }).join('');
  const labels = o.map(x => {
    const dt = new Date(x.t);
    const h = +dt.toLocaleString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hour12: false });
    const wd = WEEK[new Date(dt.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })).getDay()];
    return `<span>${h === 0 || x === o[0] ? esc(wd) : h}</span>`;
  }).join('');
  const periods = (w.periods || []).map(p => `<div><b>${esc(p.name)}</b><span>${esc(p.short)}，${esc(p.temp)}°F，${esc(p.wind)}${p.pop ? `，降水 ${esc(p.pop)}%` : ''}</span></div>`).join('');
  return `<section>
    <h3>天气</h3>
    ${nwacWxBlock(z, d)}
    <p class="fine" style="margin:10px 0 4px">NWS 网格预报</p>
    <div class="facts">
      <span><span class="k">新雪（前晚到中午）</span>${num(wx.nwsSnowIn, '″')}</span>
      <span><span class="k">白天降雪</span>${num(wx.tourSnowIn, '″')}</span>
      <span><span class="k">雪线</span>${num(wx.snowLevelMinFt)}–${num(wx.nwsSnowLevelMaxFt)} ft</span>
      <span><span class="k">气温</span>${num(wx.tempMinF)}–${num(wx.tempMaxF)}°F</span>
      <span><span class="k">风 / 阵风</span>${num(wx.windAvgMph)} / ${num(wx.gustMaxMph)} mph</span>
      <span><span class="k">云量</span>${num(wx.skyAvg, '%')}</span>
    </div>
    <p class="fine" style="margin-top:12px">未来 72 小时降雪（每 6 小时，英寸）· 网格点海拔约 ${esc(w.gridElevFt?.toLocaleString() ?? '—')} ft</p>
    <div class="outlook">${bars}</div><div class="olab">${labels}</div>
    <div class="periods">${periods}</div>
    <p class="fine">NWS ${esc(w.office)} · 更新 ${esc(fmtTime(w.updated))}</p>
  </section>`;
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

function modelSection(z) {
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
  return `<section class="wide"><h3>模型对比 · 新雪</h3>
    <div class="scroll"><table class="models">
      <thead><tr><th>预报</th>${data.days.map(d => `<th>${esc(fmtDay(d))}<br><span class="fine">前晚到中午</span></th>`).join('')}<th>未来 72 小时</th><th>${esc(fmtDay(data.days[day]))}<br><span class="fine">阵风 / 雨</span></th></tr></thead>
      <tbody>${body}</tbody></table></div>
    <p class="fine">模型数值是区域海拔（约 ${esc(Math.round((z.baseFt + z.topFt) / 2).toLocaleString())} ft）的降雪，Open-Meteo 按约 7:1 的雪水比估算，不考虑地形风吹。HRDPS 和 HRRR 只预报约 48 小时。ECMWF 等全球模型来自 Open-Meteo（免费，非商业用途）。</p>
  </section>`;
}

function nwacStationSection(z) {
  const st = z.nwacStations || [];
  if (!st.length) return '';
  const sp = (s, k, c) => window.bcSpark ? window.bcSpark(window.bcSeries(s.hourly, k), 90, 24, c) : '';
  const rows = st.map(s => `<tr><td><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a><br><span class="fine">${esc((s.snowElev || s.tempElev)?.toLocaleString() ?? '—')} ft · ${s.time ? esc(ago(s.time)) : '—'}</span></td>
    <td class="n">${num(s.snow24In, '″')}${s.snowDerived && s.snow24In != null ? '<span class="fine">*</span>' : ''}<br><span class="fine">SWE ${num(s.swe24In, '″')}</span></td>
    <td class="n">${s.densityPct != null ? `${s.densityPct}%<br><span class="fine">${esc(s.density)}</span>` : '—'}</td>
    <td class="n">${s.rainIn ? `<span class="bad">${s.rainIn}″</span>` : '—'}</td>
    <td class="n">${num(s.tempF, '°')}<br><span class="fine">${num(s.tempMin24F)}–${num(s.tempMax24F)}</span></td>
    <td class="n">${num(s.gustMax24Mph)}</td>
    <td>${sp(s, 2, '#2171b5')}<br>${sp(s, 1, '#e6550d')}</td></tr>`).join('');
  return `<section class="wide nst"><h3>NWAC 气象站 · 过去 24 小时</h3><div class="scroll"><table>
    <thead><tr><th>站点</th><th>新雪</th><th>密度</th><th>降雨</th><th>气温 °F</th><th>最大阵风</th><th><span style="color:#2171b5">雪深</span> / <span style="color:#e6550d">气温</span></th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="fine">密度 = SWE ÷ 新雪：6% 以下很轻，8–12% 普通，12% 以上偏重。降雨按雨量计处气温 34°F 以上的降水估算。* 没有 24 小时新雪板，用雪深变化估算，会被沉降低估。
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
    <section class="wide"><h3>为什么是 ${d.score ?? '—'} 分</h3>
      <div class="rows">${[['安全', d.parts.safety, '45%'], ['雪况', d.parts.snow, '30%'], ['天气', d.parts.weather, '15%'], ['路况车程', d.parts.access, '10%']]
        .map(([k, v, w]) => `<div><span>${k} <span class="fine">${w}</span></span><span class="bar" style="background:var(--line);border-radius:5px"><i style="width:${v ?? 0}%"></i></span><b>${v ?? '—'}</b></div>`).join('')}</div>
      ${reasonsHtml(d.reasons)}
    </section>
    ${avySection(z)}${wxSection(z, d)}${nwacStationSection(z)}${modelSection(z)}${stationSection(z)}${roadSection(z, d)}${camSection(z)}`;
  box.dataset.done = String(day);
}

function renderAfd() {
  const names = { SEW: '西雅图（喀斯喀特西坡、奥林匹克）', OTX: '斯波坎（喀斯喀特东坡）', PDT: '彭德尔顿（南部东坡）' };
  const m = data.mwf;
  $('#afd').innerHTML = (m?.synopsis ? `<h2>天气概述 · NWAC</h2><div class="syn"><p class="en">${esc(m.synopsis)}</p>${m.extended ? `<details class="more"><summary>后几天展望</summary><p class="en">${esc(m.extended)}</p></details>` : ''}<p class="fine">${esc(m.author || '')} · ${esc(m.issued || '')} · <a href="https://nwac.us/weather/forecast" target="_blank" rel="noopener">NWAC 山地天气原文</a></p></div>` : '')
    + `<h2>NWS 预报员讨论</h2>` + Object.entries(data.afd || {}).filter(([, v]) => v).map(([k, v]) =>
    `<details><summary>${esc(names[k] || k)} · ${esc(fmtTime(v.issued))}</summary><pre>${esc(v.text)}</pre></details>`).join('');
}

function renderFoot() {
  $('#weights').innerHTML = [['安全', 45], ['雪况', 30], ['天气', 15], ['路况车程', 10]]
    .map(([k, v]) => `<div><span>${k}</span><span><i style="width:${v * 2}%"></i></span><b>${v}%</b></div>`).join('');
  $('#status').innerHTML = `<div class="st">${Object.entries(data.status).map(([k, s]) =>
    `<span>${esc(k)}</span><span class="${s.fail ? 'no' : s.ok ? 'ok' : 'mute'}">${s.ok ? `成功 ${s.ok}` : ''}${s.fail ? ` 失败 ${s.fail}` : ''}${!s.ok && !s.fail ? '未启用' : ''}${s.errors.length ? ` · ${esc(s.errors[0])}` : ''}</span>`).join('')}</div>`;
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
    ${dd.avoid.length ? `<div><h3 class="bad">不建议</h3><ul>${zl(dd.avoid)}</ul></div>` : ''}</div>` : `<p class="mute">AI 总结里没有 ${esc(fmtDay(data.days[day]))}。</p>`}
    <details class="more"><summary>雪况、风险和不确定性</summary>
      <p><b>雪况：</b>${esc(s.snow)}</p>
      ${s.hazards.length ? `<p><b>注意：</b></p><ul>${s.hazards.map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
      <p><b>不确定：</b>${esc(s.uncertainty)}</p>
    </details>
    <p class="fine">AI 根据本页数据自动生成，可能出错。以 NWAC 原文为准。</p>`;
}

function render() {
  renderHeader();
  renderAi();
  renderPick();
  try { window.mapRender?.(data, day); } catch (e) { console.warn('map', e); }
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
