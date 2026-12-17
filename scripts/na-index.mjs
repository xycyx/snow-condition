// North America tab: a generic ski index and safety index for one zone-day, from the ensemble medians only.
// Simpler than the Washington tab: no snowpack depth, no aspect / surface history model, no observations.
import { SAFETY, SAFETY_W, interp } from './lib.mjs';
import { WIND_STEPS, stepOf } from './wind.mjs';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const LEVEL_ZH = ['无评级', '低', '中等', '显著', '高', '极高'];
export const LEVEL_EN = ['no rating', 'Low', 'Moderate', 'Considerable', 'High', 'Extreme'];

/** danger: {btl, ntl, atl} (any may be missing) or {level}. → 0–100 or null */
export function naSafety(danger) {
  if (!danger) return null;
  const { btl, ntl, atl, level } = danger;
  if (btl > 0 && ntl > 0) {
    const a = atl > 0 ? atl : ntl;
    return Math.round(SAFETY_W.atl * SAFETY[a] + SAFETY_W.ntl * SAFETY[ntl] + SAFETY_W.btl * SAFETY[btl]);
  }
  const top = Math.max(level || 0, btl || 0, ntl || 0, atl || 0);
  return top > 0 ? SAFETY[top] : null;
}

/**
 * prev, e: this and the previous day of the ensemble (zone's local dates), as stored in na.json (p50, rain, pRain,
 * slr, tMax, snowLevel, wind, sky). New snow for the day = half the previous day's plus half this day's median,
 * about noon to noon, so overnight snow counts for the morning it falls before.
 * → { ski, newIn, reasons: [{t, en, good}] }
 */
export function naSki(prev, e, { skiFt, topFt }) {
  if (!e || e.p50 == null) return null;
  const R = [];
  const say = (t, en, good) => R.push({ t, en, good });
  const fc = Math.round(((prev?.p50 ?? e.p50) * 0.5 + e.p50 * 0.5) * 10) / 10;
  let surf = interp(fc, [[0, 30], [2, 45], [4, 60], [6, 72], [10, 85], [16, 95]]);
  if (fc >= 1) say(`新雪约 ${fc}″（前一天中午到当天中午，集合中位数）`, `About ${fc}″ of new snow (noon to noon, ensemble median)`, true);
  const sl = e.snowLevel?.p50;
  const wet = (e.water ?? 0) >= 0.1 || e.p50 >= 0.5;
  const rainy = (e.rain ?? 0) >= 0.1 && (e.pRain ?? 0) >= 50;
  if (rainy) { surf -= 15; say(`多数成员在滑雪海拔下雨（约 ${e.rain}″ 水）`, `Most members rain at skiing elevation (about ${e.rain}″ of water)`, false); }
  else if (wet && sl != null && sl > skiFt) { surf -= 8; say(`雪线约 ${sl} ft，高于滑雪海拔：可能湿雪或下雨`, `Snow level about ${sl} ft, above the skiing elevation: wet snow or rain`, false); }
  if (e.tMax != null && e.tMax >= 36 && fc < 1) { surf -= 8; say(`最高约 ${e.tMax}°F：雪面会变湿`, `High of ${e.tMax}°F: the surface will get wet`, false); }
  if (fc >= 3 && e.slr != null && !rainy) {
    if (e.slr >= 15) { surf += 5; say(`新雪 SLR 约 ${Math.round(e.slr)}:1：轻`, `New snow about ${Math.round(e.slr)}:1: light`, true); }
    else if (e.slr < 9) { surf -= 8; say(`新雪 SLR 约 ${Math.round(e.slr)}:1：湿重`, `New snow about ${Math.round(e.slr)}:1: dense`, false); }
    else if (e.slr < 11) surf -= 3;
  }
  surf = clamp(surf, 0, 110);
  const storm = fc >= 4 && !rainy;
  let weather = 100;
  const sky = e.sky?.p50;
  if (rainy) weather -= 30; // getting rained on: wet gear, low cloud
  else if (!storm && sky != null) {
    if (sky >= 90) { weather -= 10; say('全天阴：平光', 'Overcast all day: flat light', false); }
    else if (sky <= 40) say('比较晴', 'Mostly clear', true);
  }
  const w = e.wind?.p50;
  let pen = 0;
  if (w != null) {
    pen = stepOf(w, WIND_STEPS.top);
    if (storm) pen = Math.round(pen * 0.6);
    if (pen >= 10) say(`山脊风约 ${w} mph：风大，扣 ${pen}`, `Ridge wind about ${w} mph: windy, −${pen}`, false);
    else if (pen > 0) say(`山脊风约 ${w} mph：扣 ${pen}`, `Ridge wind about ${w} mph: −${pen}`, false);
  }
  const raw = 0.7 * surf + 0.3 * weather - pen;
  const ski = Math.round(clamp(raw <= 70 ? raw : 70 + (raw - 70) * 0.75, 0, 100));
  return { ski, newIn: fc, reasons: R };
}
