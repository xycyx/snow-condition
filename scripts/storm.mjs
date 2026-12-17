// Station storm statistics from an hourly history: snow since the last storm began, its water and
// snow-to-liquid ratio, and how much snow sits above the last rain or melt crust.
// Rows: [tMs, tempF, depthIn, pcpIn, boardIn] (pcp = hourly precipitation, or null when there is no gauge;
// board = the 24Sno new-snow board, null when the station has none).

import { slrEstimate } from './lib.mjs';

const H = 3600e3;
const median = a => { const s = a.filter(v => v != null).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };

/** Merge an old and a new history (dedupe by hour), keep the last `days` days. */
export function mergeHistory(old = [], add = [], now = Date.now(), days = 14) {
  const m = new Map();
  for (const r of [...old, ...add]) if (r && r[0]) m.set(Math.round(r[0] / H) * H, [Math.round(r[0] / H) * H, ...r.slice(1)]);
  return [...m.values()].filter(r => r[0] >= now - days * 864e5).sort((a, b) => a[0] - b[0]);
}

// res: sensor resolution for the ratio (NWAC board and gauge by default; SNOTEL passes { snowRes: 1, sweRes: 0.1 }).
export function stormStats(rows, now = Date.now(), res = { snowRes: 0.5, sweRes: 0.03 }) {
  if (!rows?.length) return null;
  const n = rows.length;
  // Depth sensors spike: drop readings more than 15″ from the 7-hour median around them, then smooth with a 3-hour median.
  const raw = rows.map((r, i) => {
    const m = median(rows.slice(Math.max(0, i - 3), i + 4).map(x => x[2]));
    return r[2] != null && m != null && Math.abs(r[2] - m) > 15 ? null : r[2];
  });
  const d = raw.map((_, i) => median([raw[i - 1], raw[i], raw[i + 1]]));
  const hasPcp = rows.some(r => r[3] != null);
  // New snow per hour from the board: its rises, smoothed (3-hour median) so a one-hour spike does not count.
  // A drop is a clearing, not negative snow. Up to 3″ in an hour is taken as is. Heavier rates do happen
  // (5–6″/h at Stevens on 12/11/2026, with 0.4–0.7″ of water and the depth sensor up 9–10″), so a bigger
  // rise counts only when another sensor backs it up: the gauge (water at least rise ÷ 25 within an hour
  // either side) or the depth sensor (up at least half as much). A 20–40″ jump with no water is a glitch.
  const bd = rows.map((_, i) => median([rows[i - 1]?.[4], rows[i][4], rows[i + 1]?.[4]]));
  const backed = (i, r) => {
    if (r > 10) return false;
    const w = [rows[i - 1]?.[3], rows[i][3], rows[i + 1]?.[3]].reduce((s, v) => s + (v > 0 ? v : 0), 0);
    if (w >= r / 25) return true;
    const a = median([d[i - 3], d[i - 2], d[i - 1]]), b = median([d[i], d[i + 1], d[i + 2]]);
    return a != null && b != null && b - a >= r / 2;
  };
  const nb = bd.map((v, i) => {
    if (!i || v == null || bd[i - 1] == null || v <= bd[i - 1]) return 0;
    const r = v - bd[i - 1];
    return r <= 3 || backed(i, r) ? r : 0;
  });
  const boardOk = bd.filter(v => v != null).length >= n * 0.6;
  const boardSum = (a, b = n - 1) => nb.slice(a + 1, b + 1).reduce((s, v) => s + v, 0);
  const snowHour = i => {
    const t = rows[i][1];
    if (boardOk && nb[i] > 0) return true;
    const rise = i >= 3 && d[i] != null && d[i - 3] != null && d[i] - d[i - 3] >= 0.6;
    const wet = hasPcp && rows[i][3] >= 0.02 && (t == null || t <= 33);
    return rise || wet;
  };
  const snowIdx = [];
  for (let i = 0; i < n; i++) if (snowHour(i)) snowIdx.push(i);
  const out = { hours: Math.round((rows[n - 1][0] - rows[0][0]) / H) + 1 };
  const depthNow = median(d.slice(-3));

  if (snowIdx.length) {
    // Storms: snow hours joined while the gaps are under 12 h (a longer dry spell ends the storm). Take the latest one that amounted
    // to something (2″ or more of depth, or 0.25″ of water); flurries don't count as a storm.
    const clusters = [];
    for (const i of snowIdx) {
      const c = clusters.at(-1);
      if (c && rows[i][0] - rows[c[1]][0] < 12 * H) c[1] = i; else clusters.push([i, i]);
    }
    const sizeOf = ([a, b]) => {
      const pre = d.slice(Math.max(0, a - 6), a + 1).filter(v => v != null);
      const pk = d.slice(a, Math.min(n, b + 12)).filter(v => v != null);
      const snow = boardOk ? boardSum(Math.max(0, a - 1), b) : pre.length && pk.length ? Math.max(...pk) - Math.min(...pre) : 0;
      const swe = hasPcp ? rows.slice(a, b + 1).reduce((s, r) => s + (r[3] > 0 && (r[1] == null || r[1] <= 33) ? r[3] : 0), 0) : 0;
      return { snow, swe };
    };
    let pick = null;
    for (let c = clusters.length - 1; c >= 0 && !pick; c--) { const z = sizeOf(clusters[c]); if (z.snow >= 2 || z.swe >= 0.25) pick = clusters[c]; }
    if (!pick) { if (out.hours >= 72) { out.stormSnowIn = 0; out.noStorm = true; } return finishCrust(out); }
    const [S, L] = pick;
    const before = d.slice(Math.max(0, S - 6), S + 1).filter(v => v != null);
    const base = before.length ? Math.min(...before) : null;
    const peak = Math.max(...d.slice(S, n).filter(v => v != null), -Infinity);
    const startsAtEdge = S < 3; // storm began before our history: totals are a lower bound
    out.stormStart = new Date(rows[S][0]).toISOString();
    out.stormEnd = new Date(rows[L][0]).toISOString();
    out.ongoing = now - rows[L][0] < 4 * H;
    out.partial = startsAtEdge;
    if (boardOk) {
      // The board adds up what fell; the depth sensor shows what is left after settling.
      out.stormSnowIn = out.stormPeakIn = Math.round(boardSum(Math.max(0, S - 1)));
      out.src = 'board';
    } else if (base != null && depthNow != null) {
      out.stormSnowIn = Math.max(0, Math.round(depthNow - base));
      out.stormPeakIn = Number.isFinite(peak) ? Math.max(0, Math.round(peak - base)) : null;
      out.src = 'depth';
      // More than 6″ an hour on average, or 80″+ in one storm, is a sensor fault, not snow.
      const hrs = Math.max(1, (rows[n - 1][0] - rows[S][0]) / H);
      if (out.stormPeakIn > 80 || out.stormPeakIn / hrs > 6) { out.stormSnowIn = out.stormPeakIn = null; out.src = 'depth-fault'; }
    }
    if (hasPcp) {
      const swe = rows.slice(S, L + 1).reduce((s, r) => s + (r[3] > 0 && (r[1] == null || r[1] <= 33) ? r[3] : 0), 0);
      out.stormSweIn = Math.round(swe * 100) / 100;
      const snow = out.stormPeakIn;
      const wetT = rows.slice(S, L + 1).filter(r => r[3] > 0 && r[1] != null).map(r => r[1]);
      const tempF = wetT.length ? wetT.reduce((a, b) => a + b, 0) / wetT.length : null;
      const e = snow >= 3 && swe >= 0.1 ? slrEstimate({ snowIn: snow, sweIn: swe, tempF, ...res }) : null;
      if (e && e.slr >= 4 && e.slr <= 30) { out.stormSlr = e.slr; out.stormSlrSrc = e.src; out.stormSlrRange = [e.lo, e.hi]; }
    }
  }

  return finishCrust(out);

  function finishCrust(out) {
  // The last crust: rain at the gauge, or three or more hours above 34 °F.
  let crust = -1, kind = null, warm = 0, lastRain = -99;
  for (let i = 0; i < n; i++) {
    const t = rows[i][1];
    const rain = hasPcp && rows[i][3] >= 0.02 && t != null && t >= 34;
    warm = t != null && t >= 34 ? warm + 1 : 0;
    if (rain) { crust = i; kind = 'rain'; lastRain = i; }
    else if (warm >= 3) { crust = i; kind = i - lastRain <= 6 ? 'rain' : 'melt'; }
  }
  if (crust >= 0) {
    // The crust forms when it cools again: measure from the first hour back below freezing.
    let j = crust;
    while (j < n - 1 && (rows[j][1] ?? 0) > 32) j++;
    out.crustAt = new Date(rows[j][0]).toISOString();
    out.crustKind = kind;
    if (boardOk) out.aboveCrustIn = Math.round(boardSum(j));
    else if (d[j] != null && depthNow != null) out.aboveCrustIn = Math.max(0, Math.round(depthNow - d[j]));
  }
  return out;
  }
}
