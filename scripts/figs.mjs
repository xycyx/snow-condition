// Teaching figures for the weather explainer: official NOAA live images that show this week's weather
// pattern, picked by what the forecast discussions talk about. Each figure lists candidate URLs; the build
// checks them (the image has to answer now, as an image) and publishes only the first that works, so the
// page never shows a guessed link. All are US-government products (public domain); credit stays on.

const STAR = 'https://cdn.star.nesdis.noaa.gov/GOES18/ABI/SECTOR/pnw';

export const FIGS = {
  // The same water-vapour band, but wide enough to show the Pacific where the moisture comes from. Candidates in
  // order: Northern Pacific sector, US West Coast sector, full disk; the build keeps the first that answers.
  wvp: {
    zh: '太平洋水汽卫星图（GOES-West，中层水汽）', en: 'Pacific water vapour (GOES-West, mid-level)',
    urls: ['np/09/1800x1080.jpg', 'np/09/900x540.jpg', 'np/09/latest.jpg', 'wus/09/1000x1000.jpg', 'wus/09/latest.jpg'].map(u => `https://cdn.star.nesdis.noaa.gov/GOES18/ABI/SECTOR/${u}`)
      .concat(['https://cdn.star.nesdis.noaa.gov/GOES18/ABI/FD/09/1808x1808.jpg', 'https://cdn.star.nesdis.noaa.gov/GOES18/ABI/FD/09/latest.jpg']),
    page: 'https://www.star.nesdis.noaa.gov/GOES/index.php', credit: 'NOAA / NESDIS STAR', snapshot: true,
    // Per view: a crop (in % of the image) and our own labels (in % of the full image). Geography only: the
    // moisture band moves every day, so it is never labelled. Placed by eye on a 1800×1080 np snapshot, where
    // north points up and to the right (the sector is centred on Alaska).
    views: {
      '/np/': {
        w: 1800, h: 1080, crop: { x0: 38.9, x1: 100, y0: 18.5, y1: 100 },
        labels: [
          { x: 83.8, y: 46.8, zh: '西雅图', en: 'Seattle', kind: 'place' },
          { x: 88.5, y: 43.5, zh: '华盛顿州', en: 'Washington', kind: 'note' },
          { x: 79.5, y: 37.5, zh: 'BC', en: 'BC', kind: 'note' },
          { x: 95.5, y: 69.5, zh: '加州', en: 'California', kind: 'note' },
          { x: 53.5, y: 24.5, zh: '阿拉斯加', en: 'Alaska', kind: 'note' },
          { x: 62, y: 86, zh: '太 平 洋', en: 'PACIFIC OCEAN', kind: 'big' },
        ],
      },
    },
    look: {
      zh: '亮白、绿色是潮湿的中高层空气，深蓝、黄色是下沉的干空气。从太平洋中部斜着伸向华州的那条又窄又长的湿带，就是大气河（atmospheric river）；它对准哪里，哪里就下得最多、雪线也最高。它后面卷起来的逗号状云是低压（trough），干的一块压过来通常就是雪停。',
      en: 'Bright white and green are moist mid- and upper-level air; dark blue and yellow are dry sinking air. A long narrow moist band reaching from the central Pacific to Washington is an atmospheric river: where it points gets the most precipitation and the highest snow line. The comma-shaped swirl behind it is the trough; a dry slot arriving usually means the snow stops.',
    },
  },
  wv: {
    zh: '水汽卫星云图（GOES-West，中层水汽）', en: 'Water-vapour satellite (GOES-West, mid-level)',
    urls: [`${STAR}/09/GOES18-PNW-09-600x600.gif`, `${STAR}/09/1200x1200.jpg`, `${STAR}/09/latest.jpg`, `${STAR}/08/latest.jpg`],
    page: 'https://www.star.nesdis.noaa.gov/GOES/sector.php?sat=G18&sector=pnw', credit: 'NOAA / NESDIS STAR',
    look: {
      zh: '亮白、橙红是潮湿的中高层空气，深色是下沉的干空气。看太平洋上过来的那条湿带（atmospheric river 是又窄又长的一条），和它后面像逗号一样卷起来的低压（trough）。干的一块压过来，通常就是雪停、转晴的时候。',
      en: 'Bright/warm colours are moist mid- and upper-level air, dark is dry sinking air. Look for the moist plume coming off the Pacific (an atmospheric river is a long narrow one) and the comma-shaped swirl of the trough behind it. A dark dry slot arriving usually means the snow stops.',
    },
  },
  sat: {
    zh: '卫星云图（GOES-West GeoColor）', en: 'Satellite (GOES-West GeoColor)',
    urls: [`${STAR}/GEOCOLOR/GOES18-PNW-GEOCOLOR-600x600.gif`, `${STAR}/GEOCOLOR/1200x1200.jpg`, `${STAR}/GEOCOLOR/latest.jpg`],
    page: 'https://www.star.nesdis.noaa.gov/GOES/sector.php?sat=G18&sector=pnw', credit: 'NOAA / NESDIS STAR',
    look: {
      zh: '白天是真彩色，晚上是红外。晴天看雪线在哪：山上白、低处绿褐。低处一片平平的灰白而山顶露出来，就是低云/雾被逆温压在下面（inversion），山上反而暖、晴。一格一格的爆米花状小云是冷空气里的阵雪（showers）。',
      en: 'True colour by day, infrared at night. On a clear day you can see the snow line. Flat grey cloud filling the lowlands with peaks poking out is fog or low cloud under an inversion: warmer and sunny up high. Popcorn-like cells are showers in cold air.',
    },
  },
  radar: {
    zh: '雷达回波（太平洋西北）', en: 'Radar (Pacific Northwest)',
    urls: ['https://radar.weather.gov/ridge/standard/PACNORTHWEST_loop.gif', 'https://radar.weather.gov/ridge/standard/KATX_loop.gif'],
    page: 'https://radar.weather.gov/', credit: 'NOAA / NWS',
    look: {
      zh: '看降水带往哪走、有没有停在一个地方不动。Puget Sound 里从海岸一直伸到 Snoqualmie/Stevens 的一条窄带，就是辐合带（Puget Sound Convergence Zone）：两边晴、它底下下大雪。注意雷达在山里被挡，Cascades 东坡看到的偏少。',
      en: 'Watch where the bands move and whether one stalls. A narrow band from the coast across Puget Sound into Snoqualmie/Stevens is the Puget Sound Convergence Zone: clear on both sides, heavy snow under it. Mountains block the beam, so the east slopes look drier than they are.',
    },
  },
  sfc: {
    zh: '太平洋地面天气图（OPC，锋面和气压）', en: 'Pacific surface analysis (OPC: fronts and pressure)',
    urls: ['https://ocean.weather.gov/P_sfc_full_ocean_color.png', 'https://ocean.weather.gov/P_sfc_full_ocean.gif', 'https://www.wpc.ncep.noaa.gov/sfc/namussfcwbg.gif', 'https://www.wpc.ncep.noaa.gov/sfc/usfntsfcwbg.gif'],
    page: 'https://ocean.weather.gov/Pac_tab.php', credit: 'NOAA / NWS OPC',
    look: {
      zh: 'L 是低压，H 是高压，线是等压线：越密风越大。蓝色带三角是冷锋，红色带半圆是暖锋，紫色是锢囚锋。暖锋先到：雪线升高、雪变重；冷锋过后：雪线下降、转阵雪、雪变轻。等压线南北向挤在 Cascades 两侧时，山口容易刮东风。',
      en: 'L is low, H is high; lines are isobars, tighter means windier. Blue with triangles: cold front; red with half-circles: warm front; purple: occluded. The warm front comes first (snow line up, heavier snow); behind the cold front the snow line drops, showers start and the snow gets lighter. Isobars bunched across the Cascades mean east wind in the passes.',
    },
  },
  fronts: {
    zh: '明后天锋面预报（WPC）', en: 'Fronts forecast (WPC)',
    urls: ['https://www.wpc.ncep.noaa.gov/basicwx/92fndfd.gif', 'https://www.wpc.ncep.noaa.gov/basicwx/94fndfd.gif'],
    page: 'https://www.wpc.ncep.noaa.gov/basicwx/basicwx_ndfd.php', credit: 'NOAA / NWS WPC',
    look: {
      zh: '预报员画的未来一两天的锋面和降水区（绿色雨、蓝色雪、紫色混合）。把它和今天的地面图对着看：锋面什么时候过 Cascades，就是雪线什么时候掉下来。',
      en: 'Forecasters’ fronts and precipitation for the next day or two (green rain, blue snow, purple mix). Compare with today’s analysis: when the front crosses the Cascades is when the snow line drops.',
    },
  },
  ua500: {
    zh: '500 hPa 高空图（OPC）', en: '500 hPa upper-air map (OPC)',
    urls: ['https://ocean.weather.gov/P_500_full_ocean_color.png', 'https://ocean.weather.gov/P_500.gif', 'https://ocean.weather.gov/shtml/P_00hr500.gif'],
    page: 'https://ocean.weather.gov/Pac_tab.php', credit: 'NOAA / NWS OPC',
    look: {
      zh: '约 18,000 ft 高的气流，天气系统沿着它走。向南凹下去的是槽（trough）：冷、不稳定、多雪；向北拱起的是脊（ridge）：暖、晴、干。槽在西海岸外面时西南气流又湿又暖；槽过去以后转西北气流，冷、阵雪、雪轻。',
      en: 'The flow at about 18,000 ft that steers the weather. A dip south is a trough (cold, unsettled, snowy); a bulge north is a ridge (warm, dry, clear). With the trough offshore the flow is southwesterly, moist and mild; once it passes it turns northwesterly: cold, showery, lighter snow.',
    },
  },
  qpf: {
    zh: '未来 3 天累计降水（WPC，水当量）', en: '3-day precipitation (WPC, liquid)',
    urls: ['https://www.wpc.ncep.noaa.gov/qpf/d13_fill.gif', 'https://www.wpc.ncep.noaa.gov/qpf/p72i.gif'],
    page: 'https://www.wpc.ncep.noaa.gov/qpf/qpf2.shtml', credit: 'NOAA / NWS WPC',
    look: {
      zh: '单位是英寸水当量，不是雪。乘以 SLR 才是雪：1″ 水在 10:1 时约 10″ 雪。看最大值落在 Olympics 和 Cascades 西坡，东坡明显少：这是山把水汽“挤”出来的地形抬升（orographic lift）和背风雨影（rain shadow）。',
      en: 'Inches of water, not snow: multiply by the SLR (1″ of water at 10:1 is about 10″ of snow). The maxima sit on the Olympics and the west slopes of the Cascades and drop off east: orographic lift on the windward side, rain shadow on the lee.',
    },
  },
  sounding: {
    zh: '探空（Quillayute，海岸）', en: 'Sounding (Quillayute, coast)',
    urls: ['https://www.spc.noaa.gov/exper/soundings/LATEST/UIL.gif'],
    page: 'https://www.spc.noaa.gov/exper/soundings/', credit: 'NOAA / NWS SPC',
    look: {
      zh: '气球每天两次（4 点、16 点）测的气温（红）和露点（绿）随高度的变化。红线往右拐（越高越暖）就是逆温；红线越过 0 °C 的高度就是冻结高度。红绿两线贴在一起是饱和的云层。',
      en: 'Twice-daily balloon: temperature (red) and dew point (green) with height. Red bending right with height is an inversion; where red crosses 0 °C is the freezing level. Red and green together means saturated cloud.',
    },
  },
};

