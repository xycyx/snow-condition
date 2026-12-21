// Snowpack structure estimate: replays the hourly model weather (past ~2 weeks + forecast) at the
// skiing elevation and stacks each snowfall as a layer, settling it hour by hour. Rain and melt make
// crusts; clear calm nights grow surface hoar and near-surface facets on the surface of the day, which
// become buried weak layers when the next snow covers them. Wind during or just after a snowfall
// (3 windy hours: ridge wind ≥ 20 mph, or a model or station gust ≥ 40 mph; snowpack.mjs windyHour) marks the layer as wind-affected on exposed slopes. This is a
// sheltered, flat-ish slope at the skiing elevation: a sketch of the layering, not a snow pit.
//
// Past hours come corrected by the NWAC stations (snowpack.mjs blendStations). Each layer remembers the
// density it fell at (rho0); a storm that turns 35 % denser or lighter for 3 hours starts a new layer, and
// `stacking` reads upside-down / right-side-up layering from those densities. Checked against 151 NWAC
// forecast discussions from 12/05–12/18/2026 (README, "积雪分层").
//
// Settlement follows the compaction scheme of the Community Land Model 5 (CLM5; Lawrence et al. 2019,
// van Kampenhout et al. 2017), which combines two published terms. The fractional compaction rate
// CR = (1/Δz)(dΔz/dt) of each layer is the sum of:
//   destructive metamorphism (Anderson 1976; SNTHERM, Jordan 1991):
//     CR₁ = −c₃ · c₁ · c₂ · exp(−c₄ (T_f − T)),  c₃ = 2.777e−6 s⁻¹, c₄ = 0.04 K⁻¹,
//     c₁ = 1 below ρ = 175 kg/m³, else exp(−0.046 (ρ − 175));  c₂ = 2 when liquid water is present
//   overburden (viscous) compaction (Vionnet et al. 2012, Crocus):
//     CR₂ = −P_s / η,  η = f₁ f₂ η₀ (ρ / c_η) exp(a_η (T_f − T) + b_η ρ),
//     η₀ = 7.62237e6 Pa·s, a_η = 0.1 K⁻¹, b_η = 0.023 m³/kg, c_η = 450 kg/m³ (CLM5), f₂ = 4,
//     f₁ = 1 / (1 + 60 θ_liq),  P_s = g × (snow mass above + half the layer's own)
// plus melt: a degree-hour factor of 0.15 mm w.e. per °C per hour (≈ 3.6 mm/°C/day, a common value for
// maritime snow) removes water from the top layers when the air is above freezing.
// Layer temperature: the 24-hour mean air temperature (capped at 0 °C), damped with depth
// (e-folding 0.4 m) toward 0 °C at the ground, which is how a seasonal pack behaves.
// The older, ad hoc relaxation scheme is kept as scheme 'relax' for comparison
// (test/settlement-validation.mjs checks both against SNOTEL depth sensors).

