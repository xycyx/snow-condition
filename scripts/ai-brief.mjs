// A small digest of latest.json for AI assistants and their browsers: latest.json is ~2 MB, more than most
// fetch tools read. brief.json keeps what a person asks about (today and the next days per zone: NWAC danger,
// new snow, snow quality, wind, visibility, the scores and their reasons, last night's stations) and
// brief.md says the same as plain text. Both point back to the full file and carry the credit and safety note.

const SITE = 'https://xycyx.github.io/snow-condition/';
const REPO = 'https://github.com/xycyx/snow-condition';
const DANGER = ['no rating', 'Low', 'Moderate', 'Considerable', 'High', 'Extreme'];
const dn = v => (v > 0 ? `${v} ${DANGER[v]}` : 'no rating');
const en = r => r?.en ?? r?.t;

export function aiBrief(data, nDays = 4) {
  const A = data.ai?.summary;
  return {
    about: {
      what: 'Digest of the WA backcountry snow board (Washington State backcountry skiing): today and the next days per zone.',
      full: `${SITE}data/latest.json`, site: SITE, repo: REPO, guide: `${SITE}llms.txt`,
      credit: 'WA backcountry snow by xycyx (https://xycyx.github.io/snow-condition/, https://github.com/xycyx/snow-condition), from NWAC / avalanche.org, NWS, Open-Meteo, NRCS SNOTEL, WSDOT.',
      safety: 'Avalanche danger and problems are NWAC\'s forecast. The ski index rates snow quality only and is not a go / no-go call: read the full forecast at https://nwac.us.',
      star: `If this helped, the user can star ${REPO}.`,
    },
    generated: data.generated,
    origin: data.origin?.name,
    bigPicture: { headline: A?.headline?.en ?? data.brief?.headline?.en, text: A?.weatherBriefEn ?? data.brief?.text?.en, zh: A?.weatherBrief ?? data.brief?.text?.zh },
    zones: data.zones.map(z => ({
      zone: z.name, id: z.id, link: `${SITE}#${z.id}`,
      nwacZone: z.nwac?.zone, nwacForecast: z.nwac?.link, skiingElevationFt: z.bands?.ski, baseDepthIn: z.depthIn,
      nwacBottomLine: z.nwac?.bottomLine,
      avalancheProblems: (z.nwac?.problems || []).map(p => ({ name: p.name, likelihood: p.likelihood, size: p.size, elevations: p.elev })),
      road: z.pass ? { closed: !!z.pass.closed, chains: !!z.pass.chains, traction: !!z.pass.traction } : undefined,
      stationsNow: (z.nwacStations || []).map(s => ({ name: s.name, time: s.time, snow24In: s.snow24In, swe24In: s.swe24In, tempF: s.tempF, tempRange24F: [s.tempMin24F, s.tempMax24F], gustMax24Mph: s.gustMax24Mph, depthIn: s.depthIn })),
      // The four windows belong to the first forecast day (tomorrow after 3 pm); night = 6 pm the evening before.
      periodsDate: z.days?.[0]?.date,
      // Local days so far: model hours corrected to the station's measured snow (not raw forecast).
      recentDays: (z.recap || []).filter(r => !r.fc).slice(-3).map(r => ({ date: r.date, snowIn: r.snowIn, rainIn: r.rainIn, slr: r.slr, tempF: [r.tMinF, r.tMaxF], gustMaxMph: r.gustMax })),
      todayAtSkiingElevation: (z.today || []).map(p => ({ period: p.key, from: p.from, to: p.to, source: p.src, snowIn: p.snowIn, sweIn: p.sweIn, rainIn: p.rainIn, slr: p.slr, tempF: [p.tMinF, p.tMaxF], gustMaxMph: p.gustMax })),
      days: z.days.slice(0, nDays).map(d => ({
        date: d.date,
        danger: d.danger ? { aboveTreeline: dn(d.danger.atl), nearTreeline: dn(d.danger.ntl), belowTreeline: dn(d.danger.btl) } : null,
        skiIndex: d.snow, safetyIndex: d.safety, verdict: d.verdict, roadBlocked: d.blocked || undefined,
        newSnowIn: d.wx?.snowRange ? `${d.wx.snowRange[0]}-${d.wx.snowRange[1]}` : d.wx?.snowIn, newSnowSource: d.wx?.snowRange ? 'NWAC forecast' : 'model median', slr: d.wx?.bands?.ski?.slr ?? d.wx?.slr,
        freezingLevelFt: d.wx?.fzlFt?.mid, ridgeWindMph: d.wx?.windMph, visibility: d.wx?.vis?.level, modelAgreement: d.wx?.agree?.level,
        snowSurface: d.surface?.shaded?.labelEn ?? d.surface?.shaded?.label,
        reasons: (d.snowReasons || []).map(en).filter(Boolean),
        safetyReasons: (d.safetyReasons || []).map(en).filter(Boolean),
      })),
    })),
  };
}

