// Phone layout (≤ 700 px wide): the home page is one compare table, a zone opens as its own page with tabs, and the
// header is one line plus the days. Loaded before app.js, which hands over its functions once (phoneSetup) and its data
// and selected day on every render (phoneRender). Wider screens never see any of it.
window.phoneSetup = app => {
  const { phone, T, tx, EN, $, esc, store, icol, WEEK, wdOf, DANGER, fmtDay, ago, dnum, pyramid, reasonsHtml, CTR, driveFor, sorted, moreZones,
    avySection, snowSection, wxSection, obsSection, nwacStationSection, stationSection, roadSection, camSection } = app;
  let data = null, day = 0;
  const METRICS = [['sum', '总览', 'Overview'], ['snow', '新雪', 'Snow'], ['wind', '风·冻结', 'Wind'], ['base', '雪面', 'Surface'], ['road', '车程', 'Drive']];
  const TABS = [['sum', '概况', 'Overview'], ['avy', '雪崩', 'Avy'], ['snow', '雪况', 'Snow'], ['wx', '天气', 'Weather'], ['obs', '观测', 'Reports'], ['road', '路况', 'Road']];
  // The other home sections, each behind one row under the table.
  const FOLDS = [['#pick', '天气大局 · 7 天图', 'Weather story · 7-day chart'], ['.mapbox', '地图', 'Map'], ['#outlook', '未来 16 天', 'Next 16 days'], ['#afd', '气象讨论原文', 'Forecast discussions'], ['.foot.wa-only', '评分怎么算', 'How the scores work']];
  let metric = store0('ph-metric', 'sum'), tab = 'sum', listY = 0, fromList = false, shown = null;
  function store0(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
  const zoneOf = () => data?.zones.find(z => z.id === location.hash.slice(1)) || null;
  const hm = m => m == null ? '—' : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  const kft = ft => ft == null ? '—' : `${(ft / 1000).toFixed(1)}k`;
  const snowTxt = wx => wx?.snowRange ? `${wx.snowRange[0]}–${wx.snowRange[1]}″` : wx?.snowIn != null ? `${Math.round(wx.snowIn)}″` : '—';
  const gustOf = wx => { const g = Math.max(wx?.gustMaxMph ?? -1, wx?.modelGustMph ?? -1); return g < 0 ? null : g; };
  const mph = v => v == null ? '—' : `<span class="${v >= 40 ? 'bad' : v >= 25 ? 'warnc' : ''}">${Math.round(v)}</span>`;
  const heat = v => v == null ? 'transparent' : v < 0.5 ? 'var(--c0)' : v < 2 ? 'var(--c1)' : v < 4 ? 'var(--c2)' : v < 8 ? 'var(--c3)' : v < 12 ? 'var(--c4)' : 'var(--c5)';
  const passTxt = z => !z.pass ? '' : z.pass.closed ? T('封路', 'closed') : z.pass.chains ? T('需雪链', 'chains') : z.pass.traction ? T('雪地胎', 'traction') : T('无限制', 'open');
  const score = d => `<b class="pscore" style="--c:${d.blocked ? 'var(--mute)' : icol(d.score)}">${d.score ?? '—'}</b>`;

  const COLS = {
    sum: { head: () => [T('滑雪', 'Ski'), T('Avy 上/中/下', 'Avy hi/mid/lo'), T('新雪', 'New')], cells: (z, d) => [score(d), dnum(d.danger), snowTxt(d.wx)] },
    snow: {
      head: () => next5().map(i => `${WEEK[wdOf(data.days[i])].replace('周', '')}`),
      cells: z => next5().map(i => { const v = z.days[i]?.wx?.snowIn; return `<span class="pheat${v >= 4 ? ' dk' : ''}" style="background:${heat(v)}">${v == null ? '—' : v < 0.5 ? '0' : Math.round(v)}</span>`; }),
    },
    wind: { head: () => [T('山脊风', 'Ridge'), T('阵风', 'Gusts'), T('冻结 ft', 'Frz ft')], cells: (z, d) => [mph(d.wx?.windMph), mph(gustOf(d.wx)), kft(d.wx?.fzlFt?.mid)] },
    base: { head: () => [T('雪面', 'Surface'), 'base'], cells: (z, d) => [`<span class="psurf">${d.surface ? esc(tx(d.surface, 'label')) : '—'}</span>`, z.depthIn != null ? `${z.depthIn}″` : '—'] },
    road: { head: () => [T('山口', 'Pass'), '🚗'], cells: (z, d) => [passTxt(z) || '—', hm(driveFor(z, d))] },
  };
  const next5 = () => data.days.map((_, i) => i).slice(day, day + 5);

  const row = ({ z, d }) => `<a class="prow${d.blocked ? ' off' : ''}" href="#${esc(z.id)}"><span class="pn">${d.blocked ? '🚧 ' : ''}${esc(z.name.split(' / ')[0].replace(/^Mt Rainier · /, ''))}</span>${COLS[metric].cells(z, d).map(c => `<span class="pc">${c}</span>`).join('')}</a>`;

  function home() {
    const A = data.ai?.summary, b = data.brief;
    const head = A?.headline ? (EN ? A.headline.en : A.headline.zh) : b ? (EN ? b.headline.en : b.headline.zh) : '';
    const more = moreZones().map(z => ({ z, d: z.days[day] })).filter(x => x.d).sort((a, c) => (c.d.score ?? -1) - (a.d.score ?? -1));
    const open = store0('pnw-open', 0) == 1;
    const el = $('#phome');
    el.innerHTML = `${head ? `<button type="button" class="phead" data-fold="#pick"><span>${esc(head)}</span><i>›</i></button>` : ''}
      <div class="pchips scrollx" role="tablist">${METRICS.map(([k, zh, en]) => `<button type="button" role="tab" data-metric="${k}" aria-selected="${k === metric}">${T(zh, en)}</button>`).join('')}</div>
      <div class="ptab m-${metric}"><div class="prow phd"><span class="pn">${esc(fmtDay(data.days[day]))}</span>${COLS[metric].head().map(h => `<span class="pc">${h}</span>`).join('')}</div>
        ${sorted().map(row).join('')}
        ${more.length ? `<button type="button" class="prow pmore" aria-expanded="${open}"><span class="pn">${T('俄勒冈 / BC', 'Oregon / BC')} · ${more.length} ${T('区', 'zones')}</span><i>${open ? '▴' : '▾'}</i></button>${open ? more.map(row).join('') : ''}` : ''}</div>
      <p class="fine pnote">${T('预报是猜测，不是保证；出发前读官方雪崩预报原文。点一行看详情。', 'A forecast is a best guess; read the official avalanche forecast before you go. Tap a row for details.')}</p>`;
    for (const [sel, zh, en] of FOLDS) {
      const s = document.querySelector(sel);
      if (!s || s.previousElementSibling?.classList.contains('pfold')) continue;
      const f = document.createElement('button');
      f.type = 'button'; f.className = 'pfold wa-only'; f.dataset.fold = sel; f.setAttribute('aria-expanded', 'false');
      f.innerHTML = `<span>${T(zh, en)}</span><i></i>`;
      s.before(f); s.classList.add('pfolded');
    }
  }

  function toggleFold(sel, force) {
    const s = document.querySelector(sel), f = s?.previousElementSibling;
    if (!f?.classList.contains('pfold')) return;
    const open = force ?? s.classList.contains('pfolded');
    s.classList.toggle('pfolded', !open); f.setAttribute('aria-expanded', String(open));
    if (open && sel === '.mapbox') window.mapRender?.(data, day);
    if (force) f.scrollIntoView();
  }

  const fact = (k, v) => `<div><span class="k">${k}</span><b>${v}</b></div>`;
  function overview(z, d) {
    const wx = d.wx || {}, slr = wx.bands?.ski?.slr ?? wx.slr ?? wx.ens?.slr;
    const top = (list, n) => (list || []).filter(r => r.good === false).concat((list || []).filter(r => r.good === true)).slice(0, n);
    const go = (t, label) => `<button type="button" class="pgo" data-ptab="${t}">${label} ›</button>`;
    return `${d.blocked ? `<section class="wide"><p class="surf bad">${T('🚧 这一天路不通', '🚧 Road closed this day')}</p></section>` : ''}
      <section class="wide pfacts">
        ${fact(T('新雪', 'New snow'), snowTxt(wx))}${fact('SLR', slr != null && (wx.snowIn ?? 0) >= 1 ? `${Math.round(slr)}:1` : '—')}${fact('base', z.depthIn != null ? `~${z.depthIn}″` : '—')}
        ${fact(T('山脊风', 'Ridge wind'), wx.windMph != null ? `${Math.round(wx.windMph)} mph` : '—')}${fact(T('冻结高度', 'Freezing'), wx.fzlFt ? `${kft(wx.fzlFt.mid)} ft` : '—')}${fact(T('车程', 'Drive'), hm(driveFor(z, d)))}
      </section>
      <section class="wide"><h3>${T('雪崩', 'Avalanche')} · ${T('安全', 'safety')} ${d.safety ?? '—'}</h3>
        <div class="pavy">${pyramid(d.danger, 64)}<div>${d.danger?.ntl > 0 ? [['atl', '林线以上', 'Above treeline'], ['ntl', '林线附近', 'Near treeline'], ['btl', '林线以下', 'Below treeline']].map(([k, zh, en]) => `<p>${T(zh, en)} <b>${d.danger[k] || '—'} ${esc(d.danger[k] ? DANGER[d.danger[k]] : '')}</b></p>`).join('') : `<p class="mute">${T(`这一天没有 ${CTR(z)} 评级`, `No ${CTR(z)} rating for this day`)}</p>`}</div></div>
        ${z.nwac?.problems?.length && d.danger ? `<p class="fine">${T('雪崩问题：', 'Problems: ')}${z.nwac.problems.map(p => esc(EN ? p.name : p.zh)).join(' · ')}</p>` : ''}
        ${go('avy', T('雪崩预报全文', 'Full avalanche forecast'))}</section>
      <section class="wide"><h3>${T('雪况', 'Snow')} · ${T('滑雪指数', 'ski index')} ${d.score ?? '—'}</h3>
        ${d.surface ? `<p class="surf">${day > 0 ? T('预报 · ', 'Forecast · ') : ''}${esc(tx(d.surface, 'label'))}</p>` : ''}
        ${reasonsHtml(top(d.snowReasons, 4))}${go('snow', T('打分依据和积雪结构', 'Score and snowpack'))}</section>`;
  }

  function zonePage(z) {
    const d = z.days[day], el = $('#pzone');
    $('#pzbar').innerHTML = `<button type="button" id="pback" aria-label="${T('返回列表', 'Back to the list')}">‹</button><b class="pzn">${esc(z.name)}</b>${score(d)}${dnum(d.danger)}`;
    const body = { sum: () => overview(z, d), avy: () => avySection(z, d), snow: () => snowSection(z, d), wx: () => wxSection(z, d), obs: () => obsSection(z) + nwacStationSection(z) + stationSection(z), road: () => roadSection(z, d) + camSection(z) }[tab]();
    el.innerHTML = `<div class="pchips scrollx" role="tablist">${TABS.map(([k, zh, en]) => `<button type="button" role="tab" data-ptab="${k}" aria-selected="${k === tab}">${T(zh, en)}</button>`).join('')}</div><div class="detail pt-${tab}">${body}</div>`;
    // Long lists show their first few; one button brings the rest.
    for (const [sel, n, zh, en] of [['.ob', 3, '条观测', 'reports'], ['.cams>figure', 4, '个摄像头', 'cameras']]) {
      const items = [...el.querySelectorAll(sel)];
      if (items.length <= n + 1) continue;
      items.slice(n).forEach(x => { x.hidden = true; });
      const m = document.createElement('button');
      m.type = 'button'; m.className = 'pgo'; m.textContent = T(`再看 ${items.length - n} ${zh}`, `${items.length - n} more ${en}`) + ' ▾';
      m.onclick = () => { items.forEach(x => { x.hidden = false; }); m.remove(); };
      const box = items[0].parentElement; (box.matches('.cams') ? box : items.at(-1)).after(m);
    }
    el.querySelector('.pchips [aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  // → true when the phone layout is showing (app.js then skips the zone cards).
  window.phoneRender = (dt = data, dy = day) => {
    data = dt; day = dy;
    const on = phone.matches;
    document.body.classList.toggle('ph', on);
    if (!on) { document.body.classList.remove('pz', 'pset'); return false; }
    const z = zoneOf();
    document.body.classList.toggle('pz', !!z);
    $('#pago').textContent = T(`${ago(data.generated)}更新`, `Updated ${ago(data.generated)}`);
    $('#list').innerHTML = '';
    home();
    if (z) zonePage(z); else { $('#pzone').innerHTML = ''; $('#pzbar').innerHTML = ''; }
    const id = z?.id || null;
    if (id !== shown) { scrollTo(0, z ? 0 : listY); shown = id; }
    setTimeout(stickHeader, 0);
    return true;
  };

  document.addEventListener('click', e => {
    if (!phone.matches) return;
    const t = s => e.target.closest(s);
    let b;
    if (t('#pset')) { const o = document.body.classList.toggle('pset'); $('#pset').setAttribute('aria-expanded', String(o)); stickHeader(); if (o) scrollTo(0, 0); }
    else if (b = t('[data-metric]')) { metric = b.dataset.metric; store.set('ph-metric', metric); home(); $('#phome [aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }
    else if (b = t('[data-ptab]')) { tab = b.dataset.ptab; zonePage(zoneOf()); scrollTo(0, 0); }
    else if (t('.pmore')) { store.set('pnw-open', store0('pnw-open', 0) == 1 ? 0 : 1); home(); }
    else if (b = t('.phead')) toggleFold(b.dataset.fold, true);
    else if (b = t('.pfold')) toggleFold(b.dataset.fold);
    else if (t('#pback')) { if (fromList) history.back(); else { history.replaceState(null, '', location.pathname + location.search); window.phoneRender(); } }
    else if (t('#phome a.prow')) { listY = scrollY; fromList = true; tab = 'sum'; }
  });
  addEventListener('hashchange', () => { if (!phone.matches || !data) return; if (!zoneOf()) fromList = false; window.phoneRender(); });
};
