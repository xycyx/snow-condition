// AI summary of the day's data with Claude. Runs only when ANTHROPIC_API_KEY is set, and only when the
// inputs that matter (NWAC forecasts, the mountain weather issuance, the days shown) changed or the last
// summary is more than 6 hours old; otherwise the previous summary is reused.
import { createHash } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { afdSections } from './brief.mjs';

const MODEL = 'claude-opus-5-5';
const MAX_AGE_H = 6;

export const SYSTEM = `You help an experienced backcountry skier in Washington State decide where to ski. They drive from Mercer Island and care most about two things: an easy, clear choice, and safety.

The dashboard rates two things separately: SAFETY (from the NWAC avalanche forecast only) and SNOW CONDITIONS (the snow surface — fresh powder, thin snow over a crust, rain crust, melt-freeze, sun crust, wind-affected — plus weather on the day and snowpack depth; drive time is shown but not scored). Keep them separate in your writing too: a day with no new snow is not automatically bad (cold settled snow can ski well) and a day with new snow on a rain crust can be poor.

You get one JSON document with, for each zone and each of the next touring days: the NWAC avalanche danger by elevation band (btl/ntl/atl = below/near/above treeline, 1 low … 5 extreme) and avalanche problems, the NWAC forecaster's mountain weather (snow range at a nearby station, snow level, ridgeline wind), a blend of numerical models (median and spread of new snow), NWS, NWAC weather-station observations from the last 24 hours (new snow, water equivalent, density %, rain, gusts), road status, drive time and the dashboard's own score.

Write in Simplified Chinese. Be concrete and short: name zones, aspects, elevations and numbers. Rules:
- NWAC's avalanche forecast is the authority. Never describe conditions as safer than NWAC does; if the score and NWAC disagree, side with NWAC.
- Use only the data given. If something is missing (no rating, a source failed), say so instead of guessing.
- Snow quality: interpret station density (under 8% light, 8–12% average, over 12% heavy/wet) and rain; say where snow is likely best and where it's wind-affected, crusty or wet.
- "flagged" lists the zone-days where the weather models disagree a lot. Explain each of them in "disagreements" (which models say what, why it matters, what to watch). Do not discuss model agreement anywhere else.
- "recentObservations" are recent NWAC public and professional observations near each zone (English text, not checked for accuracy). Use them for surface conditions (crusts, wind effect, powder) and signs of instability (cracking, collapsing, avalanches), and name the place and date.
- "modelSnowpack" is the dashboard's own layering sketch from model weather (sheltered slope at the skiing elevation): use it only as a hint and say it is modelled; observations and NWAC win. Compare observation elevations ("elevFtEstimated", avalanche "elevFt") with the zone's elevations before applying them.
- "weatherBrief": one paragraph (4–6 sentences) that opens the page: the weather story for the coming days, based first on "nwacWeather" (the NWAC forecaster) and "nwsDiscussion" (NWS Seattle/Spokane/Pendleton forecast discussions), checked against the numbers. Cover the timing of storms and dry spells, where the most snow falls, snow quality (use the snow-to-liquid ratio "slr": under 8:1 wet and heavy, about 10:1 average for the Cascades, 15:1 and up light), the freezing level and snow level against the zones' elevations (rain risk), wind, and any warming or crust-forming spell. Name days and zones. Do not rate avalanche danger here.
- "headline": the weather story in a few words, Chinese and English (e.g. "周四起连续三场雪，周日前后最大").
- "weatherBriefEn": the same paragraph as "weatherBrief", in English.
- "discussion.points": 5–8 key points from the NWAC and NWS forecast discussions, each with its source ("NWAC" / "NWS Seattle" / …) and a Chinese and an English version. Faithful to what the forecasters wrote, including their stated confidence and timing.
- "discussion.lesson": a detailed explainer in Chinese, 3–6 sections, that teaches the weather systems behind this forecast to a skier who wants to learn mountain weather. For each section: name the feature (keep the English term in parentheses on first use, e.g. 低压槽 (trough), 高压脊 (ridge), 大气河 (atmospheric river), 冷锋 (cold front), Puget Sound Convergence Zone, 东风 (east flow / offshore flow), 雪线 (snow level), 冻结高度 (freezing level), 地形抬升 (orographic lift), 雨影 (rain shadow)); explain the mechanism in plain words; tie it to this week's numbers and zones (why the west slopes get more than Blewett, why the snow level rises, why one pass gets east wind); and say what to watch in future forecasts or on the stations to see it happening. Only explain features that are actually in this forecast. Accurate meteorology, no padding; 120–250 Chinese characters per section.
- "obsNotes": for every item in "observationsToRead", its id, a one-sentence Chinese gist (what the observer found: surface, instability, weather, access; keep snow-science terms in English), and 2–6 tags. Each tag: "zh" (short Chinese label; snow-science terms such as wind slab, rain crust, surface hoar, facets, graupel, wind buff stay English), "en", and "kind": inst (signs of instability: shooting cracks, collapsing, avalanches, failed tests), ok (looked and found no instability), surf (snow surface quality), wx (weather), access (cover, obstacles, road/trail). Only what the text says.
- Do not give terrain advice beyond what the NWAC problems and bands support. Remind that the final call is made in the field.`;