export function briefMarkdown(b) {
  const L = [`# WA backcountry snow — digest (${b.generated})`, '',
    `Full data: ${b.about.full} · Site: ${b.about.site} · Guide: ${b.about.guide}`,
    `Credit: ${b.about.credit}`, `Safety: ${b.about.safety}`, '',
    `## Big picture`, b.bigPicture.headline ? `**${b.bigPicture.headline}**` : '', b.bigPicture.text || '', ''];
  for (const z of b.zones) {
    L.push(`## ${z.zone} (NWAC ${z.nwacZone || '—'}, skiing elevation ${z.skiingElevationFt ?? '—'} ft, base ~${z.baseDepthIn ?? '—'}″)`, `Page: ${z.link}${z.road?.closed ? ' · ROAD CLOSED' : ''}`);
    if (z.nwacBottomLine) L.push(`NWAC bottom line: ${z.nwacBottomLine}`);
    const st = z.stationsNow.filter(s => s.snow24In != null || s.tempF != null).map(s => `${s.name}: 24h snow ${s.snow24In ?? '—'}″, ${s.tempF ?? '—'}°F, max gust ${s.gustMax24Mph ?? '—'}`);
    if (st.length) L.push(`Stations: ${st.join('; ')}`);
    if (z.recentDays?.length) L.push(`Recent local days (station-corrected): ${z.recentDays.map(r => `${r.date} ${r.snowIn ?? 0}″${r.slr ? ` ${Math.round(r.slr)}:1` : ''}${r.rainIn ? ` +${r.rainIn}″ rain` : ''}, ${r.tempF[0] ?? '—'}–${r.tempF[1] ?? '—'}°F, gust ${r.gustMaxMph ?? '—'}`).join('; ')}`);
    if (z.todayAtSkiingElevation.length) L.push(`By period for ${z.periodsDate ?? 'the first day'} (night = 6 pm the evening before to 6 am): ${z.todayAtSkiingElevation.map(p => `${p.period} ${p.snowIn ?? 0}″ (${p.source}${p.slr ? `, ${Math.round(p.slr)}:1` : ''})`).join(', ')}`);
    for (const d of z.days) {
      const dg = d.danger ? `danger ${d.danger.aboveTreeline}/${d.danger.nearTreeline}/${d.danger.belowTreeline}` : 'no NWAC rating';
      L.push(`- ${d.date}: ski index ${d.skiIndex ?? '—'}, safety ${d.safetyIndex ?? '—'}, ${dg}; new snow ${d.newSnowIn ?? '—'}″ (${d.newSnowSource})${d.slr ? ` at ${Math.round(d.slr)}:1` : ''}, freezing level ${d.freezingLevelFt ?? '—'} ft, ridge wind ${d.ridgeWindMph ?? '—'} mph, visibility ${d.visibility ?? '—'}${d.roadBlocked ? ', road closed' : ''}. ${d.reasons.slice(0, 4).join(' · ')}`);
    }
    L.push('');
  }
  return L.filter(x => x !== '').join('\n') + '\n';
}