import { windyHour } from './snowpack.mjs';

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
export function replay(hrs, T, { cutAt = null, from = null, init = null, scheme = 'clm5', melt = true } = {}) {
  const H = hrs.filter(h => h.t <= T && (from == null || h.t > from));
  // `init`: the snow already on the ground when the replay starts ({sweIn, depthIn}), as one old layer.
  const L = init && init.sweIn > 0 && init.depthIn > 0
    ? [{ kind: 'snow', old: true, t0: H[0]?.t ?? 0, t1: H[0]?.t ?? 0, swe: init.sweIn, rho: Math.min(550, init.sweIn / init.depthIn * 1000), snowIn: 0, flags: new Set(), closed: true }]
    : [];
  const air24 = [];
  let lastSnow = -Infinity, rainRun = 0, dryRun = 0, warmRun = 0, coldRun = 0;
  let wetSince = null, wetType = null;  // the top of the pack is wet from rain or melt
  let hoarHrs = 0, facetNights = 0, nightCold = 0, lastNightKey = null;
  const cloud3 = [];
  let shiftRun = 0, shiftDir = 0; // consecutive snowy hours whose fresh density is well off the layer's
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
      const fresh = rho0(h.snowIn / sweIn);
      // The storm changes character (warming: heavier snow on lighter; cooling: lighter on heavier): after
      // 3 hours of snow at least 35 % denser or lighter than the layer so far, start a new layer.
      let shift = false;
      if (t?.kind === 'snow' && !t.closed && t.rho0 && t.snowIn >= 2) {
        const dir = fresh >= 1.35 * t.rho0 ? 1 : fresh <= t.rho0 / 1.35 ? -1 : 0;
        shiftRun = dir && dir === shiftDir ? shiftRun + 1 : dir ? 1 : 0; shiftDir = dir;
        shift = shiftRun >= 3;
      }
      if (!t || t.kind !== 'snow' || h.t - lastSnow > 12 * HOUR || t.closed || cut || shift) {
        const flags = new Set();
        // What the new snow buries: surface hoar or facets grown on the old surface.
        if (hoarHrs >= 3) flags.add('buriedHoar');
        if (facetNights >= 2) flags.add('buriedFacets');
        t = { kind: 'snow', t0: h.t, t1: h.t, swe: 0, rho: 0, rho0: 0, swe0: 0, snowIn: 0, flags, tMinF: h.tF, gustMax: 0 };
        L.push(t);
        hoarHrs = 0; facetNights = 0; shiftRun = 0; shiftDir = 0;
      }
      t.rho = (t.rho * t.swe + fresh * sweIn) / (t.swe + sweIn);
      t.rho0 = (t.rho0 * t.swe0 + fresh * sweIn) / (t.swe0 + sweIn); t.swe0 += sweIn; // as it fell
      t.swe += sweIn; t.snowIn += h.snowIn; t.t1 = h.t; t.tMinF = Math.min(t.tMinF, h.tF);
      lastSnow = h.t;
    }
    // Wind on the newest snow (during the storm or within a day after it).
    const ts = topSnow();
    if (ts && top() === ts && h.t - ts.t1 <= 24 * HOUR) {
      ts.gustMax = Math.max(ts.gustMax, h.gust ?? 0, h.obsGust ?? 0);
      if (windyHour(h)) ts.windHrs = (ts.windHrs || 0) + 1;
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
    // Model cloud cover jumps between 0 and 100 from hour to hour, so "clear" is a 3-hour mean of 40 % or
    // less. The snow surface radiates 5–10 °F below the air on such nights, so hoar can grow with the air
    // 12 °F above its dew point (Baker 12/05/2026: clear, calm, 9–11 °F; NWAC found surface hoar 12/06–07).
    cloud3.push(h.cloud ?? 100); if (cloud3.length > 3) cloud3.shift();
    const night = h.sw != null && h.sw < 5;
    if (night && h.t - lastSnow > 6 * HOUR && wetSince == null) {
      const clear = cloud3.reduce((a, b) => a + b, 0) / cloud3.length <= 40;
      if (clear && (h.gust ?? 99) < 12 && h.dewF != null && h.tF - h.dewF <= 12) hoarHrs++;
      const key = Math.floor((h.t - 8 * HOUR) / 864e5); // Pacific night
      if (clear && h.tF <= 22) nightCold++;
      if (key !== lastNightKey) { if (nightCold >= 4) facetNights++; nightCold = 0; lastNightKey = key; }
    }
    // --- melt: water leaves the top of the pack on warm hours
    if (melt && tc > 0) {
      let mIn = P.ddf * tc / MM; // inches of water this hour
      for (let i = L.length - 1; i >= 0 && mIn > 0; i--) {
        const x = L[i];
        const take = Math.min(x.swe, mIn);
        x.swe -= take; mIn -= take; // meltwater drains: the layer gets thinner at the same density
      }
      for (let i = L.length - 1; i >= 0; i--) if (L[i].swe <= 0.001) L.splice(i, 1);
    }
    // --- settlement of every snow layer
    air24.push(Math.min(tc, 0)); if (air24.length > 24) air24.shift();
    const tSurf = air24.reduce((a, b) => a + b, 0) / air24.length;
    const wetNow = wetSince != null;
    if (scheme === 'relax') settleRelax(L, tc, wetNow);
    else settleClm5(L, tSurf, wetNow);
  }
  return L;
}

/** The old ad hoc scheme: density relaxes toward an equilibrium set by the load above. */
function settleRelax(L, tc, wetNow) {
  let over = 0;
  for (let i = L.length - 1; i >= 0; i--) {
    const x = L[i];
    if (x.kind === 'snow') {
      const wet = x.flags.has('wet') && wetNow;
      const eq = wet ? Math.max(400, 220 + 1.2 * over) : Math.min(420, 220 + 1.2 * over);
      const k = 0.010 * Math.exp(0.08 * Math.min(tc, 0)) * (wet ? 3 : 1);
      if (x.rho < eq) x.rho += (eq - x.rho) * (1 - Math.exp(-k));
    }
    over += x.swe * MM;
  }
}

const G = 9.81, DT = 3600;
/** Tunable constants (exported for the validation tool). */
export const P = { cEta: 450, f2: 4, c3: 2.777e-6, rhoDm: 175, ddf: 0.15 };
/** CLM5 compaction (see the header) over one hour. Layers bottom-to-top; tSurf = 24 h mean air °C (≤ 0). */
export function settleClm5(L, tSurf, wetNow) {
  let overKg = 0, depthM = 0;
  for (let i = L.length - 1; i >= 0; i--) {
    const x = L[i];
    const massKg = x.swe * MM;          // kg/m² (1 mm w.e. = 1 kg/m²)
    const thM = thick(x) * 0.0254;
    if (x.kind === 'snow' && x.rho > 0) {
      const zc = depthM + thM / 2;
      const T = Math.min(0, tSurf * Math.exp(-zc / 0.4)); // °C; T_f − T = −T
      const wet = x.flags.has('wet') && wetNow && zc < 0.3;
      const c1 = x.rho <= P.rhoDm ? 1 : Math.exp(-0.046 * (x.rho - P.rhoDm));
      const cr1 = P.c3 * c1 * (wet ? 2 : 1) * Math.exp(-0.04 * -T);
      const f1 = 1 / (1 + 60 * (wet ? 0.03 : 0));
      const eta = f1 * P.f2 * 7.62237e6 * (x.rho / P.cEta) * Math.exp(0.1 * -T + 0.023 * x.rho);
      const ps = G * (overKg + massKg / 2);
      const cr2 = ps / eta;
      x.rho = Math.min(550, x.rho * Math.exp((cr1 + cr2) * DT));
    }
    overKg += massKg;
    depthM += thM;
  }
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
      densityPct: Math.round(x.rho / 10), slr0: x.rho0 ? Math.round(1000 / x.rho0) : null, ageH: Math.round((T - x.t1) / HOUR), flags,
    });
  }
  const modelIn = r1(out.reduce((s, o) => s + o.thickIn, 0));
  const layers = out.reverse();
  return {
    asOf: new Date(T).toISOString(), since: new Date(start).toISOString(), modelIn,
    oldIn: depthIn != null ? Math.max(0, Math.round(depthIn - modelIn)) : null,
    depthIn, layers, concerns: concerns(layers), stack: stacking(layers),
  };
}