/** Which figures fit this week, in order, from the NWAC/NWS discussion text and the numbers.
 *  → [{ id, why:{zh,en} }] (up to `max`). */
export function pickFigs(data, max = 3) {
  const afd = Object.values(data.afd || {}).map(v => v?.text || '').join('\n');
  const t = `${data.mwf?.synopsis || ''}\n${data.mwf?.extended || ''}\n${afd}`.toLowerCase();
  const fzl = (data.brief?.strip || []).slice(0, 3).map(s => s.fzl).filter(Number.isFinite);
  const hiFz = fzl.length ? Math.max(...fzl) : 0;
  const out = [];
  const add = (id, zh, en) => { if (!out.some(o => o.id === id)) out.push({ id, why: { zh, en } }); };
  if (/atmospheric river|\bar\b|moisture plume|ivt/.test(t) || hiFz >= 6500)
    add('wvp', '这周有一股从太平洋来的湿气（atmospheric river），在大范围的水汽图上最清楚，能看到它从哪来。', 'An atmospheric river is in the forecast; the wide water-vapour view shows where it comes from.');
  if (/convergence zone|pscz/.test(t))
    add('radar', '讨论里提到辐合带（convergence zone），在雷达上是一条停住不动的窄带。', 'The discussion mentions a convergence zone, a stalled narrow band on radar.');
  if (/(cold|warm|occluded) front|frontal/.test(t))
    add('sfc', '有锋面过境，地面图上看它在哪、什么时候到。', 'A front is coming through; the surface map shows where and when.');
  if (/trough|upper low|ridge|split flow/.test(t))
    add('ua500', '这周天气是高空槽/脊在主导，500 hPa 图看得最直观。', 'An upper trough/ridge drives the week; the 500 hPa map shows it best.');
  if (/inversion|fog|stratus/.test(t))
    add('sounding', '讨论里提到逆温/低云，探空图上那段往右拐的红线就是。', 'Inversion or low cloud: it is the kink in the red line of a sounding.');
  if (/offshore|east(erly)? (wind|flow)|pass(es)? .*east/.test(t))
    add('sfc', '山口东风：看地面图上 Cascades 两侧挤在一起的等压线。', 'East wind in the passes: isobars bunched across the Cascades.');
  if (/heavy (snow|precip)|snow totals|storm total|qpf/.test(t))
    add('qpf', '这几天降水多，看看水汽在山的哪一侧被挤出来。', 'A wet few days; see which side of the mountains wrings it out.');
  if (/shower/.test(t)) add('radar', '阵雪天，雷达上一格一格的回波。', 'Showery days: cellular echoes on radar.');
  for (const [id, zh, en] of [['sat', '现在的云图。', 'The current satellite picture.'], ['sfc', '天气图上的锋面和气压。', 'Fronts and pressure.'], ['wv', '高空的湿和干。', 'Moist and dry air aloft.']]) add(id, zh, en);
  return out.slice(0, max);
}

