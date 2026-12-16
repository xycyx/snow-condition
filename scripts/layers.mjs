// Snowpack structure estimate: replays the hourly model weather (past ~2 weeks + forecast) at the
// skiing elevation and stacks each snowfall as a layer, settling it hour by hour. Rain and melt make
// crusts; clear calm nights grow surface hoar and near-surface facets on the surface of the day, which
// become buried weak layers when the next snow covers them. Wind during or just after a snowfall marks
// (gusts of 40 mph or more for 3 hours) the layer as wind-affected on exposed slopes. This is a sheltered, flat-ish slope at the skiing
// elevation: a rough sketch of the layering, not a snow pit.
//
// Settlement: density relaxes toward an equilibrium that rises with the weight of snow above,
//   dρ/dt = k · (ρ_eq − ρ),  k = 0.010 /h · e^(0.08 · min(T°C, 0))  (×3 when wet),
//   ρ_eq = min(420, 220 + 1.2 · overburden SWE in mm)   (400+ when wet),
// which takes 7 % snow to about 10 % in a day and 13 % in two, and slows down in the cold.

const HOUR = 3600e3;
const r1 = v => Math.round(v * 10) / 10;
const MM = 25.4;

/** Fresh-snow density (kg/m³) from the snow-to-liquid ratio. */
const rho0 = slr => Math.min(250, Math.max(50, 1000 / (slr || 10)));

/**
 * Replay hours up to T. Options: cutAt (ms) — close the open layer at that time so snow after it starts
 * a new layer (used to separate forecast snow from what is already on the ground).
 * → layers bottom-to-top: {kind:'snow', t0, t1, swe (in), rho, snowIn (fresh), flags:Set, tMinF}
 *    or {kind:'crust', type:'rain'|'melt', t0, rho, swe}
 */
