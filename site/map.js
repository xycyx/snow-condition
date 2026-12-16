// Map views (Leaflet):
//  1. 综合推荐: NWAC zones coloured by danger, each area's overall score with its safety and snow indices.
//  2. 实况: NOAA gridded colour layers (snow depth, SWE, observed precipitation), NWAC station values, observations.
//  3. Windy: embedded Windy forecast map.
/* global L */
(() => {
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = id => document.getElementById(id);
  const DANGER = ['无评级', '低', '中等', '显著', '高', '极高'];
  const DHEX = ['#9aa6b0', '#50b848', '#fff200', '#f7941e', '#ed1c24', '#231f20'];
  const VCOL = { 推荐: '#1d7a46', 可以考虑: '#0a6fa8', 谨慎: '#e0962b', 不推荐: '#b3261e', 无预报: '#5a6b78', 无雪崩预报: '#5a6b78' };
  const icol = v => v == null ? '#5a6b78' : v >= 75 ? '#1d7a46' : v >= 60 ? '#0a6fa8' : v >= 42 ? '#e0962b' : '#b3261e';
  const FLAG = { caught: '有人被卷入', triggered: '人为触发', avalanches: '看到雪崩', cracking: '裂纹', collapsing: '塌陷' };
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };

  // NOAA gridded layers (ArcGIS MapServer on mapservices.weather.noaa.gov), drawn as colour maps.
  const NOAA = 'https://mapservices.weather.noaa.gov/raster/rest/services';
  const RASTERS = {
    none: { label: '无' },
    depth: { label: '积雪深度', svc: 'snow/NOHRSC_Snow_Analysis', layer: 3, note: 'NOAA NOHRSC 积雪分析（1 km，每天更新 4 次），英寸' },
    swe: { label: '雪水当量 SWE', svc: 'snow/NOHRSC_Snow_Analysis', layer: 7, note: 'NOAA NOHRSC 雪水当量，英寸' },
    q24: { label: '24h 降水', svc: 'obs/rfc_qpe', layer: 28, note: 'NOAA 河流预报中心观测降水（雨 + 雪的水量），过去 24 小时，英寸' },
    q72: { label: '3 天降水', svc: 'obs/rfc_qpe', layer: 40, note: 'NOAA 观测降水，过去 3 天，英寸' },
    q168: { label: '7 天降水', svc: 'obs/rfc_qpe', layer: 56, note: 'NOAA 观测降水，过去 7 天，英寸' },
  };
  const ArcTiles = L.TileLayer.extend({
    getTileUrl(c) {
      const b = this._tileCoordsToBounds(c);
      const sw = L.CRS.EPSG3857.project(b.getSouthWest()), ne = L.CRS.EPSG3857.project(b.getNorthEast());
      return `${NOAA}/${this.options.svc}/MapServer/export?bbox=${sw.x},${sw.y},${ne.x},${ne.y}&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&layers=show:${this.options.layer}&f=image`;
    },
  });
  const legendCache = {};
  function rasterLegend(r) {
    const k = `${r.svc}/${r.layer}`;
    legendCache[k] ||= fetch(`${NOAA}/${r.svc}/MapServer/legend?f=json`).then(x => x.json())
      .then(j => (j.layers.find(l => l.layerId === r.layer)?.legend || []).filter(x => !/missing|less than 0\.01/i.test(x.label)))
      .catch(() => []);
    return legendCache[k];
  }

  // Station metrics. Steps feed both marker colours and the legend.
  const METRICS = {
    snow: { label: '24h 新雪', get: s => s.snow24In,
      steps: [[0, '#eef2f5', '0'], [1, '#9ecae1', '1–3'], [4, '#4292c6', '4–7'], [8, '#08519c', '8–11'], [12, '#08306b', '12+']] },
    density: { label: '新雪密度 %', get: s => s.densityPct,
      steps: [[0, '#4ba3e3', '<6 很轻'], [6, '#7cc6a4', '6–8 轻'], [9, '#e8d35b', '9–11 普通'], [12, '#ef8a3c', '12–15 偏重'], [16, '#c4352a', '16+ 重湿']] },
    swe: { label: '24h 降水 SWE', get: s => s.swe24In,
      steps: [[0, '#eef2f5', '0'], [0.1, '#a1d99b', '0.1–0.4'], [0.5, '#41ab5d', '0.5–0.9'], [1, '#006d2c', '1–1.9'], [2, '#00441b', '2+']] },
    rain: { label: '24h 降雨', get: s => s.rainIn,
      steps: [[0, '#eef2f5', '无'], [0.05, '#fdae6b', '少量'], [0.2, '#f16913', '0.2–0.5'], [0.5, '#a63603', '0.5+']] },
    gust: { label: '24h 最大阵风', get: s => s.gustMax24Mph,
      steps: [[0, '#eef2f5', '<15'], [15, '#fdd49e', '15–29'], [30, '#fc8d59', '30–49'], [50, '#d7301f', '50–69'], [70, '#7f0000', '70+']] },
    temp: { label: '当前气温', get: s => s.tempF,
      steps: [[-99, '#3f007d', '<10°F'], [10, '#6a51a3', '10–19'], [20, '#9ecae1', '20–27'], [28, '#fee391', '28–32'], [33, '#e6550d', '33+ 融化']] },
  };
  const colorFor = (m, v) => { let c = m.steps[0][1]; for (const [t, col] of m.steps) if (v >= t) c = col; return c; };
  const dark = hex => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8 & 255) * 587) + ((n & 255) * 114)) / 1000 < 140; };

  function spark(points, w = 150, h = 32, color = '#0a6fa8') {
    const v = points.filter(p => p[1] != null);
    if (v.length < 2) return '';
    const ys = v.map(p => p[1]), lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
    const n = points.length - 1;
    const d = v.map(p => `${(p[0] / n * w).toFixed(1)},${(h - 2 - (p[1] - lo) / span * (h - 4)).toFixed(1)}`).join(' ');
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${d}" fill="none" stroke="${color}" stroke-width="1.6"/></svg>`;
  }
  const series = (hourly, k) => (hourly || []).map((r, i) => [i, r[k]]);
  window.bcSpark = spark;
  window.bcSeries = series;

  let map, layers = {}, raster = null, data, day = 0, tab = store.get('wa-maptab2', 'score');
  let metric = store.get('wa-metric', 'snow'), rkey = store.get('wa-raster', 'depth'), showObs = store.get('wa-showobs', true);

  function stationPopup(s) {
    const ago = s.time ? Math.round((Date.now() - Date.parse(s.time)) / 36e5) : null;
    const row = (k, v) => v == null || v === '' ? '' : `<tr><th>${k}</th><td>${v}</td></tr>`;
    return `<div class="pop"><b>${esc(s.name)}</b>
      <div class="fine">${s.snowElev || s.tempElev ? esc((s.snowElev || s.tempElev).toLocaleString()) + ' ft · ' : ''}${ago != null ? `${ago} 小时前` : ''}</div>
      <table>
        ${row('24h 新雪', s.snow24In != null ? `${s.snow24In}″${s.snowDerived ? '（雪深变化）' : ''}` : null)}
        ${row('24h 降水 SWE', s.swe24In != null ? `${s.swe24In}″` : null)}
        ${row('新雪密度', s.densityPct != null ? `${s.densityPct}% · ${esc(s.density)}` : null)}
        ${row('其中降雨', s.rainIn ? `${s.rainIn}″` : null)}
        ${row('雪深', s.depthIn != null ? `${s.depthIn}″` : null)}
        ${row('气温', s.tempF != null ? `${s.tempF}°F（24h ${s.tempMin24F ?? '—'}–${s.tempMax24F ?? '—'}）` : null)}
        ${row('风 / 最大阵风', s.windMph != null || s.gustMax24Mph != null ? `${s.windMph ?? '—'} / ${s.gustMax24Mph ?? '—'} mph` : null)}
      </table>
      ${s.hourly ? `<div class="sp"><span>雪深</span>${spark(series(s.hourly, 2), 150, 30, '#2171b5')}</div><div class="sp"><span>气温</span>${spark(series(s.hourly, 1), 150, 30, '#e6550d')}</div>` : ''}
      <a href="${esc(s.url)}" target="_blank" rel="noopener">NWAC 站点页面</a></div>`;
  }

  function drawZones(opacity) {
    layers.zones.clearLayers();
    for (const z of data.nwacZones || []) {
      const dg = z.danger?.[day];
      const lvl = dg ? Math.max(dg.btl || 0, dg.ntl || 0, dg.atl || 0) : 0;
      const txt = dg && dg.ntl ? `林线以上 ${DANGER[dg.atl]} · 林线附近 ${DANGER[dg.ntl]} · 林线以下 ${DANGER[dg.btl]}` : '这一天没有评级';
      L.geoJSON(z.geometry, { style: { color: '#13232f', weight: 1.2, fillColor: DHEX[lvl], fillOpacity: lvl && opacity ? opacity : opacity ? 0.06 : 0 } })
        .bindPopup(`<div class="pop"><b>${esc(z.name)}</b><p>${esc(txt)}</p><a href="${esc(z.link)}" target="_blank" rel="noopener">NWAC 预报原文</a></div>`)
        .addTo(layers.zones);
    }
  }

  function drawScores() {
    layers.scores.clearLayers();
    for (const z of data.zones) {
      const d = z.days[day];
      const v = d.score ?? d.snow;
      const c = d.score != null ? VCOL[d.verdict] : icol(d.snow);
      const icon = L.divIcon({ className: 'zsc', iconSize: null,
        html: `<div class="zcard" style="--c:${c}"><b>${v ?? '—'}</b><span><em>${esc(z.name)}</em><small><i style="background:${icol(d.safety)}"></i>安全 ${d.safety ?? '—'} <i style="background:${icol(d.snow)}"></i>雪况 ${d.snow ?? '—'}</small></span></div>` });
      L.marker(z.point, { icon, title: z.name, zIndexOffset: 500 })
        .bindPopup(`<div class="pop"><b>${esc(z.name)}</b><p>${d.score != null ? `${esc(d.verdict)} · 综合 ${d.score}` : '没有雪崩预报，只看雪况'}<br>安全 ${d.safety ?? '—'} · 雪况 ${d.snow ?? '—'}</p>${d.surface ? `<p>雪面：${esc(d.surface.label)}</p>` : ''}<a href="#${esc(z.id)}">看详情</a></div>`)
        .addTo(layers.scores);
    }
    const rated = data.zones.some(z => z.days[day]?.safety != null);
    $('legend').innerHTML = `<b>${rated ? '综合推荐' : '雪况（这一天没有雪崩预报）'}</b>` +
      (rated ? Object.entries({ 推荐: '76+', 可以考虑: '60–75', 谨慎: '42–59', 不推荐: '<42' }).map(([k, t]) => `<span><i style="background:${VCOL[k]}"></i>${k} ${t}</span>`).join('') : '') +
      `<b style="margin-inline-start:10px">底色：NWAC 危险</b>` + DANGER.slice(1).map((k, i) => `<span><i style="background:${DHEX[i + 1]}"></i>${k}</span>`).join('');
  }

  function drawStations() {
    const m = METRICS[metric];
    layers.stations.clearLayers();
    const hourly = Object.fromEntries(data.zones.flatMap(z => z.nwacStations || []).map(s => [s.slug, s.hourly]));
    for (const s of data.stationsMap || []) {
      const v = m.get(s);
      const col = v == null ? '#ffffff' : colorFor(m, v);
      const txt = v == null ? '–' : `${Math.round(v * 10) / 10}`;
      const icon = L.divIcon({ className: 'stn', iconSize: null,
        html: `<span style="background:${col};color:${v != null && dark(col) ? '#fff' : '#111'}">${esc(txt)}</span>` });
      L.marker([s.lat, s.lon], { icon, title: s.name, riseOnHover: true, zIndexOffset: 1000 })
        .bindPopup(stationPopup({ ...s, hourly: hourly[s.slug] }), { maxWidth: 260 })
        .bindTooltip(esc(s.name), { direction: 'top', offset: [0, -10] })
        .addTo(layers.stations);
    }
  }

  function drawObs() {
    layers.obs.clearLayers();
    if (!showObs) return;
    const cut = Date.now() - 7 * 864e5;
    for (const o of data.observations?.items || []) {
      if (o.lat == null || Date.parse(o.date + 'T12:00:00Z') < cut) continue;
      const bad = o.flags.some(f => ['caught', 'triggered', 'avalanches'].includes(f));
      const warn = o.flags.some(f => ['cracking', 'collapsing'].includes(f));
      L.circleMarker([o.lat, o.lon], { radius: 6, weight: 2, color: '#fff', fillOpacity: 0.95, fillColor: bad ? '#b3261e' : warn ? '#f7941e' : '#6a51a3' })
        .bindPopup(`<div class="pop"><b>${esc(o.place || '')}</b><div class="fine">${esc(o.date)} · ${esc(o.observer || '')}</div>
          ${o.flags.length ? `<p>${o.flags.map(f => esc(FLAG[f] || f)).join('、')}</p>` : ''}<p>${esc(o.text)}</p>
          <a href="https://nwac.us/observations/" target="_blank" rel="noopener">NWAC 观测</a></div>`, { maxWidth: 280 })
        .addTo(layers.obs);
    }
  }

  async function drawRaster() {
    if (raster) { map.removeLayer(raster); raster = null; }
    const key = rkey, r = RASTERS[key];
    const leg = $('legend');
    const m = METRICS[metric];
    const stationLegend = `<div><b>气象站：${esc(m.label)}</b>` + m.steps.map(([, c, t]) => `<span><i style="background:${c}"></i>${esc(t)}</span>`).join('') + '</div>';
    const obsLegend = showObs ? `<div><b>观测（7 天）</b><span><i class="o" style="background:#b3261e"></i>雪崩</span><span><i class="o" style="background:#f7941e"></i>裂纹/塌陷</span><span><i class="o" style="background:#6a51a3"></i>其他</span></div>` : '';
    leg.innerHTML = stationLegend + obsLegend;
    if (!r.svc || tab !== 'live') return;
    raster = new ArcTiles('', { svc: r.svc, layer: r.layer, opacity: 0.7, maxZoom: 14, attribution: 'NOAA/NWS' }).addTo(map);
    const items = await rasterLegend(r);
    if (key !== rkey || tab !== 'live') return;
    const lab = t => t.replace('Greater than or equal to', '≥').replace(/\s*to\s*/g, '–').replace(/\s*-\s*/g, '–');
    leg.innerHTML = `<div class="rleg"><b>${esc(r.label)}</b>${items.map(x => `<span><img alt="" src="data:${x.contentType};base64,${x.imageData}">${esc(lab(x.label))}</span>`).join('')}<span class="fine">${esc(r.note)}</span></div>` + stationLegend + obsLegend;
  }

  function initLeaflet() {
    if (map || !window.L) return;
    map = L.map('map', { scrollWheelZoom: false, zoomSnap: 0.5 }).setView([47.3, -121.3], 7);
    const esri = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, attribution: 'Tiles © Esri' });
    const topo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: '© OpenStreetMap contributors, SRTM · OpenTopoMap (CC-BY-SA)' });
    const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, attribution: 'Imagery © Esri' });
    const base = { esri, topo, sat }[store.get('wa-base2', 'esri')] || esri;
    base.addTo(map);
    layers = { zones: L.layerGroup().addTo(map), scores: L.layerGroup(), stations: L.layerGroup(), obs: L.layerGroup() };
    L.control.layers({ 'Esri 地形': esri, 'OpenTopoMap 地形': topo, 'Esri 卫星': sat }, null, { collapsed: true }).addTo(map);
    map.on('baselayerchange', e => store.set('wa-base2', e.layer === topo ? 'topo' : e.layer === sat ? 'sat' : 'esri'));
    map.on('click', () => map.scrollWheelZoom.enable());
  }

  function show(t) {
    tab = t; store.set('wa-maptab2', t);
    for (const b of document.querySelectorAll('#mapTabs button')) b.setAttribute('aria-pressed', String(b.dataset.tab === t));
    $('obsPane').hidden = t === 'windy';
    $('windyPane').hidden = t !== 'windy';
    $('liveCtl').hidden = t !== 'live';
    if (t === 'windy') return drawWindy();
    initLeaflet();
    if (!map) return;
    map.invalidateSize();
    for (const k of ['scores', 'stations', 'obs']) map.removeLayer(layers[k]);
    if (t === 'score') {
      if (raster) { map.removeLayer(raster); raster = null; }
      drawZones(0.38); drawScores(); layers.scores.addTo(map);
      $('mapNote').innerHTML = '每个区域显示综合推荐分（没有雪崩预报的日子显示雪况指数），下面一行是两个分项。底色是 NWAC 当天各区的最高危险等级。点标签看详情。';
    } else {
      drawZones(0); drawStations(); drawObs();
      layers.stations.addTo(map); layers.obs.addTo(map);
      drawRaster();
      $('mapNote').innerHTML = '底图颜色是 NOAA 的网格数据（积雪深度、雪水当量，或观测降水），比单点更能看出雪带和雨影区。数字标签是 NWAC 气象站过去 24 小时的数据，点开看走势；圆点是最近 7 天的 <a href="https://nwac.us/observations/" target="_blank" rel="noopener">NWAC 用户观测</a>。新雪密度 = SWE ÷ 新雪，越低越粉。';
    }
  }

  // ---- Windy ----
  const W_OVERLAYS = [['snowAccu', '累计新雪'], ['ptype', '降水类型'], ['rain', '降水'], ['wind', '风'], ['gust', '阵风'], ['temp', '气温'], ['clouds', '云'], ['snowcover', '积雪']];
  const W_MODELS = [['ecmwf', 'ECMWF'], ['gfs', 'GFS'], ['icon', 'ICON'], ['namConus', 'NAM'], ['hrrrConus', 'HRRR']];
  let wo = store.get('wa-woverlay', 'snowAccu'), wm = store.get('wa-wmodel', 'ecmwf'), wz = store.get('wa-wzone', '');
  function windyUrl() {
    const z = data?.zones.find(x => x.id === wz);
    const [lat, lon] = z ? z.point : [47.35, -121.3];
    const p = new URLSearchParams({
      type: 'map', location: 'coordinates', metricRain: 'in', metricTemp: '°F', metricWind: 'mph',
      zoom: z ? '9' : '7', overlay: wo, product: wm, level: 'surface', lat, lon,
      ...(z ? { detailLat: z.point[0], detailLon: z.point[1], detail: 'true', marker: 'true' } : {}),
      message: 'true',
    });
    return `https://embed.windy.com/embed.html?${p}`;
  }
  function drawWindy(force) {
    const f = $('windyFrame');
    const seg = (id, list, cur) => { $(id).innerHTML = list.map(([k, t]) => `<button data-k="${k}" aria-pressed="${k === cur}">${t}</button>`).join(''); };
    seg('wOverlay', W_OVERLAYS, wo);
    seg('wModel', W_MODELS, wm);
    const sel = $('wZone');
    if (!sel.options.length) sel.innerHTML = `<option value="">全州</option>` + data.zones.map(z => `<option value="${esc(z.id)}">${esc(z.name)}</option>`).join('');
    sel.value = wz;
    const z = data.zones.find(x => x.id === wz);
    const [lat, lon] = z ? z.point : [47.35, -121.3];
    $('windyOpen').href = `https://www.windy.com/?${wo},${wm},${lat},${lon},${z ? 9 : 7}`;
    if (force || !f.src) f.src = windyUrl();
  }

  window.mapRender = (d, dy) => {
    data = d; day = dy;
    $('metric').innerHTML = Object.entries(METRICS).map(([k, v]) => `<button data-m="${k}" aria-pressed="${k === metric}">${v.label}</button>`).join('');
    $('raster').innerHTML = Object.entries(RASTERS).map(([k, v]) => `<button data-r="${k}" aria-pressed="${k === rkey}">${v.label}</button>`).join('');
    $('showObs').checked = showObs;
    show(tab);
  };

  $('mapTabs').addEventListener('click', e => { const b = e.target.closest('button[data-tab]'); if (b) show(b.dataset.tab); });
  $('metric').addEventListener('click', e => {
    const b = e.target.closest('button[data-m]'); if (!b) return;
    metric = b.dataset.m; store.set('wa-metric', metric);
    for (const x of document.querySelectorAll('#metric button')) x.setAttribute('aria-pressed', String(x === b));
    drawStations(); drawRaster();
  });
  $('raster').addEventListener('click', e => {
    const b = e.target.closest('button[data-r]'); if (!b) return;
    rkey = b.dataset.r; store.set('wa-raster', rkey);
    for (const x of document.querySelectorAll('#raster button')) x.setAttribute('aria-pressed', String(x === b));
    drawRaster();
  });
  $('showObs').addEventListener('change', e => { showObs = e.target.checked; store.set('wa-showobs', showObs); drawObs(); drawRaster(); });
  $('wOverlay').addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (b) { wo = b.dataset.k; store.set('wa-woverlay', wo); drawWindy(true); } });
  $('wModel').addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (b) { wm = b.dataset.k; store.set('wa-wmodel', wm); drawWindy(true); } });
  $('wZone').addEventListener('change', e => { wz = e.target.value; store.set('wa-wzone', wz); drawWindy(true); });
})();
