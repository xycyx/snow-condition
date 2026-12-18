// Map views (Leaflet):
//  1. 综合推荐: NWAC zones coloured by danger, each area's overall score with its safety and snow indices.
//  2. 实况: NOAA gridded colour layers (snow depth, observed precipitation), NWAC station values, observations.
//  3. Windy: embedded Windy forecast map.
/* global L */
(() => {
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = id => document.getElementById(id);
  const T = window.T, EN = window.LANG === 'en';
  const DANGER = T(['无评级', '低', '中等', '显著', '高', '极高'], ['no rating', 'Low', 'Moderate', 'Considerable', 'High', 'Extreme']);
  const DHEX = ['#9aa6b0', '#50b848', '#fff200', '#f7941e', '#ed1c24', '#231f20'];
  const VCOL = { 推荐: '#1d7a46', 可以考虑: '#0a6fa8', 谨慎: '#e0962b', 不推荐: '#b3261e', 无预报: '#5a6b78', 无雪崩预报: '#5a6b78', 路不通: '#8a96a0' };
  const icol = v => v == null ? '#5a6b78' : v >= 75 ? '#1d7a46' : v >= 60 ? '#0a6fa8' : v >= 42 ? '#e0962b' : '#b3261e';
  const FLAG = T({ caught: '有人被卷入', triggered: '人为触发', avalanches: '看到雪崩', cracking: '裂纹', collapsing: '塌陷' }, { caught: 'caught', triggered: 'human-triggered', avalanches: 'avalanches', cracking: 'cracking', collapsing: 'collapsing' });
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };

  // NOAA gridded layers (ArcGIS MapServer on mapservices.weather.noaa.gov), drawn as colour maps.
  const NOAA = 'https://mapservices.weather.noaa.gov/raster/rest/services';
  const RASTERS = {
    none: { label: T('无', 'None') },
    avy: { label: T('雪崩预报', 'Avalanche danger'), avy: true },
    depth: { label: T('积雪深度', 'Snow depth'), svc: 'snow/NOHRSC_Snow_Analysis', layer: 3, note: T('NOAA NOHRSC 积雪分析（1 km，每天更新 4 次），英寸', 'NOAA NOHRSC snow analysis (1 km, 4× daily), inches') },
    q24: { label: T('24h 降水', '24h precip'), svc: 'obs/rfc_qpe', layer: 28, note: T('NOAA 河流预报中心观测降水（雨 + 雪的水量），过去 24 小时，英寸', 'NOAA River Forecast Center observed precipitation (rain + snow water), last 24 h, inches') },
    q72: { label: T('3 天降水', '3-day precip'), svc: 'obs/rfc_qpe', layer: 40, note: T('NOAA 观测降水，过去 3 天，英寸', 'NOAA observed precipitation, last 3 days, inches') },
    q168: { label: T('7 天降水', '7-day precip'), svc: 'obs/rfc_qpe', layer: 56, note: T('NOAA 观测降水，过去 7 天，英寸', 'NOAA observed precipitation, last 7 days, inches') },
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
    snow: { label: T('24h 新雪', '24h snow'), get: s => s.snow24In,
      steps: [[0, '#eef2f5', '0'], [1, '#9ecae1', '1–3'], [4, '#4292c6', '4–7'], [8, '#08519c', '8–11'], [12, '#08306b', '12+']] },
    // Snow-to-liquid ratio (10:1 = 10% density). Higher = lighter.
    storm: { label: T('本轮新雪', 'Storm snow'), get: s => s.storm?.stormSnowIn ?? null,
      steps: [[0, '#eef2f5', '0'], [1, '#9ecae1', '1–5'], [6, '#4292c6', '6–11'], [12, '#08519c', '12–23'], [24, '#08306b', '24+']] },
    crust: { label: T('壳上新雪', 'Above crust'), get: s => s.storm?.aboveCrustIn ?? null,
      steps: [[0, '#c0392b', '0–1'], [2, '#e08e0b', '2–5'], [6, '#9ecae1', '6–11'], [12, '#4292c6', '12–23'], [24, '#08306b', '24+']] },
    // 24 h ratio when it snowed today, otherwise the last storm's.
    slr: { label: T('SLR', 'SLR'), get: s => (s.densityPct ? 100 / s.densityPct : s.storm?.stormSlr ?? null), fmt: v => `${Math.round(v)}`,
      steps: [[0, '#c0392b', T('<8:1 湿重', '<8:1 wet')], [8, '#e08e0b', T('8–11:1 偏重', '8–11:1 dense')], [11, '#8a8f98', T('11–14:1 中等', '11–14:1 average')], [14, '#3b8bd0', T('14–17:1 轻', '14–17:1 light')], [17, '#1f4e9c', T('17:1+ 干粉', '17:1+ blower')]] },
    swe: { label: T('24h 降水 SWE', '24h SWE'), get: s => s.swe24In,
      steps: [[0, '#eef2f5', '0'], [0.1, '#a1d99b', '0.1–0.4'], [0.5, '#41ab5d', '0.5–0.9'], [1, '#006d2c', '1–1.9'], [2, '#00441b', '2+']] },
    rain: { label: T('24h 降雨', '24h rain'), get: s => s.rainIn,
      steps: [[0, '#eef2f5', T('无', 'none')], [0.05, '#fdae6b', T('少量', 'trace')], [0.2, '#f16913', '0.2–0.5'], [0.5, '#a63603', '0.5+']] },
    wind: { label: T('当前风速', 'Wind now'), get: s => s.windMph,
      steps: [[0, '#eef2f5', '<10'], [10, '#fdd49e', '10–19'], [20, '#fc8d59', '20–29'], [30, '#d7301f', '30–39'], [40, '#7f0000', '40+']] },
    gust: { label: T('24h 最大阵风', '24h max gust'), get: s => s.gustMax24Mph,
      steps: [[0, '#eef2f5', '<15'], [15, '#fdd49e', '15–29'], [30, '#fc8d59', '30–49'], [50, '#d7301f', '50–69'], [70, '#7f0000', '70+']] },
    temp: { label: T('当前气温', 'Temp now'), get: s => s.tempF,
      steps: [[-99, '#3f007d', '<10°F'], [10, '#6a51a3', '10–19'], [20, '#9ecae1', '20–27'], [28, '#fee391', '28–32'], [33, '#e6550d', T('33+ 融化', '33+ melting')]] },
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
  let metric = store.get('wa-metric', 'storm');
  if (!METRICS[metric]) metric = 'slr';
  let rkey = store.get('wa-raster', 'avy'), showObs = store.get('wa-showobs', true);
  if (!RASTERS[rkey]) rkey = 'depth';

  function stationPopup(s) {
    const ago = s.time ? Math.round((Date.now() - Date.parse(s.time)) / 36e5) : null;
    const row = (k, v) => v == null || v === '' ? '' : `<tr><th>${k}</th><td>${v}</td></tr>`;
    return `<div class="pop"><b>${esc(s.name)}</b>${s.source === 'SNOTEL' ? ' <span class="fine">SNOTEL</span>' : ''}
      <div class="fine">${s.snowElev || s.tempElev ? esc((s.snowElev || s.tempElev).toLocaleString()) + ' ft · ' : ''}${ago != null ? T(`${ago} 小时前`, `${ago} h ago`) : ''}</div>
      <table>
        ${row(T('24h 新雪', '24h snow'), s.snow24In != null ? `${s.snow24In}″${s.snowDerived ? T('（雪深变化）', ' (depth change)') : ''}` : null)}
        ${row(T('24h 降水 SWE', '24h SWE'), s.swe24In != null ? `${s.swe24In}″` : null)}
        ${row(T('本轮风暴', 'This storm'), s.storm?.stormSnowIn != null ? `${s.storm.partial ? '≥' : ''}${s.storm.stormSnowIn}″${s.storm.stormSlr ? ` · ${s.storm.stormSlrSrc === 'temp' ? '≈' : ''}${Math.round(s.storm.stormSlr)}:1` : ''}${s.storm.ongoing ? T('（还在下）', ' (ongoing)') : ''}` : null)}
        ${row(T('壳上新雪', 'Above crust'), s.storm?.aboveCrustIn != null ? `${s.storm.aboveCrustIn}″ (${s.storm.crustKind === 'rain' ? T('rain crust', 'rain crust') : T('melt-freeze crust', 'melt crust')})` : null)}
        ${row(T('SLR', 'SLR'), s.densityPct != null ? `${s.slrSrc === 'temp' ? '≈' : ''}${Math.round(100 / s.densityPct)}:1 · ${esc(METRICS.slr.steps.reduce((a, [t, , l]) => (100 / s.densityPct >= t ? l : a), '').replace(/^\S+ /, ''))}${s.slrSrc === 'temp' && s.slrRange ? `<br><span class="fine">${T(`雪量太小，读数只能说明 ${s.slrRange[0]}–${s.slrRange[1]}:1，按下雪时气温取值`, `too little to measure well: readings allow ${s.slrRange[0]}–${s.slrRange[1]}:1, value from the temperature while snowing`)}</span>` : ''}` : null)}
        ${row(T('其中降雨', 'of which rain'), s.rainIn ? `${s.rainIn}″` : null)}
        ${row(T('雪深', 'Depth'), s.depthIn != null ? `${s.depthIn}″` : null)}
        ${row(T('气温', 'Temp'), s.tempF != null ? `${s.tempF}°F (24h ${s.tempMin24F ?? '—'}–${s.tempMax24F ?? '—'})` : null)}
        ${row(T('风 / 最大阵风', 'Wind / max gust'), s.windMph != null || s.gustMax24Mph != null ? `${s.windMph ?? '—'} / ${s.gustMax24Mph ?? '—'} mph` : null)}
      </table>
      ${s.hourly ? `<div class="sp"><span>${T('雪深', 'Depth')}</span>${spark(series(s.hourly, 2), 150, 30, '#2171b5')}</div><div class="sp"><span>${T('气温', 'Temp')}</span>${spark(series(s.hourly, 1), 150, 30, '#e6550d')}</div>` : ''}
      <a href="${esc(s.url)}" target="_blank" rel="noopener">${s.source === 'SNOTEL' ? T('NRCS SNOTEL 站点页面', 'NRCS SNOTEL site') : T('NWAC 站点页面', 'NWAC station page')}</a></div>`;
  }

  function drawZones(opacity) {
    layers.zones.clearLayers();
    for (const z of data.nwacZones || []) {
      const dg = z.danger?.[day];
      const lvl = dg ? Math.max(dg.btl || 0, dg.ntl || 0, dg.atl || 0) : 0;
      const txt = dg && dg.ntl ? T(`林线以上 ${DANGER[dg.atl]} · 林线附近 ${DANGER[dg.ntl]} · 林线以下 ${DANGER[dg.btl]}`, `Alpine ${DANGER[dg.atl]} · Near treeline ${DANGER[dg.ntl]} · Below treeline ${DANGER[dg.btl]}`) : T('这一天没有评级', 'No rating for this day');
      L.geoJSON(z.geometry, { style: { color: '#13232f', weight: 1.2, fillColor: DHEX[lvl], fillOpacity: lvl && opacity ? opacity : opacity ? 0.06 : 0 } })
        .bindPopup(`<div class="pop"><b>${esc(z.name)}</b><p>${esc(txt)}</p><a href="${esc(z.link)}" target="_blank" rel="noopener">${T('NWAC 预报原文', 'NWAC forecast')}</a></div>`)
        .addTo(layers.zones);
    }
  }

  function drawScores() {
    layers.scores.clearLayers();
    for (const z of data.zones) {
      const d = z.days[day];
      const dg = d.danger;
      const digits = dg && dg.ntl > 0 ? [dg.atl, dg.ntl, dg.btl].map(n => `<i class="dg" style="background:${DHEX[n > 0 ? n : 0]};color:${n === 2 ? '#222' : '#fff'}">${n > 0 ? n : '–'}</i>`).join('') : `<span>${T('无雪崩预报', 'no rating')}</span>`;
      const c = d.blocked ? '#8a96a0' : VCOL[d.verdict];
      const icon = L.divIcon({ className: 'zsc', iconSize: null,
        html: `<div class="zcard${d.blocked ? ' closed' : ''}" style="--c:${c}"><b>${d.snow ?? '—'}</b><span><em>${d.blocked ? '🚧 ' : ''}${esc(z.name)}</em><small>${'Avy'} ${digits}</small></span></div>` });
      L.marker(z.point, { icon, title: z.name, zIndexOffset: d.blocked ? 400 : 500 })
        .bindPopup(`<div class="pop"><b>${esc(z.name)}</b><p>${d.blocked ? T('🚧 这一天路不通<br>', '🚧 Road closed this day<br>') : ''}${T('滑雪指数', 'Ski index')} ${d.snow ?? '—'} · ${esc(window.verdict(d.verdict))}<br>${T('安全', 'Safety')} ${d.safety ?? '—'}</p>${d.surface ? `<p>${T('雪面', 'Surface')}: ${esc(window.tx(d.surface, 'label'))}</p>` : ''}<a href="#${esc(z.id)}">${T('看详情', 'Details')}</a></div>`)
        .addTo(layers.scores);
    }
    const rated = data.zones.some(z => z.days[day]?.safety != null);
    $('legend').innerHTML = `<b>${T('滑雪指数', 'Ski index')}</b>` +
      Object.entries({ 推荐: '80+', 可以考虑: '65–79', 谨慎: '50–64', 不推荐: '<50' }).map(([k, t]) => `<span><i style="background:${VCOL[k]}"></i>${esc(window.verdict(k))} ${t}</span>`).join('') +
      `<span><i style="background:#8a96a0"></i>🚧 ${T('路不通', 'road closed')}</span>` + `<span>${T('小字：Avy 林线以上/附近/以下', 'small: Avy above/near/below treeline')}</span>` +
      `<b style="margin-inline-start:10px">${T('底色：NWAC Avy', 'Fill: NWAC Avy')}</b>` + DANGER.slice(1).map((k, i) => `<span><i style="background:${DHEX[i + 1]}"></i>${k}</span>`).join('');
  }

  function drawStations() {
    const m = METRICS[metric];
    layers.stations.clearLayers();
    const hourly = Object.fromEntries(data.zones.flatMap(z => z.nwacStations || []).map(s => [s.slug, s.hourly]));
    for (const s of [...(data.stationsMap || []), ...(data.snotel || [])]) {
      const v = m.get(s);
      const sn = s.source === 'SNOTEL';
      if (sn && v == null) continue; // SNOTEL has no wind or rain gauge: leave it off those maps
      const col = v == null ? '#ffffff' : colorFor(m, v);
      const txt = v == null ? '–' : m.fmt ? m.fmt(v) : `${Math.round(v * 10) / 10}`;
      const icon = L.divIcon({ className: (sn ? 'stn snotel' : 'stn') + (v == null ? ' nil' : ''), iconSize: null,
        html: `<span style="background:${col};color:${v != null && dark(col) ? '#fff' : '#111'}">${esc(txt)}</span>` });
      L.marker([s.lat, s.lon], { icon, title: s.name, riseOnHover: true, zIndexOffset: sn ? 900 : 1000 })
        .bindPopup(stationPopup({ ...s, hourly: s.hourly || hourly[s.slug] }), { maxWidth: 260 })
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
      L.marker([o.lat, o.lon], { icon: obsIcon(bad ? 'bad' : warn ? 'warn' : 'obs'), title: o.place || '', zIndexOffset: 1200 })
        .bindPopup(`<div class="pop"><b>${esc(o.place || '')}</b><div class="fine">${esc(o.date)} · ${esc(o.observer || '')}</div>
          ${o.flags.length ? `<p>${o.flags.map(f => esc(FLAG[f] || f)).join(T('、', ', '))}</p>` : ''}<p>${esc(o.text)}</p>
          <a href="https://nwac.us/observations/" target="_blank" rel="noopener">${T('NWAC 观测', 'NWAC observations')}</a></div>`, { maxWidth: 280 })
        .addTo(layers.obs);
    }
  }

  // Observations: a map pin with a glyph (not a dot, so they don't look like stations).
  const OBS = { bad: ['#b3261e', '!'], warn: ['#f7941e', '≈'], obs: ['#6a51a3', '✎'] };
  const pinSvg = (k, w = 20) => `<svg width="${w}" height="${w * 1.3}" viewBox="0 0 20 26" aria-hidden="true"><path d="M10 25C10 25 2 15.5 2 9.5a8 8 0 0 1 16 0C18 15.5 10 25 10 25z" fill="${OBS[k][0]}" stroke="#fff" stroke-width="1.6"/><text x="10" y="13" text-anchor="middle" font-size="10" font-weight="700" fill="#fff" font-family="system-ui,sans-serif">${OBS[k][1]}</text></svg>`;
  const obsIcon = k => L.divIcon({ className: 'obspin', html: pinSvg(k), iconSize: [20, 26], iconAnchor: [10, 25], popupAnchor: [0, -22] });

  async function drawRaster() {
    if (raster) { map.removeLayer(raster); raster = null; }
    const key = rkey, r = RASTERS[key];
    const leg = $('legend');
    const m = METRICS[metric];
    const stationLegend = `<div><b>${T('气象站', 'Stations')}: ${esc(m.label)}</b>` + m.steps.map(([, c, t]) => `<span><i style="background:${c}"></i>${esc(t)}</span>`).join('')
      + `<span class="stkind"><span class="stn-l">12</span> NWAC <span class="stn-l sq">12</span> ${T('SNOTEL（NRCS，补充雪场之外的地方）', 'SNOTEL (NRCS, fills in away from ski areas)')}</span></div>`;
    const obsLegend = showObs ? `<div><b>${T('观测（7 天）', 'Observations (7 days)')}</b><span>${pinSvg('bad', 13)} ${T('雪崩', 'avalanches')}</span><span>${pinSvg('warn', 13)} ${T('裂纹/塌陷', 'cracking/collapsing')}</span><span>${pinSvg('obs', 13)} ${T('其他', 'other')}</span></div>` : '';
    leg.innerHTML = stationLegend + obsLegend;
    if (tab === 'live') drawZones(r.avy ? 0.5 : 0);
    if (r.avy) {
      leg.innerHTML = `<div><b>${T('NWAC Avy（当天各区最高一层）', 'NWAC Avy (highest band in each zone that day)')}</b>` + DANGER.slice(1).map((k, i) => `<span><i style="background:${DHEX[i + 1]}"></i>${i + 1} ${k}</span>`).join('') + '</div>' + stationLegend + obsLegend;
      return;
    }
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
    L.control.layers({ [T('Esri 地形', 'Esri topo')]: esri, [T('OpenTopoMap 地形', 'OpenTopoMap')]: topo, [T('Esri 卫星', 'Esri satellite')]: sat }, null, { collapsed: true }).addTo(map);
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
      $('mapNote').innerHTML = T('大数字是滑雪指数；小字是 NWAC Avy 等级（林线以上/附近/以下），安全不混进分数。底色是 NWAC 当天各区最高的 Avy 等级。🚧 灰色 = 当天路不通。点标签看详情。', 'The big number is the ski index; the small digits are the NWAC Avy rating (above / near / below treeline), kept separate from the score. The fill is the highest NWAC danger in each zone that day. 🚧 grey = road closed that day. Tap a label for details.');
    } else {
      drawStations(); drawObs();
      layers.stations.addTo(map); layers.obs.addTo(map);
      drawRaster();
      $('mapNote').innerHTML = T('底图颜色是 NOAA 的网格数据（积雪深度或观测降水），比单点更能看出雪带和雨影区。数字标签是 NWAC 气象站的数据（24 小时，或本轮风暴 / 壳上新雪），点开看走势；地图针是最近 7 天的 <a href="https://nwac.us/observations/" target="_blank" rel="noopener">NWAC 用户观测</a>。SLR 10:1 = 1″ 水下 10″ 雪，越高越轻。方块标签是 SNOTEL 站：只有雪深、SWE 和气温，没有风和雨量。<br>NWAC 站的几种雪数据含义不同：<b>24h 新雪</b>是新雪板（24Sno）的读数，板子大约一天清一次，所以是“上次清板以来”；<b>本轮新雪 / 壳上新雪</b>把新雪板每小时的增量加起来（清板不算负数，单小时的跳变滤掉），没有新雪板的站才用雪深变化，会被沉降吃掉一部分；<b>雪深</b>是总积雪。白色小点 = 这个站没有这项传感器，或者记录还不够 3 天。', 'The colour layer is NOAA gridded data (snow depth or observed precipitation), which shows snow belts and rain shadows better than points. Number labels are NWAC station values (last 24 h, or this storm / snow above the crust); tap for trends. Pins are <a href="https://nwac.us/observations/" target="_blank" rel="noopener">NWAC observations</a> from the last 7 days. SLR 10:1 = 10″ of snow per 1″ of water; higher is lighter. Square labels are SNOTEL sites: depth, SWE and temperature only, no wind or rain.<br>NWAC snow values mean different things: <b>24h snow</b> is the new-snow board (24Sno), cleared about once a day, so it is “since the last clearing”; <b>storm snow / above crust</b> add up the board’s hourly rises (a clearing is not negative snow, one-hour spikes are dropped), and only stations without a board use the depth change, which settling eats into; <b>depth</b> is the total snowpack. A small white dot = the station has no such sensor, or under 3 days of record.');
    }
  }

  // ---- Windy ----
  const W_OVERLAYS = T([['snowAccu', '累计新雪'], ['ptype', '降水类型'], ['rain', '降水'], ['wind', '风'], ['gust', '阵风'], ['temp', '气温'], ['clouds', '云'], ['snowcover', '积雪']], [['snowAccu', 'New snow'], ['ptype', 'Precip type'], ['rain', 'Precip'], ['wind', 'Wind'], ['gust', 'Gusts'], ['temp', 'Temp'], ['clouds', 'Clouds'], ['snowcover', 'Snow depth']]);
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
    if (!sel.options.length) sel.innerHTML = `<option value="">${T('全州', 'Statewide')}</option>` + data.zones.map(z => `<option value="${esc(z.id)}">${esc(z.name)}</option>`).join('');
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

  // Opening the live tab starts on this storm's snow at the stations over the NWAC danger map.
  $('mapTabs').addEventListener('click', e => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    if (b.dataset.tab === 'live' && tab !== 'live') {
      metric = 'storm'; rkey = 'avy'; store.set('wa-metric', metric); store.set('wa-raster', rkey);
      for (const x of document.querySelectorAll('#metric button')) x.setAttribute('aria-pressed', String(x.dataset.m === metric));
      for (const x of document.querySelectorAll('#raster button')) x.setAttribute('aria-pressed', String(x.dataset.r === rkey));
    }
    show(b.dataset.tab);
  });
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