export const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['headline', 'weatherBrief', 'weatherBriefEn', 'discussion', 'obsNotes', 'days', 'snow', 'observations', 'disagreements', 'hazards', 'uncertainty'],
  properties: {
    headline: {
      type: 'object', additionalProperties: false, required: ['zh', 'en'],
      properties: { zh: { type: 'string' }, en: { type: 'string' } },
    },
    weatherBrief: { type: 'string', description: 'One paragraph in Chinese: the weather story for the next days, from the NWAC and NWS discussions' },
    weatherBriefEn: { type: 'string', description: 'The same paragraph in English' },
    discussion: {
      type: 'object', additionalProperties: false, required: ['points', 'lesson'],
      properties: {
        points: {
          type: 'array',
          items: {
            type: 'object', additionalProperties: false, required: ['src', 'zh', 'en'],
            properties: { src: { type: 'string' }, zh: { type: 'string' }, en: { type: 'string' } },
          },
        },
        lesson: {
          type: 'array',
          items: {
            type: 'object', additionalProperties: false, required: ['title', 'body'],
            properties: { title: { type: 'string' }, body: { type: 'string' } },
          },
        },
      },
    },
    days: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['date', 'headline', 'picks', 'avoid'],
        properties: {
          date: { type: 'string', description: 'YYYY-MM-DD, as given (one entry per day in "days")' },
          headline: { type: 'string', description: 'One sentence: the plan for this day' },
          picks: {
            type: 'array',
            items: {
              type: 'object', additionalProperties: false, required: ['zone', 'why'],
              properties: { zone: { type: 'string' }, why: { type: 'string' } },
            },
          },
          avoid: {
            type: 'array',
            items: {
              type: 'object', additionalProperties: false, required: ['zone', 'why'],
              properties: { zone: { type: 'string' }, why: { type: 'string' } },
            },
          },
        },
      },
    },
    snow: { type: 'string', description: 'Snow quality across the range: where it is light, heavy, wind-affected, crusted, rained on' },
    observations: { type: 'string', description: 'What recent field observations report, by area (empty string if none)' },
    disagreements: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['zone', 'date', 'why'],
        properties: { zone: { type: 'string' }, date: { type: 'string' }, why: { type: 'string' } },
      },
    },
    hazards: { type: 'array', items: { type: 'string' }, description: 'Key avalanche and weather hazards to watch' },
    obsNotes: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['id', 'gist', 'tags'],
        properties: {
          id: { type: 'string' }, gist: { type: 'string' },
          tags: {
            type: 'array',
            items: {
              type: 'object', additionalProperties: false, required: ['zh', 'en', 'kind'],
              properties: { zh: { type: 'string' }, en: { type: 'string' }, kind: { type: 'string', enum: ['inst', 'ok', 'surf', 'wx', 'access'] } },
            },
          },
        },
      },
    },
    uncertainty: { type: 'string', description: 'Where forecasts disagree or data is missing' },
  },
};

const trim = (s, n) => (s && s.length > n ? s.slice(0, n) + '…' : s || null);