/** Plain-language weak spots in the modelled layering. */
function concerns(layers) {
  const c = [];
  layers.forEach((x, i) => {
    const depth = r1(layers.slice(0, i).reduce((s, o) => s + o.thickIn, 0));
    if (x.kind === 'crust' && depth > 0 && depth < 30) c.push({ k: 'crust', depth, zh: `约 ${depth}″ 深处有${x.type === 'rain' ? 'rain crust' : 'melt-freeze crust'}：上面的雪可能在壳上滑动`, en: `${x.type === 'rain' ? 'Rain' : 'Melt-freeze'} crust about ${depth}″ down: snow above may slide on it` });
    if (x.kind !== 'snow') return;
    const below = depth + x.thickIn;
    if (x.flags.includes('buriedHoar') && below < 48) c.push({ k: 'hoar', depth: r1(below), zh: `约 ${r1(below)}″ 深处可能埋着 surface hoar（晴朗无风的夜晚之后下雪）`, en: `Possible buried surface hoar about ${r1(below)}″ down (clear calm nights before the snow)` });
    if (x.flags.includes('buriedFacets') && below < 48) c.push({ k: 'facets', depth: r1(below), zh: `约 ${r1(below)}″ 深处可能有 near-surface facets（下雪前连续晴冷）`, en: `Possible near-surface facets about ${r1(below)}″ down (clear cold spell before the snow)` });
    if (i === 0 && x.flags.includes('wind')) c.push({ k: 'wind', depth: 0, zh: '最新一层雪下雪时或之后有大风：背风坡堆出 wind slab，迎风坡被吹薄吹硬', en: 'Strong wind during or after the newest snow: wind slabs on lee slopes, scoured windward' });
  });
  const s = stacking(layers);
  if (s?.kind === 'upsideDown') c.push({ k: 'upsideDown', depth: s.depth, zh: `约 ${s.depth}″ 深处 upside down（上重下轻：${s.upper}:1 压在 ${s.lower}:1 上）`, en: `Upside-down about ${s.depth}″ down (${s.upper}:1 snow on ${s.lower}:1)` });
  return c;
}

/**
 * How the recent storm snow is stacked, by the density each layer fell at (settling evens them out
 * within days, but the difference is what skis and slides). Looks at pairs of snow layers in the top
 * 24″ whose upper layer fell within the last 3 days:
 *   upside down: the upper layer fell at least 20 % denser than the one below, the lower one light
 *     (10:1 or lighter) and the upper at least 1.5″ thick — dense, cohesive snow on weaker snow
 *     (NWAC 12/08 and 12/13/2026). Skis grabby, and makes a slab.
 *   right side up: the newest layer (at least 3″) fell at least 20 % lighter than the snow it sits on —
 *     the storm cooled as it went, which skis best and bonds best.
 * → { kind, depth (in, to the interface), upper, lower (SLR) } or null
 */
export function stacking(layers) {
  let depth = 0;
  for (let i = 0; i < layers.length - 1; i++) {
    const a = layers[i], b = layers[i + 1];
    depth += a.thickIn;
    if (depth > 24) break;
    if (a.kind !== 'snow') continue;
    if (a.ageH > 72) break;
    if (b.kind !== 'snow' || !a.slr0 || !b.slr0) continue;
    const ra = 1000 / a.slr0, rb = 1000 / b.slr0;
    if (b.slr0 >= 10 && ra >= 1.2 * rb && a.thickIn >= 1.5) return { kind: 'upsideDown', depth: r1(depth), upper: a.slr0, lower: b.slr0 };
  }
  const a = layers[0], b = layers[1];
  if (a?.kind === 'snow' && b?.kind === 'snow' && a.ageH <= 72 && a.thickIn >= 3 && a.slr0 && b.slr0 && 1000 / a.slr0 <= 0.8 * 1000 / b.slr0)
    return { kind: 'rightSideUp', depth: r1(a.thickIn), upper: a.slr0, lower: b.slr0 };
  return null;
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