export function replay(hrs, T, { cutAt = null, from = null } = {}) {
  const H = hrs.filter(h => h.t <= T && (from == null || h.t > from));
  const L = [];
  let lastSnow = -Infinity, rainRun = 0, dryRun = 0, warmRun = 0, coldRun = 0;
  let wetSince = null, wetType = null;  // the top of the pack is wet from rain or melt
  let hoarHrs = 0, facetNights = 0, nightCold = 0, lastNightKey = null;
  const top = () => L[L.length - 1];
  const freeze = t => {
    L.push({ kind: 'crust', type: wetType, t0: t, rho: 500, swe: 0.15, flags: new Set() });
    for (const x of L) if (x.kind === 'snow') x.closed = true;
    wetSince = null;
  };
  const topSnow = () => { for (let i = L.length - 1; i >= 0; i--) if (L[i].kind === 'snow') return L[i]; return null; };
  for (const h of H) {
    const tc = (h.tF - 32) * 5 / 9;
    const sweIn = Math.max(0, h.pIn - h.rainIn);
    // --- new snow
    if (h.snowIn > 0.02 && sweIn > 0) {
      // Snow on a wet surface: the wet layer freezes into a crust under the new snow.
      if (wetSince != null && h.tF <= 32) freeze(h.t);
      let t = top();
      const cut = cutAt != null && t && t.t0 <= cutAt && h.t > cutAt;
      if (!t || t.kind !== 'snow' || h.t - lastSnow > 12 * HOUR || t.closed || cut) {
        const flags = new Set();
        // What the new snow buries: surface hoar or facets grown on the old surface.
        if (hoarHrs >= 3) flags.add('buriedHoar');
        if (facetNights >= 2) flags.add('buriedFacets');
        t = { kind: 'snow', t0: h.t, t1: h.t, swe: 0, rho: 0, snowIn: 0, flags, tMinF: h.tF, gustMax: 0 };
        L.push(t);
        hoarHrs = 0; facetNights = 0;
      }
      const fresh = rho0(h.snowIn / sweIn);
      t.rho = (t.rho * t.swe + fresh * sweIn) / (t.swe + sweIn);
      t.swe += sweIn; t.snowIn += h.snowIn; t.t1 = h.t; t.tMinF = Math.min(t.tMinF, h.tF);
      lastSnow = h.t;
    }
    // Wind on the newest snow (during the storm or within a day after it).
    const ts = topSnow();
    if (ts && top() === ts && h.gust != null && h.t - ts.t1 <= 24 * HOUR) {
      ts.gustMax = Math.max(ts.gustMax, h.gust);
      if (h.gust >= 40) ts.windHrs = (ts.windHrs || 0) + 1;
      if (ts.windHrs >= 3) ts.flags.add('wind');
    }
    // --- rain and melt wet the top of the pack
    if (h.rainIn >= 0.01) { rainRun += h.rainIn; dryRun = 0; } else if (++dryRun > 2) rainRun = 0;
    warmRun = h.tF >= 34 ? warmRun + 1 : 0;
    const raining = h.rainIn >= 0.01 && rainRun >= 0.1;
    if (raining || warmRun >= 4) {
      if (wetSince == null) { wetSince = h.t; wetType = raining ? 'rain' : 'melt'; }
      else if (raining) wetType = 'rain';
      // Rain soaks the snow it falls on (as much as 0.5″ of water can wet); melt only the top few inches.
      let budget = raining ? 6 : 3; // inches of snow wetted
      for (let i = L.length - 1; i >= 0 && budget > 0; i--) {
        const x = L[i];
        if (x.kind === 'crust') break;
        x.flags.add('wet');
        if (raining) x.swe += h.rainIn * Math.min(1, budget / Math.max(0.1, thick(x)));
        budget -= thick(x);
      }
      hoarHrs = 0; facetNights = 0;
    }
    // --- refreeze: a crust on top of whatever got wet
    coldRun = h.tF <= 29 ? coldRun + 1 : 0;
    if (wetSince != null && coldRun >= 3) freeze(h.t);
    // --- the surface between storms: clear, calm nights grow hoar; cold clear nights make facets
    const night = h.sw != null && h.sw < 5;
    if (night && h.t - lastSnow > 6 * HOUR && wetSince == null) {
      const clear = h.cloud != null && h.cloud <= 25;
      if (clear && (h.gust ?? 99) < 12 && h.dewF != null && h.tF - h.dewF <= 6) hoarHrs++;
      const key = Math.floor((h.t - 8 * HOUR) / 864e5); // Pacific night
      if (clear && h.tF <= 20) nightCold++;
      if (key !== lastNightKey) { if (nightCold >= 4) facetNights++; nightCold = 0; lastNightKey = key; }
    }
    // --- settlement of every snow layer
    let over = 0; // overburden SWE (mm), from the top down
    for (let i = L.length - 1; i >= 0; i--) {
      const x = L[i];
      if (x.kind === 'snow') {
        const wet = x.flags.has('wet') && wetSince != null;
        const eq = wet ? Math.max(400, 220 + 1.2 * over) : Math.min(420, 220 + 1.2 * over);
        const k = 0.010 * Math.exp(0.08 * Math.min(tc, 0)) * (wet ? 3 : 1);
        if (x.rho < eq) x.rho += (eq - x.rho) * (1 - Math.exp(-k));
      }
      over += x.swe * MM;
    }
  }
  return L;
}

/** Thickness (in) of a layer. */
export function thick(x) { return x.rho > 0 ? x.swe * 1000 / x.rho : 0; }

/**
 * Snowpack structure at T for the UI: layers top-down, with the old snowpack below what the model
 * covers. `depthIn` is the measured depth at the skiing elevation (station, adjusted), if known.
 */