/** First candidate URL of each figure that answers as an image right now. → { id: url } */
export async function checkFigs(ids = Object.keys(FIGS), timeoutMs = 12000) {
  const ok = {};
  await Promise.all(ids.map(async id => {
    for (const url of FIGS[id]?.urls || []) {
      try {
        const r = await fetch(url, { method: 'GET', headers: { Range: 'bytes=0-1023' }, signal: AbortSignal.timeout(timeoutMs) });
        const type = r.headers.get('content-type') || '';
        r.body?.cancel?.();
        if ((r.ok || r.status === 206) && type.startsWith('image/')) { ok[id] = url; break; }
      } catch {}
    }
  }));
  return ok;
}

/** Figures for the page: the picked ones (AI choice first, else the text rules) that are reachable, plus
 *  the reachable rest as a small "more maps" list. → { main:[{id,url,...}], more:[...] , checked } */
export async function buildFigs(data, aiIds = [], snapshotDir = null) {
  const working = await checkFigs();
  // The wide Pacific view stands in for the regional one when it answers, and the other way round.
  const swap = id => (id === 'wvp' && !working.wvp ? 'wv' : id === 'wv' && working.wvp ? 'wvp' : id);
  const pick = [...aiIds.filter(id => FIGS[id]).map(id => ({ id: swap(id), why: null })), ...pickFigs(data, 8).map(p => ({ ...p, id: swap(p.id) }))]
    .filter((p, i, a) => working[p.id] && a.findIndex(q => q.id === p.id) === i);
  const shape = p => { const f = FIGS[p.id], url = working[p.id];
    // Crop and labels belong to one view: the set whose key appears in the URL that answered (e.g. '/np/').
    const vk = Object.keys(f.views || {}).find(k => url.includes(k)), v = vk ? f.views[vk] : null;
    return { id: p.id, url, page: f.page, credit: f.credit, title: { zh: f.zh, en: f.en }, look: f.look, why: p.why,
      ...(v ? { view: { w: v.w, h: v.h, crop: v.crop, labels: v.labels } } : {}) }; };
  const main = pick.slice(0, 2).map(shape);
  const more = Object.keys(FIGS).filter(id => working[id] && !main.some(m => m.id === id || (m.id === 'wvp' && id === 'wv'))).map(id => shape({ id, why: null }));
  // Keep a copy of figures marked snapshot (published on the data branch only, to check label positions).
  const snapshots = {};
  if (snapshotDir) for (const id of Object.keys(working).filter(id => FIGS[id].snapshot)) {
    // The answering URL first, then smaller sizes of the same view (same directory).
    const dir = working[id].replace(/[^/]+$/, '');
    for (const url of [working[id], ...FIGS[id].urls.filter(u => u !== working[id] && u.startsWith(dir))]) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const ext = (url.match(/\.(jpg|gif|png)$/) || [, 'jpg'])[1];
        const fsp = await import('node:fs/promises');
        await fsp.mkdir(snapshotDir, { recursive: true });
        await fsp.writeFile(`${snapshotDir}/fig-${id}.${ext}`, Buffer.from(await r.arrayBuffer()));
        snapshots[id] = { file: `fig-${id}.${ext}`, url };
        break;
      } catch (e) { console.warn(`  snapshot ${id} ${url}: ${e.message}`); }
    }
  }
  return { main, more, checked: new Date().toISOString(), working: Object.keys(working), urls: working, snapshots };
}