/** Compact view of the data for the prompt. */
export function summaryInput(data) {
  const flagged = data.zones.flatMap(z => z.days.slice(0, 4).filter(d => d.wx?.agree?.level === 'poor').map(d => ({ zone: z.name, date: d.date, agreement: d.wx.agree.zh })));
  return {
    days: data.days.slice(0, 4),
    flagged,
    nwacWeather: data.mwf ? { issued: data.mwf.issued, synopsis: trim(data.mwf.synopsis, 1500), extended: trim(data.mwf.extended, 800) } : null,
    nwsDiscussion: Object.fromEntries(Object.entries(data.afd || {}).filter(([, v]) => v?.text).map(([k, v]) => {
      const sec = afdSections(v.text);
      return [k, { issued: v.issued, keyMessages: trim(sec['KEY MESSAGES'], 1200), synopsis: trim(sec.SYNOPSIS, 800), shortTerm: trim(sec['SHORT TERM'], 1500), longTerm: trim(sec['LONG TERM'], 1000) }];
    })),
    regionalSummary: data.brief?.text?.en,
    // Recent field observations near the zones, to tag and summarise one by one (obsNotes).
    observationsToRead: (() => {
      const seen = new Set();
      return data.zones.flatMap(z => (z.observations || []).filter(o => (o.km ?? 99) <= 25)).filter(o => !seen.has(o.id) && seen.add(o.id))
        .sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 40)
        .map(o => ({ id: o.id, date: o.date, place: o.place, observer: o.observer, flags: o.flags, text: trim(o.text, 700) }));
    })(),
    zones: data.zones.map(z => ({
      zone: z.name,
      nwacZone: z.nwac?.zone,
      elevationFt: [z.baseFt, z.topFt],
      bottomLine: trim(z.nwac?.bottomLine, 500),
      problems: (z.nwac?.problems || []).map(p => ({ name: p.name, likelihood: p.likelihood, size: p.size, elevations: p.elev })),
      road: z.pass ? { closed: z.pass.closed, chains: z.pass.chains, restrictions: z.pass.restrictions.map(r => r.text) } : null,
      stations: (z.nwacStations || []).map(s => ({
        name: s.name, hoursAgo: s.time ? Math.round((Date.parse(data.generated) - Date.parse(s.time)) / 36e5) : null,
        snow24In: s.snow24In, swe24In: s.swe24In, densityPct: s.densityPct, rainIn: s.rainIn,
        tempF: s.tempF, tempRange24F: [s.tempMin24F, s.tempMax24F], gustMax24Mph: s.gustMax24Mph, depthIn: s.depthIn,
      })),
      recentObservations: (z.observations || []).filter(o => (o.km ?? 99) <= 25).slice(0, 4).map(o => ({
        date: o.date, place: o.place, elevFtEstimated: o.elevFt ?? null, observer: o.observer, flags: o.flags,
        avalanches: (o.avs || []).map(a => ({ aspect: a.aspect, elevFt: a.elevFt, size: a.size, problem: a.problem, trigger: a.trigger })),
        photoCaptions: (o.photos || []).map(p => p?.caption).filter(Boolean).slice(0, 3), text: trim(o.text, 350) })),
      past7Days: z.recap,
      // Layering the dashboard estimates from two weeks of model weather (a sketch, not a pit).
      modelSnowpack: z.snowpack ? {
        layersTopDown: z.snowpack.layers.slice(0, 5).map(l => l.kind === 'crust' ? { crust: l.type, date: l.t.slice(0, 10) }
          : { from: l.from.slice(0, 10), freshIn: l.freshIn, nowIn: l.thickIn, densityPct: l.densityPct, flags: l.flags }),
        olderSnowIn: z.snowpack.oldIn, concerns: z.snowpack.concerns.map(c => c.en),
      } : null,
      byDay: z.days.slice(0, 4).map(d => ({
        date: d.date, overall: d.score, verdict: d.verdict, safetyIndex: d.safety, snowIndex: d.snow, driveMin: d.driveMin,
        danger: d.danger,
        surface: d.surface ? { label: d.surface.label, solar: d.surface.solar?.label, evidence: d.surface.evidence } : null,
        newSnowIn: d.wx?.snowIn, newSnowRange: d.wx?.snowRange, snowSource: d.wx?.snowSrc,
        models: d.wx ? { median: d.wx.modelMedianIn, min: d.wx.modelMinIn, max: d.wx.modelMaxIn, n: d.wx.modelCount, rainModels: d.wx.rainModels, agreement: d.wx.agree?.zh } : null,
        ensemble: d.wx?.ens ? { p10: d.wx.ens.snow.p10, p50: d.wx.ens.snow.p50, p90: d.wx.ens.snow.p90, chanceRainPct: d.wx.ens.pRain } : null,
        slr: d.wx?.slr ?? d.wx?.ens?.slr ?? null, freezingLevelFt: d.wx?.fzlFt || null,
        snowLevelFt: d.wx?.snowLevelMaxFt, ridgeWindMph: d.wx?.windMph, gustMph: d.wx?.gustMaxMph, sky: d.wx?.skyAvg,
        nwacWeather: d.wx?.nwacText,
      })),
    })),
  };
}

export function inputKey(data) {
  const k = {
    days: data.days,
    mwf: data.mwf?.issued || null,
    afd: Object.values(data.afd || {}).map(v => v?.issued || null),
    nwac: data.zones.map(z => z.nwac?.published || null),
  };
  return createHash('sha256').update(JSON.stringify(k)).digest('hex').slice(0, 16);
}

/** Returns { summary, key, generated, model } or null. Reuses `previous` when still valid. */
export async function aiSummary(data, previous, log = console.log) {
  const key = inputKey(data);
  const fresh = previous?.ai?.key === key && Date.now() - Date.parse(previous.ai.generated) < MAX_AGE_H * 36e5;
  if (fresh) { log(`  AI 总结: 沿用 ${previous.ai.generated} 的结果`); return previous.ai; }
  if (!process.env.ANTHROPIC_API_KEY) return null;

  const client = new Anthropic();
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: JSON.stringify(summaryInput(data)) }],
  });
  if (response.stop_reason === 'refusal') throw new Error(`refused: ${response.stop_details?.category ?? 'unknown'}`);
  if (response.stop_reason === 'max_tokens') throw new Error('response cut off at max_tokens');
  const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('');
  const summary = JSON.parse(text);
  log(`  AI 总结: 新生成（${response.model}，输入 ${response.usage.input_tokens} / 输出 ${response.usage.output_tokens} tokens）`);
  return { summary, key, generated: new Date().toISOString(), model: response.model };
}