export function snowpackAt(hrs, T, { depthIn = null, from = null } = {}) {
  const L = replay(hrs, T, { from });
  if (!hrs.length) return null;
  const start = from ?? hrs[0].t;
  const out = [];
  for (const x of L) {
    if (x.kind === 'crust') { out.push({ kind: 'crust', type: x.type, t: new Date(x.t0).toISOString(), thickIn: 0.5 }); continue; }
    const th = thick(x);
    if (th < 0.3) { // a dusting: fold its flags into the layer below
      const prev = [...out].reverse().find(o => o.kind === 'snow');
      if (prev) { prev.thickIn = r1(prev.thickIn + th); prev.sweIn = Math.round((prev.sweIn + x.swe) * 100) / 100; }
      continue;
    }
    const flags = [...x.flags];
    out.push({
      kind: 'snow', from: new Date(x.t0).toISOString(), to: new Date(x.t1).toISOString(),
      freshIn: r1(x.snowIn), thickIn: r1(th), sweIn: Math.round(x.swe * 100) / 100,
      densityPct: Math.round(x.rho / 10), ageH: Math.round((T - x.t1) / HOUR), flags,
    });
  }
  const modelIn = r1(out.reduce((s, o) => s + o.thickIn, 0));
  const layers = out.reverse();
  return {
    asOf: new Date(T).toISOString(), since: new Date(start).toISOString(), modelIn,
    oldIn: depthIn != null ? Math.max(0, Math.round(depthIn - modelIn)) : null,
    depthIn, layers, concerns: concerns(layers),
  };
}

/** Plain-language weak spots in the modelled layering. */
function concerns(layers) {
  const c = [];
  layers.forEach((x, i) => {
    const depth = r1(layers.slice(0, i).reduce((s, o) => s + o.thickIn, 0));
    if (x.kind === 'crust' && depth > 0 && depth < 30) c.push({ k: 'crust', depth, zh: `约 ${depth}″ 深处有${x.type === 'rain' ? '雨壳' : '融冻壳'}：上面的雪可能在壳上滑动`, en: `${x.type === 'rain' ? 'Rain' : 'Melt-freeze'} crust about ${depth}″ down: snow above may slide on it` });
    if (x.kind !== 'snow') return;
    const below = depth + x.thickIn;
    if (x.flags.includes('buriedHoar')) c.push({ k: 'hoar', depth: r1(below), zh: `约 ${r1(below)}″ 深处可能埋着表面霜（晴朗无风的夜晚之后下雪）`, en: `Possible buried surface hoar about ${r1(below)}″ down (clear calm nights before the snow)` });
    if (x.flags.includes('buriedFacets')) c.push({ k: 'facets', depth: r1(below), zh: `约 ${r1(below)}″ 深处可能有近表面多面体（下雪前连续晴冷）`, en: `Possible near-surface facets about ${r1(below)}″ down (clear cold spell before the snow)` });
    if (i < layers.length - 1 && layers[i + 1]?.kind === 'snow' && x.densityPct <= 9 && layers[i + 1].densityPct >= x.densityPct + 5 && depth > 0)
      c.push({ k: 'upsideDown', depth, zh: `约 ${depth}″ 深处上重下轻（重雪压在轻雪上）`, en: `Upside-down layering about ${depth}″ down (dense snow over light)` });
    if (i === 0 && x.flags.includes('wind')) c.push({ k: 'wind', depth: 0, zh: '最新一层雪下雪时或之后有大风：迎风面风板、背风面堆积', en: 'Strong wind during or after the newest snow: wind slabs on lee slopes, scoured windward' });
  });
  return c;
}

/**
 * Depth change by time T, relative to `now`: settlement of the snow already on the ground plus forecast
 * snow settled as the model settles it. `forecastIn` (blended forecast snow between now and T) replaces
 * the single model's snowfall amount, keeping the model's settled fraction.
 */
export function depthChange(hrs, now, T, forecastIn = null) {
  if (!hrs.length || T <= now) return 0;
  const A = replay(hrs, now);
  const B = replay(hrs, T, { cutAt: now });
  const oldThen = A.filter(x => x.kind === 'snow').reduce((s, x) => s + thick(x), 0);
  const oldLater = B.filter(x => x.kind === 'snow' && x.t0 <= now).reduce((s, x) => s + thick(x), 0);
  const newL = B.filter(x => x.kind === 'snow' && x.t0 > now);
  const fresh = newL.reduce((s, x) => s + x.snowIn, 0), settled = newL.reduce((s, x) => s + thick(x), 0);
  // How much of the forecast snow is left by T, as the model settles it (≈ 0.6 for a short wait).
  const frac = fresh >= 1 ? Math.min(1, settled / fresh) : 0.6;
  return r1((forecastIn ?? fresh) * frac - Math.max(0, oldThen - oldLater));
}
