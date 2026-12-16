// Map views: NWAC zones coloured by danger + NWAC station observations (Leaflet), and an embedded Windy map.
/* global L */
(() => {
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DANGER = ['无评级', '低', '中等', '显著', '高', '极高'];
  const DHEX = ['#9aa6b0', '#50b848', '#fff200', '#f7941e', '#ed1c24', '#231f20'];
  const VCOL = { 推荐: '#1d7a46', 可以考虑: '#0a6fa8', 谨慎: '#e0962b', 不推荐: '#b3261e', 无预报: '#5a6b78' };
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };

  // Station metrics. `scale` maps a value to a colour step; the legend reads the same steps.
  const METRICS = {
    snow: { label: '24h 新雪', unit: '″', get: s => s.snow24In,
      steps: [[0, '#d7dde2', '0'], [1, '#c6dbef', '1–3'], [4, '#6baed6', '4–7'], [8, '#2171b5', '8–11'], [12, '#08306b', '12+']] },
    density: { label: '新雪密度', unit: '%', get: s => s.densityPct,
      steps: [[0, '#4ba3e3', '<6 很轻'], [6, '#7cc6a4', '6–8 轻'], [9, '#e8d35b', '9–11 普通'], [12, '#ef8a3c', '12–15 偏重'], [16, '#c4352a', '16+ 重湿']] },
    swe: { label: '24h 降水 SWE', unit: '″', get: s => s.swe24In,
      steps: [[0, '#d7dde2', '0'], [0.1, '#c7e9c0', '0.1–0.4'], [0.5, '#74c476', '0.5–0.9'], [1, '#238b45', '1–1.9'], [2, '#00441b', '2+']] },
    rain: { label: '24h 降雨', unit: '″', get: s => s.rainIn,
      steps: [[0, '#d7dde2', '无'], [0.05, '#fdd0a2', '少量'], [0.2, '#fd8d3c', '0.2–0.5'], [0.5, '#d94801', '0.5+']] },
    gust: { label: '24h 最大阵风', unit: ' mph', get: s => s.gustMax24Mph,
      steps: [[0, '#d7dde2', '<15'], [15, '#fdd49e', '15–29'], [30, '#fc8d59', '30–49'], [50, '#d7301f', '50–69'], [70, '#7f0000', '70+']] },
    temp: { label: '当前气温', unit: '°F', get: s => s.tempF,
      steps: [[-99, '#3f007d', '<10'], [10, '#6a51a3', '10–19'], [20, '#9ecae1', '20–27'], [28, '#fee391', '28–32'], [33, '#e6550d', '33+ 融化']] },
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

  let map, zoneLayer, stationLayer, scoreLayer, data, day = 0;
  let metric = store.get('wa-metric', 'snow');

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

  function drawStations() {
    const m = METRICS[metric];
    stationLayer.clearLayers();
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
        .addTo(stationLayer);
    }
    document.getElementById('legend').innerHTML = `<b>${esc(m.label)}</b>` +
      m.steps.map(([, c, t]) => `<span><i style="background:${c}"></i>${esc(t)}</span>`).join('') +
      `<span><i style="background:#fff;border:1px solid #999"></i>无数据</span>`;
  }

  function drawZones() {
    zoneLayer.clearLayers();
    for (const z of data.nwacZones || []) {
      const dg = z.danger?.[day];
      const lvl = dg ? Math.max(dg.btl || 0, dg.ntl || 0, dg.atl || 0) : 0;
      const txt = dg && dg.ntl ? `林线以上 ${DANGER[dg.atl]} · 林线附近 ${DANGER[dg.ntl]} · 林线以下 ${DANGER[dg.btl]}` : '这一天没有评级';
      L.geoJSON(z.geometry, { style: { color: '#13232f', weight: 1.2, fillColor: DHEX[lvl], fillOpacity: lvl ? 0.38 : 0.12 } })
        .bindPopup(`<div class="pop"><b>${esc(z.name)}</b><p>${esc(txt)}</p><a href="${esc(z.link)}" target="_blank" rel="noopener">NWAC 预报原文</a></div>`)
        .addTo(zoneLayer);
    }
    scoreLayer.clearLayers();
    for (const z of data.zones) {
      const d = z.days[day];
      const icon = L.divIcon({ className: 'zsc', iconSize: null,
        html: `<b style="background:${VCOL[d.verdict] || '#5a6b78'}">${d.score ?? '—'}</b>` });
      L.marker(z.point, { icon, title: z.name })
        .bindTooltip(`${esc(z.name)} · ${esc(d.verdict)}`, { direction: 'right', offset: [12, 0] })
        .bindPopup(`<div class="pop"><b>${esc(z.name)}</b><p>${esc(d.verdict)} · ${d.score ?? '—'} 分</p><a href="#${esc(z.id)}">看详情</a></div>`)
        .addTo(scoreLayer);
    }
  }

  function initLeaflet() {
    if (map || !window.L) return;
    map = L.map('map', { scrollWheelZoom: false, zoomSnap: 0.5 }).setView([47.4, -121.3], 7);
    const topo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      maxZoom: 17, attribution: '© OpenStreetMap contributors, SRTM · OpenTopoMap (CC-BY-SA)' });
    const esri = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18, attribution: 'Tiles © Esri' });
    const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18, attribution: 'Imagery © Esri' });
    (store.get('wa-base', 'topo') === 'esri' ? esri : store.get('wa-base', 'topo') === 'sat' ? sat : topo).addTo(map);
    zoneLayer = L.layerGroup().addTo(map);
    stationLayer = L.layerGroup().addTo(map);
    scoreLayer = L.layerGroup().addTo(map);
    L.control.layers({ 'OpenTopoMap 地形': topo, 'Esri 地形': esri, 'Esri 卫星': sat },
      { 'NWAC 雪崩区': zoneLayer, '气象站': stationLayer, '推荐分数': scoreLayer }, { collapsed: true }).addTo(map);
    map.on('baselayerchange', e => store.set('wa-base', e.layer === esri ? 'esri' : e.layer === sat ? 'sat' : 'topo'));
    map.on('click', () => map.scrollWheelZoom.enable());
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
    const f = document.getElementById('windyFrame');
    const seg = (id, list, cur) => { document.getElementById(id).innerHTML = list.map(([k, t]) => `<button data-k="${k}" aria-pressed="${k === cur}">${t}</button>`).join(''); };
    seg('wOverlay', W_OVERLAYS, wo);
    seg('wModel', W_MODELS, wm);
    const sel = document.getElementById('wZone');
    if (!sel.options.length) sel.innerHTML = `<option value="">全州</option>` + data.zones.map(z => `<option value="${esc(z.id)}">${esc(z.name)}</option>`).join('');
    sel.value = wz;
    const z = data.zones.find(x => x.id === wz);
    const [lat, lon] = z ? z.point : [47.35, -121.3];
    document.getElementById('windyOpen').href = `https://www.windy.com/?${wo},${wm},${lat},${lon},${z ? 9 : 7}${z ? ',m:' : ''}`;
    if (force || !f.src) f.src = windyUrl();
  }

  function show(tab) {
    store.set('wa-maptab', tab);
    for (const b of document.querySelectorAll('#mapTabs button')) b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
    document.getElementById('obsPane').hidden = tab !== 'obs';
    document.getElementById('windyPane').hidden = tab !== 'windy';
    if (tab === 'obs') { initLeaflet(); if (map) { map.invalidateSize(); drawZones(); drawStations(); } }
    else drawWindy();
  }

  window.mapRender = (d, dy) => {
    data = d; day = dy;
    const m = document.getElementById('metric');
    m.innerHTML = Object.entries(METRICS).map(([k, v]) => `<button data-m="${k}" aria-pressed="${k === metric}">${v.label}</button>`).join('');
    const tab = store.get('wa-maptab', 'obs');
    if (tab === 'obs') show('obs');
    else if (!document.getElementById('windyFrame').src) show('windy');
  };

  document.getElementById('mapTabs').addEventListener('click', e => { const b = e.target.closest('button[data-tab]'); if (b) show(b.dataset.tab); });
  document.getElementById('metric').addEventListener('click', e => {
    const b = e.target.closest('button[data-m]'); if (!b) return;
    metric = b.dataset.m; store.set('wa-metric', metric);
    for (const x of document.querySelectorAll('#metric button')) x.setAttribute('aria-pressed', String(x === b));
    drawStations();
  });
  document.getElementById('wOverlay').addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (b) { wo = b.dataset.k; store.set('wa-woverlay', wo); drawWindy(true); } });
  document.getElementById('wModel').addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (b) { wm = b.dataset.k; store.set('wa-wmodel', wm); drawWindy(true); } });
  document.getElementById('wZone').addEventListener('change', e => { wz = e.target.value; store.set('wa-wzone', wz); drawWindy(true); });
})();
